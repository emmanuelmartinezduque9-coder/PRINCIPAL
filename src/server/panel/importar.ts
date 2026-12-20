import { createHash } from "node:crypto";
import { lstat, readFile, realpath } from "node:fs/promises";
import path from "node:path";
import { and, eq, isNull, or } from "drizzle-orm";
import { z } from "zod";
import { enlaceLimpio } from "@/connectors/scrapecreators/client";
import { getDb, schema } from "@/db/client";
import { linkOf } from "@/lib/links";
import { NO_SONG } from "@/lib/sin-cancion";
import { makeThumbnail, probeVideo } from "@/server/media/ffmpeg";
import { almacen } from "./muro";

const { users, panelVideos: v, panelConceptos: c, panelPedidos: p, panelAngulos: a } = schema;
const nombre = z.string().regex(/^[A-Za-z0-9_-]{1,150}$/);
const texto = z.string().nullish().transform(x => x ?? "");
const productoId = z.number().int().positive();
const concepto = z.object({
  id: nombre, nombre: z.string(), grupo: texto, que: texto, idea: texto, original: texto, gancho_s: z.number().nullish(),
  despues: texto, texto, refs: z.array(z.object({ id: nombre, enlace: z.string() })).optional(),
});
const video = z.object({
  slug: nombre.optional(), id: nombre.optional(), cuenta: texto, productoId: productoId.nullish(),
  titulo: z.string(), fecha: z.coerce.date(), descripcion: texto, nota: texto
});
const pedido = z.object({
  id: z.union([z.string(), z.number()]).optional(), productoId, producto: texto, variante: texto, angulo: texto, tienda: texto, nota: texto,
  estado: z.enum(["nuevo", "en marcha", "en_marcha", "entregado", "cancelado"]).default("nuevo"), fecha: z.coerce.date().optional(),
  conceptos: z.array(z.object({
    id: nombre, ref: nombre, nombre: texto, nota: texto,
    cancion: z.object({
      id: z.union([productoId, z.literal("sin"), z.literal(NO_SONG)]), titulo: z.string(),
      dropMs: z.number().nullable().optional(), inicioMs: z.number().optional()
    }).nullish()
  })),
});
const huella = (dato: Buffer | string) => createHash("sha256").update(dato).digest("hex");
const reel = (codigo: string) => "https://www.instagram.com/reel/" + codigo + "/";

/** Una corrección conserva el slug. La versión solo cambia si cambia el contenido. */
export async function prepararEntrega(ruta: string, identificador: string, previo?: { huella: string; version: number }) {
  const slug = nombre.parse(identificador);
  const bytes = await readFile(ruta);
  const hash = huella(bytes);
  if (previo?.huella === hash) return null;
  const base = "panel/videos/" + slug + "/" + hash;
  const videoKey = base + ".mp4", portadaKey = base + ".jpg";
  return {
    async subir() {
      const store = almacen();
      const { durationMs } = await probeVideo(ruta);
      const portada = await makeThumbnail(bytes, "video");
      await store.putBuffer(videoKey, bytes, { contentType: "video/mp4" });
      await store.putBuffer(portadaKey, portada, { contentType: "image/jpeg" });
      return { videoKey, portadaKey, huella: hash, tamano: bytes.length, duracionMs: durationMs, version: (previo?.version ?? 0) + 1 };
    },
  };
}

export async function importar(carpeta: string, ver: boolean) {
  const db = getDb();
  const [dueno] = await db.select({ id: users.id }).from(users).where(and(eq(users.role, "dueno"), isNull(users.disabledAt))).orderBy(users.id).limit(1);
  if (!dueno) throw new Error("Falta el dueño.");
  const usuario = dueno.id;
  const raiz = await realpath(carpeta);
  const resumen = { ver, conceptos: 0, angulos: 0, pedidos: 0, videos: 0, actualizados: 0, metadatos: 0 };
  async function archivo(ruta: string) {
    const destino = path.join(raiz, ruta);
    if (await realpath(destino) !== destino || !(await lstat(destino)).isFile()) throw new Error("Archivo no válido.");
    return destino;
  }
  async function leer(tipo: string) {
    try {
      return JSON.parse(await readFile(await archivo(tipo + ".json"), "utf8"));
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") return [];
      throw e;
    }
  }
  const datos = await leer("conceptos");
  for (const x of concepto.array().parse(Array.isArray(datos) ? datos : datos.conceptos)) {
    for (const ref of x.refs ?? [{ id: x.id, enlace: reel(x.id) }]) {
      const codigo = ref.id;
      const enlace = linkOf(ref.enlace);
      if (!enlace) throw new Error("Enlace no admitido.");
      const url = enlaceLimpio(enlace);
      const [previo] = await db.select().from(c).where(and(eq(c.createdBy, usuario), or(eq(c.codigo, codigo), eq(c.url, url))));
      if (previo) continue;
      const mp4 = await archivo("v/" + codigo + ".mp4");
      const jpg = await archivo("v/" + codigo + ".jpg");
      resumen.conceptos++;
      if (ver) continue;
      const base = "panel/conceptos/" + usuario + "/" + codigo;
      const videoKey = base + ".mp4", portadaKey = base + ".jpg";
      await almacen().putFile(videoKey, mp4, { contentType: "video/mp4" });
      await almacen().putFile(portadaKey, jpg, { contentType: "image/jpeg" });
      await db.insert(c).values({
        codigo, url, nombre: x.nombre, idea: x.que || x.idea, grupo: x.grupo, original: x.original,
        ganchoS: x.gancho_s, despues: x.despues, textoOriginal: x.texto, videoKey, portadaKey, createdBy: usuario, estado: "listo"
      }).onConflictDoNothing();
    }
  }
  for (const x of z.array(z.object({ productoId, texto: z.string() })).parse(await leer("angulos"))) {
    const [previo] = await db.select().from(a).where(and(eq(a.usuario, usuario), eq(a.productoId, x.productoId)));
    if (previo) continue;
    resumen.angulos++;
    if (!ver) await db.insert(a).values({ ...x, usuario }).onConflictDoNothing();
  }
  for (const x of pedido.array().parse(await leer("pedidos"))) {
    const clave = "antiguo-" + huella(JSON.stringify(x.id ?? { ...x, estado: undefined }));
    const [previo] = await db.select().from(p).where(and(eq(p.usuario, usuario), eq(p.clave, clave)));
    if (previo) continue;
    resumen.pedidos++;
    if (ver) continue;
    const conceptos = await Promise.all(x.conceptos.map(async item => {
      const [f] = await db.select().from(c).where(and(eq(c.createdBy, usuario), eq(c.codigo, item.ref)));
      const musica = item.cancion;
      return {
        ...item, nombre: item.nombre || f?.nombre || item.ref, url: f?.url ?? reel(item.ref), idea: f?.idea ?? "",
        ganchoS: f?.ganchoS, cancion: musica ? { ...musica, id: musica.id === "sin" ? NO_SONG : musica.id } : null
      };
    }));
    await db.insert(p).values({
      usuario, clave, producto: x.producto, productoId: x.productoId, variante: x.variante, angulo: x.angulo,
      tienda: x.tienda, nota: x.nota, estado: x.estado.replace(" ", "_"), automatico: false, conceptos, createdAt: x.fecha
    }).onConflictDoNothing();
  }
  for (const x of video.array().parse(await leer("videos"))) {
    const slug = nombre.parse(x.slug ?? x.id);
    if (!x.cuenta && !x.productoId) throw new Error("Falta la cuenta.");
    const ruta = await archivo("videos/" + slug + ".mp4");
    const [previo] = await db.select().from(v).where(eq(v.slug, slug));
    if (previo && previo.createdBy !== usuario) throw new Error("Vídeo de otro usuario.");
    const campos = { cuenta: x.cuenta, productoId: x.productoId ?? null, titulo: x.titulo, descripcion: x.descripcion, nota: x.nota, createdAt: x.fecha };
    const entrega = await prepararEntrega(ruta, slug, previo);
    if (!entrega && previo) {
      if (Object.entries(campos).every(([k, dato]) => String(previo[k as keyof typeof previo]) === String(dato))) continue;
      resumen.metadatos++;
      if (!ver) await db.update(v).set({ ...campos, updatedAt: new Date() }).where(eq(v.id, previo.id));
      continue;
    }
    if (previo) resumen.actualizados++;
    else resumen.videos++;
    if (ver || !entrega) continue;
    const valores = { ...campos, slug, createdBy: usuario, ...await entrega.subir() };
    if (previo) await db.update(v).set({ ...valores, updatedAt: new Date() }).where(and(eq(v.id, previo.id), eq(v.version, previo.version)));
    else await db.insert(v).values(valores).onConflictDoNothing();
  }
  return resumen;
}
