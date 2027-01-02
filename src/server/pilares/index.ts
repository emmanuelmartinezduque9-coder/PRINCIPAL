import { createHash } from "node:crypto";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema } from "@/db/client";
import { linkOf } from "@/lib/links";
import type { AuthUser } from "@/server/auth";
import { HttpError } from "@/server/http";
import { disponibles } from "@/server/panel/descargas";
import type { EditSpec } from "@/server/videos/edits";

const { pilares: p, edits: e, editRuns: r, songs: s } = schema;
export type Pilar = typeof p.$inferSelect;
export type Ficha = EditSpec & { origenId?: number; enlaceEdicionId?: number; rotulosFijos?: import("@/server/videos/mapa-montaje").OwnerCue[] | null };
const id = z.number().int().positive();
const base = { elemento: z.string().regex(/^(app|chat)-[1-9]\d{0,14}$/), version: id };
const entrada = z.union([
  z.strictObject({ reintentar: id }),
  z.strictObject({ ...base, tipo: z.literal("texto"), texto: z.string().max(schema.MAX_EDIT_TEXT).refine(x => !!x.trim()) }),
  z.strictObject({ ...base, tipo: z.literal("texto"), enlace: z.string().trim() }),
  z.strictObject({ ...base, tipo: z.literal("audio"), cancionId: id }),
  z.strictObject({ ...base, tipo: z.literal("sitio"), sitio: z.string().trim().min(1).max(3000) }),
]);

async function fuentes(user: AuthUser, elemento?: string) {
  const filas = await disponibles(user, elemento ? [elemento] : undefined);
  const ids = filas.flatMap(x => x.edicion ? [x.edicion] : []);
  // La lista no necesita traer todos los planes, las tomas y las referencias.
  const resumen = sql`jsonb_build_object('texts', ${r.spec}->'texts', 'song', ${r.spec}->'song',
    'product', ${r.spec}->'product', 'clips', jsonb_build_array(${r.spec}->'clips'->0))`;
  const runs = await getDb().select({ id: e.id, spec: elemento ? r.spec : resumen, ms: e.durationMs, check: e.selfCheck })
    .from(e).innerJoin(r, and(eq(e.taskId, r.id), eq(e.videoId, r.videoId), eq(r.status, "done")))
    .where(inArray(e.id, ids));
  const porId = new Map(runs.map(x => [x.id, x]));
  return filas.map(x => {
    const run = porId.get(x.edicion ?? 0);
    const spec = run?.spec as Ficha | undefined;
    const falta = spec?.clips?.[0] && spec.texts && spec.product ? null : "Este vídeo se retocó a mano y no se puede volver a montar.";
    const motivos = x.edicion ? { texto: falta, audio: falta, sitio: falta } :
      { texto: "El texto ya está grabado en el vídeo.", audio: null, sitio: "Este vídeo del chat no tiene una tarjeta que se pueda duplicar." };
    return { ...x, spec, ms: run?.ms, check: run?.check, motivos };
  });
}

export async function origen(user: AuthUser, pedido: Pilar["pedido"]) {
  const [x] = await fuentes(user, pedido.elemento);
  if (!x || x.version !== pedido.version) throw new HttpError(404, "El vídeo ha cambiado o ya no está disponible. Actualiza la lista.");
  const motivo = x.motivos[pedido.tipo];
  if (motivo) throw new HttpError(400, motivo);
  return x;
}

export async function listar(user: AuthUser) {
  const filas = await fuentes(user);
  const chats = filas.filter(x => !x.edicion).map(x => x.elemento);
  const canciones = await getDb().select({ elemento: p.elemento, titulo: p.detalle }).from(p).where(inArray(p.elemento, chats));
  const pistas = new Map(canciones.map(c => [c.elemento, c.titulo]));
  const videos = filas.map(({ elemento, version, titulo, fecha, motivos, spec }) =>
    ({ elemento, version, titulo, fecha, motivos, texto: spec?.texts?.main || null, cancion: spec?.song?.title ?? pistas.get(elemento) ?? null }));
  const grupos = new Map<string, typeof videos>();
  filas.forEach(({ cuenta }, i) => {
    if (!grupos.has(cuenta)) grupos.set(cuenta, []);
    grupos.get(cuenta)!.push(videos[i]);
  });
  const historial = await getDb().select().from(p).where(user.role === "dueno" ? undefined : eq(p.usuario, user.id)).orderBy(desc(p.id)).limit(40);
  return { cuentas: Array.from(grupos, ([cuenta, videos]) => ({ cuenta, videos })),
    pilares: historial.map(({ id, pedido, cuenta, titulo, detalle, estado, error, elemento, version, loteId, fecha }) =>
      ({ id, tipo: pedido.tipo, cuenta, titulo, detalle, estado, error, elemento, version, loteId, fecha })) };
}

export async function cancion(id: number) {
  const [song] = await getDb().select({ id: s.id, title: s.title, durationMs: s.durationMs, startMs: s.startMs, dropMs: s.dropMs })
    .from(s).where(eq(s.id, id));
  if (!song) throw new HttpError(404, "La canción ya no está en la biblioteca.");
  return song;
}

export async function pedir(user: AuthUser, body: unknown) {
  const result = entrada.safeParse(body);
  if (!result.success) throw new HttpError(400, "Elige un solo cambio y completa sus datos.");
  const datos = result.data;
  const db = getDb();
  if ("reintentar" in datos) {
    const [prev] = await db.select().from(p).where(and(eq(p.id, datos.reintentar), user.role === "dueno" ? undefined : eq(p.usuario, user.id)));
    if (!prev) throw new HttpError(404, "No encuentro ese pilar.");
    await origen(user, prev.pedido);
    if (prev.clave) return { id: prev.id };
    if (prev.estado !== "fallido") throw new HttpError(409, "Este pilar ya se hizo.");
    return encolar(prev.usuario, prev.pedido, prev.detalle, prev);
  }
  const pedido: Pilar["pedido"] = datos;
  if (pedido.enlace !== undefined) {
    const url = linkOf(pedido.enlace);
    if (!url || !/(^|\.)(instagram|tiktok)\.com$/.test(new URL(url).hostname)) throw new HttpError(400, "Pega un enlace de Instagram o TikTok.");
    pedido.enlace = url;
  }
  const x = await origen(user, pedido);
  const detalle = pedido.cancionId ? (await cancion(pedido.cancionId)).title : (pedido.texto ?? pedido.enlace ?? pedido.sitio)!;
  return encolar(user.id, pedido, detalle, x);
}

async function encolar(usuario: number, pedido: Pilar["pedido"], detalle: string, fuente: { cuenta: string; titulo: string; loteId?: number | null }) {
  const clave = createHash("sha256").update(JSON.stringify([usuario, pedido.elemento, pedido.version, pedido.tipo, pedido.cancionId ?? pedido.texto ?? pedido.sitio, pedido.enlace])).digest("hex");
  const [row] = await getDb().insert(p).values({ usuario, pedido, detalle, cuenta: fuente.cuenta, titulo: fuente.titulo, clave, loteId: fuente.loteId })
    .onConflictDoUpdate({ target: p.clave, set: { clave: sql`excluded.clave` } }).returning({ id: p.id });
  return row;
}
