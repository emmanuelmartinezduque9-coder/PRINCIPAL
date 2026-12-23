import { createHash } from "node:crypto";
import { and, desc, eq, inArray, isNull, ne } from "drizzle-orm";
import { z } from "zod";
import { enlaceLimpio } from "@/connectors/scrapecreators/client";
import { getDb, schema } from "@/db/client";
import { linkOf } from "@/lib/links";
import { getObjectStore } from "@/lib/object-store";
import type { AuthUser } from "@/server/auth";
import { HttpError } from "@/server/http";
import { ensureLinkMedia, fetchInCloud, linkMediaById } from "@/server/link-media";
import { makeLinkThumb } from "@/server/link-thumbs";
import { listProductsFor } from "@/server/products";
import { coverPhotoIds } from "@/server/photos";

const { panelConceptos: c, panelAngulos: a, productVariants: v, linkMedia: m } = schema;
const visibles = (user: AuthUser) => and(isNull(c.archivedAt), user.role === "dueno" ? undefined : eq(c.createdBy, user.id));
export const sinAlmacen = "Falta configurar el almacén de archivos.";
export function almacen() {
  const store = getObjectStore();
  if (!store) throw new HttpError(503, sinAlmacen);
  return store;
}

export async function panel(user: AuthUser) {
  const db = getDb();
  const productos = await listProductsFor(user);
  const ids = productos.map(p => p.id);
  const [fotos, variantes, angulos, conceptos] = await Promise.all([
    coverPhotoIds(user, ids),
    db.select({ id: v.id, nombre: v.name, productoId: v.productId }).from(v).where(inArray(v.productId, ids)),
    db.select().from(a).where(eq(a.usuario, user.id)),
    db.select({
      id: c.id, nombre: c.nombre, url: c.url, grupo: c.grupo, idea: c.idea, original: c.original,
      estado: c.estado, error: c.error, portada: c.portadaKey, actualizado: c.updatedAt
    }).from(c).where(visibles(user)).orderBy(desc(c.id)),
  ]);
  return {
    usuario: user.id, almacen: !!getObjectStore(), conceptos: conceptos.map(x => ({
      ...x, portada: !!x.portada,
      reintentar: !!x.error || Date.now() - x.actualizado.getTime() > 300000
    })), productos: productos.map(p => ({
      id: p.id, nombre: p.name, pais: p.countries[0] ?? "DE", foto: fotos.get(p.id), variantes: variantes.filter(x => x.productoId === p.id),
      angulo: angulos.find(x => x.productoId === p.id)?.texto ?? "",
    }))
  };
}

export async function archivo(user: AuthUser, id: number, portada: boolean) {
  const [fila] = await getDb().select().from(c).where(and(visibles(user), eq(c.id, id)));
  const clave = portada ? fila?.portadaKey : fila?.videoKey;
  if (!clave) throw new HttpError(404, "Archivo no disponible.");
  return new Response(null, { status: 302, headers: { Location: await almacen().signedUrl(clave), "Cache-Control": "private, no-store" } });
}

const id = z.number().int().positive();
const campos = { nombre: z.string().trim().min(1).max(160), idea: z.string().trim().max(3000).default(""), grupo: z.string().trim().max(100).default("") };
const cambio = z.discriminatedUnion("accion", [
  z.object({ accion: z.literal("angulo"), productoId: id, texto: z.string().max(2000) }),
  z.object({ accion: z.literal("crear"), url: z.string(), ...campos }),
  z.object({ accion: z.literal("editar"), id, ...campos }),
  z.object({ accion: z.literal("archivar"), id }),
  z.object({ accion: z.literal("reintentar"), id }),
]);

export async function cambiar(user: AuthUser, valor: unknown) {
  const lectura = cambio.safeParse(valor);
  if (!lectura.success) throw new HttpError(400, "Revisa los datos del formulario.");
  const p = lectura.data;
  const db = getDb();
  if (p.accion === "angulo") {
    if (!(await listProductsFor(user)).some(f => f.id === p.productoId)) throw new HttpError(404, "Producto no disponible.");
    await db.insert(a).values({ usuario: user.id, productoId: p.productoId, texto: p.texto })
      .onConflictDoUpdate({ target: [a.usuario, a.productoId], set: { texto: p.texto, updatedAt: new Date() } });
    return;
  }
  if (p.accion === "crear") {
    const enlace = linkOf(p.url);
    if (!enlace) throw new HttpError(400, "Enlace de vídeo no admitido.");
    const url = enlaceLimpio(enlace);
    const codigo = createHash("sha256").update(url).digest("hex");
    const [fila] = await db.insert(c).values({ nombre: p.nombre, grupo: p.grupo, idea: p.idea, url, codigo, createdBy: user.id, estado: "descargando" })
      .onConflictDoNothing().returning();
    if (fila) return fila;
    const [previa] = await db.update(c).set({ archivedAt: null }).where(and(eq(c.createdBy, user.id), eq(c.url, url))).returning();
    if (!previa) throw new HttpError(409, "Ya existe ese código.");
    return;
  }
  const [fila] = await db.update(c).set({
    updatedAt: new Date(), ...(p.accion === "archivar" ? { archivedAt: new Date() } :
      p.accion === "editar" ? { nombre: p.nombre, idea: p.idea, grupo: p.grupo } : { estado: "descargando", error: null })
  })
    .where(and(eq(c.id, p.id), visibles(user), p.accion === "reintentar" ? ne(c.estado, "listo") : undefined)).returning();
  if (!fila) throw new HttpError(404, "Concepto no disponible.");
  if (p.accion === "reintentar") return fila;
}

export async function descargar(fila: typeof c.$inferSelect, reintento: boolean) {
  const db = getDb();
  const guardar = (valores: Partial<typeof fila>) => db.update(c).set({ ...valores, updatedAt: new Date() })
    .where(and(eq(c.id, fila.id), eq(c.estado, "descargando")));
  try {
    almacen();
    const medio = await ensureLinkMedia(fila.url);
    if (!medio) throw new HttpError(400, "Enlace no admitido.");
    await guardar({ linkMediaId: medio.id });
    if (reintento && !medio.agentTaskId) {
      await db.update(m).set({ status: "pending", cloudTriedAt: null, error: null })
        .where(and(eq(m.id, medio.id), ne(m.status, "ready"), isNull(m.agentTaskId)));
    }
    await fetchInCloud(medio);
    const actual = await linkMediaById(medio.id);
    if (!actual?.objectKey) throw new HttpError(400, actual?.error || "No se pudo descargar el vídeo.");
    await makeLinkThumb(medio.id).catch(() => null);
    const portada = await linkMediaById(medio.id);
    await guardar({ estado: "listo", videoKey: actual.objectKey, portadaKey: portada?.thumbKey, error: null });
  } catch (e) {
    await guardar({ estado: "error", error: e instanceof HttpError ? e.message : "No se pudo descargar el vídeo." });
  }
}
