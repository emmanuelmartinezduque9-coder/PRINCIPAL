import { and, desc, eq, inArray, isNull } from "drizzle-orm";
import { z } from "zod";
import { getDb, getSetting, schema } from "@/db/client";
import type { ConceptoPedido } from "@/db/schema";
import { NO_SONG } from "@/lib/sin-cancion";
import type { AuthUser } from "@/server/auth";
import { HttpError } from "@/server/http";
import { getProductFor } from "@/server/products";
import { getVariantFor } from "@/server/variants";
import { addVideoToBatch, createBatch, getBatchFor } from "@/server/videos/batches";
import { sendBatch } from "@/server/videos/lote";

const { panelPedidos: pedidos, panelConceptos: muro, songs, videos } = schema;
type Pedido = typeof pedidos.$inferSelect;
const id = z.number().int().positive();
const nota = z.string().trim().max(2000).default("");
const entrada = z.object({
  soloChat: z.boolean().default(false),
  clave: z.string().trim().min(1).max(100), productoId: id, varianteId: id.nullish(),
  angulo: z.string().trim().max(2000), tienda: z.string().max(100).default("La que mejor encaje"), nota,
  conceptos: z.array(z.object({ id, nota, cancion: z.union([id, z.literal(NO_SONG)]) })).min(1).max(20),
});

export function textoDelConcepto(p: Pick<Pedido, "angulo" | "variante" | "tienda" | "nota">, c: ConceptoPedido) {
  return [
    `Adapta solo el concepto de «${c.nombre}»${c.ganchoS ? " hasta el segundo " + c.ganchoS : ""}. ${c.idea}`,
    "Tras la idea, descarta el resto del original y enseña nuestro producto en uso.",
    `El ángulo manda en todas las tomas (personas, ropa, tienda, sitios, objetos, rótulos y voz). ${p.angulo}`,
    `Tienda elegida — ${p.tienda}. Variante — ${p.variante || "principal"}.`,
    p.nota && "Para todos — " + p.nota, c.nota && "Para este concepto — " + c.nota,
  ].filter(Boolean).join("\n");
}

export function pedidosVisibles(user: AuthUser) {
  return getDb().select().from(pedidos).where(user.role === "dueno" ? undefined : eq(pedidos.usuario, user.id))
    .orderBy(desc(pedidos.id)).limit(20);
}

export async function pedir(user: AuthUser, datos: unknown) {
  const valido = entrada.safeParse(datos);
  if (!valido.success) throw new HttpError(400, "Revisa el producto, el ángulo y la canción de cada concepto (entre 1 y 20).");
  const { soloChat, ...p } = valido.data;
  if (!soloChat && !p.angulo) throw new HttpError(400, "Falta el ángulo.");
  const db = getDb();
  const condicion = and(eq(pedidos.clave, p.clave), eq(pedidos.usuario, user.id));
  let [pedido] = await db.select().from(pedidos).where(condicion);
  if (!pedido) {
    const producto = await getProductFor(user, p.productoId);
    if (producto.archivedAt) throw new HttpError(400, "Producto archivado.");
    const variante = p.varianteId ? await getVariantFor(user, producto.id, p.varianteId) : null;
    const ids = p.conceptos.map(c => c.id);
    const filas = await db.select().from(muro).where(and(inArray(muro.id, ids), isNull(muro.archivedAt),
      eq(muro.estado, "listo"), user.role === "dueno" ? undefined : eq(muro.createdBy, user.id)));
    if (filas.length !== ids.length) throw new HttpError(400, "Hay conceptos repetidos o no disponibles.");
    const musica = await db.select({ id: songs.id, titulo: songs.title, dropMs: songs.dropMs, inicioMs: songs.startMs })
      .from(songs).where(inArray(songs.id, p.conceptos.flatMap(c => typeof c.cancion === "number" ? [c.cancion] : [])));
    const conceptos = p.conceptos.map(({ id, nota, cancion }): ConceptoPedido => {
      const c = filas.find(f => f.id === id)!;
      const audio = cancion === NO_SONG ? { id: cancion, titulo: "Sin canción" } as const : musica.find(s => s.id === cancion);
      if (!audio) throw new HttpError(400, "La canción ya no está disponible.");
      return { id, nota, cancion: audio, ref: c.codigo, nombre: c.nombre, url: c.url, idea: c.idea, ganchoS: c.ganchoS };
    });
    const automatico = !soloChat && await getSetting("conceptos.crear_lote") === true;
    await db.insert(pedidos).values({
      ...p, usuario: user.id, producto: producto.name, variante: variante?.name ?? "",
      conceptos, estado: "nuevo", automatico
    }).onConflictDoNothing();
    [pedido] = await db.select().from(pedidos).where(condicion);
  }
  if (soloChat && pedido.automatico) throw new HttpError(409, "La clave ya corresponde a un pedido automático.");
  return procesar(user, pedido);
}

export async function reintentar(user: AuthUser, idPedido: unknown) {
  const valor = id.safeParse(idPedido);
  if (!valor.success) throw new HttpError(400, "Pedido no válido.");
  const [pedido] = await getDb().select().from(pedidos).where(and(eq(pedidos.id, valor.data), eq(pedidos.usuario, user.id)));
  if (!pedido) throw new HttpError(404, "Pedido no disponible.");
  return procesar(user, pedido);
}

async function procesar(user: AuthUser, pedido: Pedido) {
  if (!pedido.automatico || pedido.estado !== "nuevo") return pedido;
  const db = getDb();
  const producto = await getProductFor(user, pedido.productoId);
  if (producto.archivedAt) throw new HttpError(400, "Producto archivado.");
  // El lote y su vínculo se confirman juntos antes de usar las funciones que abren su propia conexión.
  const donde = eq(pedidos.id, pedido.id);
  await db.transaction(async tx => {
    const [actual] = await tx.select().from(pedidos).where(donde).for("update", { skipLocked: true });
    if (!actual) throw new HttpError(409, "El pedido ya se está procesando.");
    if (actual.batchId || actual.estado !== "nuevo") return;
    const lote = await createBatch(user, (`Conceptos · ${actual.id} · ${actual.producto}`).slice(0, 90), {}, tx);
    await tx.update(pedidos).set({ batchId: lote.id }).where(donde);
  });
  const resultado = await db.transaction(async tx => {
    const [actual] = await tx.select().from(pedidos).where(donde).for("update", { skipLocked: true });
    if (!actual) throw new HttpError(409, "El pedido ya se está procesando.");
    if (actual.estado !== "nuevo") return actual;
    let error: string | null = null;
    try {
      const lote = await getBatchFor(user, actual.batchId!);
      if (lote.status === "borrador") {
        // Mientras descarga, el enlace solo existe en la tarea. referenceUrl llega después.
        const tareas = schema.agentTasks;
        const hechos = await db.select({ url: videos.referenceUrl, pendiente: tareas.url }).from(videos)
          .leftJoin(tareas, and(eq(tareas.videoId, videos.id), eq(tareas.kind, "link_download")))
          .where(eq(videos.batchId, lote.id));
        for (const c of actual.conceptos) {
          if (hechos.some(v => v.url === c.url || v.pendiente === c.url)) continue;
          await addVideoToBatch(user, lote.id, {
            productId: actual.productoId, variantId: actual.varianteId,
            avatarMode: "automatico", avatarPhotoId: null, kind: "desde_cero", linkUrl: c.url,
            songId: c.cancion!.id, adaptation: textoDelConcepto(actual, c)
          });
        }
        await sendBatch(user, lote.id);
      }
    } catch (e) {
      error = e instanceof HttpError ? e.message : "No se pudo completar el lote. Reintenta el pedido.";
    }
    const [fila] = await tx.update(pedidos).set({ error, estado: error ? "nuevo" : "en_marcha", updatedAt: new Date() }).where(donde).returning();
    return fila;
  });
  if (resultado.error) throw new HttpError(409, resultado.error);
  return resultado;
}
