import { createReadStream } from "node:fs";
import { Readable } from "node:stream";
import { and, desc, eq, inArray, isNotNull, isNull, or, sql } from "drizzle-orm";
import { getDb, schema } from "@/db/client";
import { getObjectStore, LocalStore } from "@/lib/object-store";
import type { AuthUser } from "@/server/auth";
import { HttpError } from "@/server/http";
import { zipStream } from "@/server/media/zip";
import { coverPhotoIds } from "@/server/photos";
import { listProductsFor } from "@/server/products";
import { editVideoResponse, openEditStream } from "@/server/videos/edits";
import { almacen } from "./muro";

const { panelVideos: h, panelDescargas: d, edits: e, videos: v, museConceptos: m,
  generations: g, generationResults: r, storedMedia: s } = schema;

/** «Nuevo» solo durante dos semanas: el primer día nadie quiere bajarse de golpe todo lo que hizo la app en meses. */
const DIAS_NUEVO = 14;
export function etiqueta(version: number, bajada?: number, fecha = new Date(), ahora = new Date()) {
  if (bajada) return bajada < version ? "Actualizado" : "";
  return ahora.getTime() - fecha.getTime() < DIAS_NUEVO * 86_400_000 ? "Nuevo" : "";
}

// Solo metadatos. Se filtra otra vez al pedir bytes, incluso para los ZIP.
export async function disponibles(user: AuthUser, elementos?: string[]) {
  const db = getDb();
  const productos = await listProductsFor(user, "todos");
  const nombres = new Map(productos.map(p => [p.id, p.name]));
  const ids = [...nombres.keys()];
  const seleccion = (tipo: string) => elementos?.filter(x => x.startsWith(tipo + "-")).map(x => Number(x.split("-")[1]));
  const app = seleccion("app"), chat = seleccion("chat");
  const [montajes, manuales] = await Promise.all([
    db.selectDistinctOn([e.videoId], {
      id: v.id, productoId: v.productId, titulo: v.title, fecha: e.createdAt,
      version: e.version, descripcion: m.descripcionPost, texto: v.editMainText, clave: e.storageKey, tamano: e.size, edicion: e.id
    })
      .from(e).innerJoin(v, eq(e.videoId, v.id)).leftJoin(m, eq(m.videoId, v.id))
      .where(and(inArray(v.productId, ids), user.role === "dueno" ? undefined : eq(v.createdBy, user.id), app && inArray(v.id, app)))
      .orderBy(e.videoId, desc(e.version)),
    db.select().from(h).where(and(user.role === "dueno" ? undefined : and(eq(h.createdBy, user.id),
      or(isNull(h.productoId), inArray(h.productoId, ids))), chat && inArray(h.id, chat))),
  ]);
  return [
    ...montajes.map(x => ({
      elemento: "app-" + x.id, id: x.id, productoId: x.productoId, cuenta: nombres.get(x.productoId)!,
      titulo: x.titulo, fecha: x.fecha, version: x.version, descripcion: x.descripcion || x.texto || "", nota: "",
      clave: x.clave, portada: null, tamano: x.tamano, edicion: x.edicion
    })),
    ...manuales.map(x => ({
      elemento: "chat-" + x.id, id: x.id, productoId: x.productoId,
      cuenta: nombres.get(x.productoId ?? 0) ?? x.cuenta, titulo: x.titulo, fecha: x.createdAt, version: x.version,
      descripcion: x.descripcion, nota: x.nota, clave: x.videoKey, portada: x.portadaKey, tamano: x.tamano, edicion: null
    })),
  ].sort((a, b) => b.fecha.getTime() - a.fecha.getTime());
}
type Entrega = Awaited<ReturnType<typeof disponibles>>[number];

export async function entregas(user: AuthUser) {
  const filas = await disponibles(user);
  const historial = await getDb().select().from(d).where(eq(d.usuario, user.id));
  const versiones = new Map(historial.map(x => [x.elemento, x.version]));
  const hayAlmacen = !!getObjectStore();
  return filas.map(x => ({
    elemento: x.elemento, version: x.version, titulo: x.titulo, cuenta: x.cuenta, fecha: x.fecha,
    descripcion: x.descripcion, nota: x.nota, disponible: !x.clave || hayAlmacen,
    etiqueta: etiqueta(x.version, versiones.get(x.elemento), x.fecha)
  }));
}

async function marcar(user: AuthUser, filas: Entrega[]) {
  await getDb().insert(d).values(filas.map(({ elemento, version }) => ({ usuario: user.id, elemento, version })))
    .onConflictDoUpdate({ target: [d.usuario, d.elemento], set: { version: sql`greatest(${d.version}, excluded.version)`, updatedAt: new Date() } });
}

function redirigir(location: string) {
  return new Response(null, { status: 302, headers: { Location: location, "Cache-Control": "private, no-store" } });
}

async function portada(user: AuthUser, x: Entrega) {
  if (x.portada) return redirigir(await almacen().signedUrl(x.portada));
  const [clip] = await getDb().select({ clave: s.thumbKey }).from(g).innerJoin(r, eq(g.id, r.generationId))
    .innerJoin(s, eq(s.jobId, r.jobId)).where(and(eq(g.videoId, x.id), eq(s.kind, "video"), isNotNull(s.thumbKey)))
    .orderBy(g.id, r.index).limit(1);
  if (clip?.clave && getObjectStore()) return redirigir(await almacen().signedUrl(clip.clave));
  const foto = (await coverPhotoIds(user, [x.productoId!])).get(x.productoId!);
  if (foto) return redirigir("/api/fotos/" + foto);
  return new Response(null, { status: 204 });
}

async function abrir(x: Entrega) {
  const store = x.clave && almacen();
  if (store instanceof LocalStore && x.clave) return Readable.toWeb(createReadStream(store.pathOf(x.clave))) as ReadableStream<Uint8Array>;
  return openEditStream({ id: x.edicion ?? 0, size: x.tamano, storageKey: x.clave });
}

export async function servir(user: AuthUser, request: Request) {
  const params = new URL(request.url).searchParams;
  const claves = request.method === "POST" ? (await request.formData()).getAll("video").map(String) : params.getAll("video");
  if (!claves.length || claves.some(k => !/^(app|chat)-[1-9]\d{0,14}:\d+$/.test(k))) throw new HttpError(400, "Selección no válida.");
  const filas = await disponibles(user, claves.map(k => k.split(":")[0]));
  if (filas.length !== claves.length || filas.some(x => !claves.includes(x.elemento + ":" + x.version))) {
    throw new HttpError(404, "Algún vídeo ha cambiado. Actualiza la lista.");
  }
  const [x] = filas;
  if (request.method === "GET" && params.has("portada")) return portada(user, x);
  if (request.method === "GET" && !params.has("descargar")) {
    if (x.edicion) return editVideoResponse(user, x.id, request.headers.get("Range"), { version: x.version });
    return redirigir(await almacen().signedUrl(x.clave!));
  }
  if (filas.some(f => f.clave)) almacen();
  const varios = filas.length > 1;
  const flujo = varios ? zipStream(filas.map(f => ({
    name: f.elemento + "-" + f.titulo.replace(/[/\\]/g, "-").slice(0, 80) + ".mp4", date: f.fecha,
    open: async () => await abrir(f) as unknown as AsyncIterable<Uint8Array>,
  }))) : await abrir(x);
  const cuerpo = flujo.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({ flush: () => marcar(user, filas) }));
  return new Response(cuerpo, {
    headers: {
      "Content-Type": varios ? "application/zip" : "video/mp4", "Cache-Control": "private, no-store",
      "Content-Disposition": 'attachment; filename="' + (varios ? "videos.zip" : x.elemento + ".mp4") + '"',
    }
  });
}
