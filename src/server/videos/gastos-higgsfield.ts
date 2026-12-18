import { sql } from "drizzle-orm";
import { getDb } from "@/db/client";
import type { AuthUser } from "@/server/auth";
import { HttpError } from "@/server/http";
import { productNamesByIds } from "@/server/products";

/**
 * «Gastos Higgsfield»: lo que se ha gastado en Higgsfield, sacado solo de las tablas que ya lo apuntan
 * (nunca cifras inventadas):
 * - `generations` (`frame` = imagen, `clip` = vídeo, `upscale` = mejora; con sufijo `:N` opcional),
 * - `dubs` (doblajes),
 * - `product_intakes.mockup_credits` (mockups, solo con `mockup_status = 'hecho'`),
 * - `product_brand_assets.credits` (imágenes de marca, solo con `status = 'hecho'`).
 *
 * Cómo se cuenta cada fila (`cargoDe`):
 * - con `credits_spent` → ese es el gasto real, sea cual sea el estado;
 * - sin él y en `submitted` («enviado») o `unknown` («desconocido») → sus `quoted_credits` son
 *   «presupuestados sin cobrar», aparte del gasto;
 * - sin él y terminada (`done`) → cuenta `quoted_credits` como gasto;
 * - sin él y en cualquier otro estado (fallida, no enviada…) → no cuenta.
 *
 * Solo el dueño ve esta sección (como «Gasto»). Solo lee: nunca genera ni compra nada.
 */

export const UMBRAL_AVISO = 100;

export type TipoGasto = "imagen" | "video" | "mejora" | "doblaje" | "mockup" | "marca";
export const TIPOS: TipoGasto[] = ["imagen", "video", "mejora", "doblaje", "mockup", "marca"];

export type Periodo = "hoy" | "7d" | "mes" | "rango";

export interface Rango {
  desde: Date;
  hasta: Date;
}

/** Créditos de una fila: gasto real y presupuestado sin cobrar (ver arriba). */
export function cargoDe(status: string, creditsSpent: number | null, quotedCredits: number | null): { gastado: number; presupuestado: number } {
  if (creditsSpent !== null) return { gastado: creditsSpent, presupuestado: 0 };
  const quoted = quotedCredits ?? 0;
  if (status === "submitted" || status === "unknown") return { gastado: 0, presupuestado: quoted };
  if (status === "done") return { gastado: quoted, presupuestado: 0 };
  return { gastado: 0, presupuestado: 0 };
}

/** `frame`, `frame:2`… → imagen; `clip` → vídeo; `upscale` → mejora. */
export function tipoDeGeneracion(kind: string): TipoGasto {
  const base = kind.split(":")[0];
  if (base === "clip") return "video";
  if (base === "upscale") return "mejora";
  return "imagen";
}

const DIA = 86_400_000;

/**
 * El rango de fechas de un periodo, en hora de Madrid (la del dueño): «hoy» desde las 0:00, «7d» los
 * últimos siete días contando hoy, «mes» desde el día 1. «rango» usa `desde` y `hasta` (días enteros).
 */
export function rangoDe(periodo: Periodo, ahora = new Date(), desde?: string | null, hasta?: string | null): Rango {
  const hoy = inicioDelDia(ahora);
  if (periodo === "hoy") return { desde: hoy, hasta: ahora };
  if (periodo === "7d") return { desde: new Date(hoy.getTime() - 6 * DIA), hasta: ahora };
  if (periodo === "mes") {
    const { y, m } = partesMadrid(ahora);
    return { desde: medianocheMadrid(y, m, 1), hasta: ahora };
  }
  const d = fechaValida(desde);
  const h = fechaValida(hasta);
  if (!d || !h) throw new HttpError(400, "Elige las dos fechas del rango");
  const inicio = medianocheMadrid(...d);
  const fin = new Date(medianocheMadrid(...h).getTime() + DIA);
  if (fin <= inicio) throw new HttpError(400, "La fecha final va antes que la inicial");
  return { desde: inicio, hasta: fin };
}

function fechaValida(value: string | null | undefined): [number, number, number] | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value ?? "");
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  return [y, mo, d];
}

function partesMadrid(date: Date): { y: number; m: number; d: number } {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Madrid", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(date);
  const get = (t: string) => Number(parts.find((p) => p.type === t)!.value);
  return { y: get("year"), m: get("month"), d: get("day") };
}

/** La medianoche de Madrid de ese día, como instante. */
function medianocheMadrid(y: number, m: number, d: number): Date {
  const utc = Date.UTC(y, m - 1, d);
  // Diferencia de Madrid con UTC ese día (1 h en invierno, 2 h en verano).
  const enMadrid = new Date(new Date(utc).toLocaleString("en-US", { timeZone: "Europe/Madrid" }));
  const enUtc = new Date(new Date(utc).toLocaleString("en-US", { timeZone: "UTC" }));
  return new Date(utc - (enMadrid.getTime() - enUtc.getTime()));
}

function inicioDelDia(date: Date): Date {
  const { y, m, d } = partesMadrid(date);
  return medianocheMadrid(y, m, d);
}

function soloDueno(user: AuthUser) {
  if (user.role !== "dueno") throw new HttpError(403, "Solo el dueño ve los gastos de Higgsfield");
}

// ─── Filas crudas ────────────────────────────────────────────────────────────────────────────────

interface FilaGasto {
  tipo: TipoGasto;
  videoId: number | null;
  gastado: number;
  presupuestado: number;
}

const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));

async function filasDelPeriodo(rango: Rango): Promise<FilaGasto[]> {
  const db = getDb();
  const gens = await db.execute(sql`
    select video_id, kind, status, credits_spent, quoted_credits from generations
    where intent_at >= ${rango.desde} and intent_at < ${rango.hasta}`);
  const dubs = await db.execute(sql`
    select video_id, status, credits_spent, quoted_credits from dubs
    where created_at >= ${rango.desde} and created_at < ${rango.hasta}`);
  const mockups = await db.execute(sql`
    select mockup_credits from product_intakes
    where mockup_status = 'hecho' and mockup_credits is not null and created_at >= ${rango.desde} and created_at < ${rango.hasta}`);
  const marca = await db.execute(sql`
    select credits from product_brand_assets
    where status = 'hecho' and credits is not null and updated_at >= ${rango.desde} and updated_at < ${rango.hasta}`);
  return [
    ...gens.rows.map((r) => ({ tipo: tipoDeGeneracion(String(r.kind)), videoId: num(r.video_id), ...cargoDe(String(r.status), num(r.credits_spent), num(r.quoted_credits)) })),
    ...dubs.rows.map((r) => ({ tipo: "doblaje" as const, videoId: num(r.video_id), ...cargoDe(String(r.status), num(r.credits_spent), num(r.quoted_credits)) })),
    ...mockups.rows.map((r) => ({ tipo: "mockup" as const, videoId: null, gastado: Number(r.mockup_credits), presupuestado: 0 })),
    ...marca.rows.map((r) => ({ tipo: "marca" as const, videoId: null, gastado: Number(r.credits), presupuestado: 0 })),
  ];
}

/** Suma por tipo y total. */
export function totalesDe(filas: FilaGasto[]): { porTipo: Record<TipoGasto, number>; total: number; presupuestado: number } {
  const porTipo = Object.fromEntries(TIPOS.map((t) => [t, 0])) as Record<TipoGasto, number>;
  let total = 0;
  let presupuestado = 0;
  for (const f of filas) {
    porTipo[f.tipo] += f.gastado;
    total += f.gastado;
    presupuestado += f.presupuestado;
  }
  return { porTipo, total, presupuestado };
}

// ─── Resumen ─────────────────────────────────────────────────────────────────────────────────────

export interface VideoGasto {
  videoId: number;
  titulo: string;
  productoId: number;
  producto: string;
  persona: string;
  loteId: number | null;
  lote: string | null;
  fecha: string;
  /** Créditos gastados en el periodo. */
  creditos: number;
  presupuestado: number;
  /** Créditos de toda la vida del vídeo (el aviso mira este). */
  totalVideo: number;
  excede: boolean;
}

export interface ImagenProducto {
  id: string;
  tipo: "mockup" | "marca";
  detalle: string;
  producto: string;
  fecha: string;
  creditos: number;
  fotoId: number | null;
}

export interface ResumenGastos {
  desde: string;
  hasta: string;
  porTipo: Record<TipoGasto, number>;
  total: number;
  presupuestado: number;
  videos: VideoGasto[];
  imagenesProducto: ImagenProducto[];
  umbral: number;
  /** Vídeos que acaban de pasar de 100 créditos y aún no se han visto (cada uno sale una sola vez). */
  avisosNuevos: AvisoGasto[];
}

/** Totales del periodo, la tabla por vídeo y la de imágenes de producto. Solo el dueño. */
export async function resumenGastos(user: AuthUser, rango: Rango): Promise<ResumenGastos> {
  soloDueno(user);
  const db = getDb();
  const filas = await filasDelPeriodo(rango);
  const { porTipo, total, presupuestado } = totalesDe(filas);

  const porVideo = new Map<number, { gastado: number; presupuestado: number }>();
  for (const f of filas) {
    if (f.videoId === null) continue;
    const acc = porVideo.get(f.videoId) ?? { gastado: 0, presupuestado: 0 };
    acc.gastado += f.gastado;
    acc.presupuestado += f.presupuestado;
    porVideo.set(f.videoId, acc);
  }
  const ids = [...porVideo.keys()];
  const totales = await totalesDeVideos(ids);
  const videos: VideoGasto[] = [];
  if (ids.length > 0) {
    const info = await db.execute(sql`
      select v.id, v.title, v.product_id, v.created_at, v.batch_id, b.name as batch_name, u.name as persona
      from videos v
      left join batches b on b.id = v.batch_id
      left join users u on u.id = v.created_by
      where v.id in (${sql.join(ids.map((id) => sql`${id}`), sql`, `)})`);
    const productos = await productNamesByIds([...new Set(info.rows.map((r) => Number(r.product_id)))]);
    for (const r of info.rows) {
      const id = Number(r.id);
      const acc = porVideo.get(id)!;
      const totalVideo = totales.get(id) ?? acc.gastado;
      videos.push({
        videoId: id,
        titulo: String(r.title),
        productoId: Number(r.product_id),
        producto: productos.get(Number(r.product_id)) ?? "—",
        persona: r.persona ? String(r.persona) : "—",
        loteId: num(r.batch_id),
        lote: r.batch_name ? String(r.batch_name) : null,
        fecha: new Date(r.created_at as string).toISOString(),
        creditos: acc.gastado,
        presupuestado: acc.presupuestado,
        totalVideo,
        excede: totalVideo > UMBRAL_AVISO,
      });
    }
    videos.sort((a, b) => b.creditos - a.creditos || b.videoId - a.videoId);
  }

  const [imagenesProducto, avisosNuevos] = await Promise.all([imagenesDeProducto(rango), revisarAvisos()]);
  return { desde: rango.desde.toISOString(), hasta: rango.hasta.toISOString(), porTipo, total, presupuestado, videos, imagenesProducto, umbral: UMBRAL_AVISO, avisosNuevos };
}

/** Gasto real de toda la vida de cada vídeo (generaciones y doblajes). */
export async function totalesDeVideos(ids: number[]): Promise<Map<number, number>> {
  const out = new Map<number, number>();
  if (ids.length === 0) return out;
  const lista = sql.join(ids.map((id) => sql`${id}`), sql`, `);
  const filas = await getDb().execute(sql`
    select video_id, status, credits_spent, quoted_credits from generations where video_id in (${lista})
    union all
    select video_id, status, credits_spent, quoted_credits from dubs where video_id in (${lista})`);
  for (const r of filas.rows) {
    const id = Number(r.video_id);
    out.set(id, (out.get(id) ?? 0) + cargoDe(String(r.status), num(r.credits_spent), num(r.quoted_credits)).gastado);
  }
  return out;
}

async function imagenesDeProducto(rango: Rango): Promise<ImagenProducto[]> {
  const db = getDb();
  const mockups = await db.execute(sql`
    select id, product_id, created_at, mockup_credits, mockup_photo_id from product_intakes
    where mockup_status = 'hecho' and mockup_credits is not null and created_at >= ${rango.desde} and created_at < ${rango.hasta}`);
  const marca = await db.execute(sql`
    select id, product_id, kind, updated_at, credits, photo_id from product_brand_assets
    where status = 'hecho' and credits is not null and updated_at >= ${rango.desde} and updated_at < ${rango.hasta}`);
  const productos = await productNamesByIds([...new Set([...mockups.rows, ...marca.rows].map((r) => Number(r.product_id)))]);
  const KIND: Record<string, string> = { marca: "Imagen de marca", logo_web: "Logo de la web", caja: "Caja" };
  return [
    ...mockups.rows.map((r) => ({
      id: `mockup-${r.id}`,
      tipo: "mockup" as const,
      detalle: "Mockup",
      producto: productos.get(Number(r.product_id)) ?? "—",
      fecha: new Date(r.created_at as string).toISOString(),
      creditos: Number(r.mockup_credits),
      fotoId: num(r.mockup_photo_id),
    })),
    ...marca.rows.map((r) => ({
      id: `marca-${r.id}`,
      tipo: "marca" as const,
      detalle: KIND[String(r.kind)] ?? String(r.kind),
      producto: productos.get(Number(r.product_id)) ?? "—",
      fecha: new Date(r.updated_at as string).toISOString(),
      creditos: Number(r.credits),
      fotoId: num(r.photo_id),
    })),
  ].sort((a, b) => b.fecha.localeCompare(a.fecha));
}

// ─── Detalle de un vídeo ─────────────────────────────────────────────────────────────────────────

export interface GeneracionGasto {
  id: string;
  ronda: number | null;
  tipo: TipoGasto;
  kind: string;
  modelo: string | null;
  estado: string;
  creditos: number;
  presupuestado: number;
  fecha: string;
  terminada: string | null;
  /** Miniaturas de sus resultados (`/api/resultados/<id>/miniatura`). */
  miniaturas: number[];
}

/** Cada ronda y cada generación de un vídeo (también las de fuera del periodo), con sus créditos. */
export async function detalleGastosVideo(user: AuthUser, videoId: number): Promise<GeneracionGasto[]> {
  soloDueno(user);
  if (!Number.isSafeInteger(videoId) || videoId <= 0) throw new HttpError(404, "No existe ese vídeo");
  const db = getDb();
  const gens = await db.execute(sql`
    select g.id, g.kind, g.round, g.status, g.credits_spent, g.quoted_credits, g.request->>'model' as model, g.intent_at, g.finished_at,
      coalesce((select json_agg(r.id order by r.index) from generation_results r where r.generation_id = g.id and r.ok and r.thumb is not null), '[]') as thumbs
    from generations g where g.video_id = ${videoId} order by g.round, g.id`);
  const dubs = await db.execute(sql`
    select id, status, credits_spent, quoted_credits, language, created_at, updated_at from dubs where video_id = ${videoId} order by id`);
  return [
    ...gens.rows.map((r) => ({
      id: `gen-${r.id}`,
      ronda: Number(r.round),
      tipo: tipoDeGeneracion(String(r.kind)),
      kind: String(r.kind),
      modelo: r.model ? String(r.model) : null,
      estado: String(r.status),
      ...cargoTexto(String(r.status), num(r.credits_spent), num(r.quoted_credits)),
      fecha: new Date(r.intent_at as string).toISOString(),
      terminada: r.finished_at ? new Date(r.finished_at as string).toISOString() : null,
      miniaturas: (typeof r.thumbs === "string" ? JSON.parse(r.thumbs) : (r.thumbs as number[])).map(Number),
    })),
    ...dubs.rows.map((r) => ({
      id: `dub-${r.id}`,
      ronda: null,
      tipo: "doblaje" as const,
      kind: "doblaje",
      modelo: `dubbing (${String(r.language)})`,
      estado: String(r.status),
      ...cargoTexto(String(r.status), num(r.credits_spent), num(r.quoted_credits)),
      fecha: new Date(r.created_at as string).toISOString(),
      terminada: r.status === "done" ? new Date(r.updated_at as string).toISOString() : null,
      miniaturas: [],
    })),
  ];
}

function cargoTexto(status: string, spent: number | null, quoted: number | null) {
  const { gastado, presupuestado } = cargoDe(status, spent, quoted);
  return { creditos: gastado, presupuestado };
}

// ─── Aviso de gasto excesivo ─────────────────────────────────────────────────────────────────────

export interface AvisoGasto {
  videoId: number;
  titulo: string;
  creditos: number;
  desde: string;
}

/**
 * Apunta los vídeos que acaban de pasar de 100 créditos (una sola fila por vídeo, para siempre) y
 * devuelve los que aún no se han avisado. Los que ya los pasaban al activar el aviso se apuntaron como
 * avisados en la migración (`baseline`), así que no salen. Llamarlo muchas veces no repite avisos.
 */
export async function revisarAvisos(): Promise<AvisoGasto[]> {
  const db = getDb();
  await db.execute(sql`
    insert into higgsfield_spend_alerts (video_id, credits)
    select video_id, sum(gastado)::int from (
      select video_id, case when credits_spent is not null then credits_spent when status = 'done' then quoted_credits else 0 end as gastado from generations
      union all
      select video_id, case when credits_spent is not null then credits_spent when status = 'done' then quoted_credits else 0 end from dubs
    ) t group by video_id having sum(gastado) > ${UMBRAL_AVISO}
    on conflict (video_id) do nothing`);
  const pendientes = await db.execute(sql`
    select a.video_id, a.credits, a.created_at, v.title from higgsfield_spend_alerts a join videos v on v.id = a.video_id
    where a.notified_at is null order by a.created_at, a.video_id`);
  return pendientes.rows.map((r) => ({ videoId: Number(r.video_id), titulo: String(r.title), creditos: Number(r.credits), desde: new Date(r.created_at as string).toISOString() }));
}

/** Avisos ya vistos: no vuelven a salir nunca. Solo el dueño. */
export async function marcarAvisados(user: AuthUser, videoIds: number[]): Promise<void> {
  soloDueno(user);
  const ids = videoIds.filter((id) => Number.isSafeInteger(id) && id > 0);
  if (ids.length === 0) return;
  await getDb().execute(sql`
    update higgsfield_spend_alerts set notified_at = now()
    where notified_at is null and video_id in (${sql.join(ids.map((id) => sql`${id}`), sql`, `)})`);
}

// ─── Gasto por cuenta de Higgsfield (lo que dice la propia cuenta) ───────────────────────────────

export interface GastoCuenta {
  cuenta: string;
  /** Quién la usa en la app (el dueño, las personas asignadas…). */
  usan: string[];
  gastado: number;
  devuelto: number;
  movimientos: number;
  porModelo: Array<{ modelo: string; creditos: number }>;
  error: string | null;
}

/** Suma el gasto de una lista de movimientos dentro del rango (los `spend` restan; los `refund` devuelven). */
export function sumarMovimientos(items: Array<{ model: string; credits: number; action: string; at: Date }>, rango: Rango) {
  let gastado = 0;
  let devuelto = 0;
  let movimientos = 0;
  const porModelo = new Map<string, number>();
  for (const t of items) {
    if (t.at < rango.desde || t.at >= rango.hasta) continue;
    if (t.action === "spend" && t.credits < 0) {
      gastado += -t.credits;
      movimientos += 1;
      porModelo.set(t.model, (porModelo.get(t.model) ?? 0) + -t.credits);
    } else if (t.action === "refund" && t.credits > 0) {
      devuelto += t.credits;
    }
  }
  return {
    gastado: Math.round(gastado * 100) / 100,
    devuelto: Math.round(devuelto * 100) / 100,
    movimientos,
    porModelo: [...porModelo].map(([modelo, creditos]) => ({ modelo, creditos: Math.round(creditos * 100) / 100 })).sort((a, b) => b.creditos - a.creditos),
  };
}

/**
 * El gasto real de cada cuenta de Higgsfield conectada, leído de su historial de movimientos
 * (`transactions`). Una cuenta conectada en varios sitios (personal y compartida) se cuenta una vez.
 * Solo lee; si una cuenta no responde, sale con su error y las demás siguen.
 */
export async function gastoPorCuenta(user: AuthUser, rango: Rango): Promise<GastoCuenta[]> {
  soloDueno(user);
  const { listHiggsfieldCredentials } = await import("@/server/credentials");
  const { personalAccount, sharedAccount, slotOfKind } = await import("@/connectors/higgsfield/account");
  const { createHiggsfieldPort } = await import("@/connectors/higgsfield/adapter");
  const { getHiggsfield, higgsfieldFakeMode } = await import("@/connectors/higgsfield");
  const db = getDb();
  const personas = new Map((await db.execute(sql`select id, name, role from users`)).rows.map((r) => [Number(r.id), { name: String(r.name), dueno: r.role === "dueno" }]));
  const asignadas = (await db.execute(sql`select user_id, owner_id, slot from higgsfield_assignments`)).rows.map((r) => ({ userId: Number(r.user_id), ownerId: Number(r.owner_id), slot: Number(r.slot) }));

  const cuentas = new Map<string, { account: ReturnType<typeof personalAccount>; usan: Set<string> }>();
  for (const cred of await listHiggsfieldCredentials()) {
    const slot = slotOfKind(cred.kind);
    const account = slot ? sharedAccount(cred.userId, slot) : personalAccount(cred.userId);
    const key = cred.email ?? `${cred.userId}:${cred.kind}`;
    const entry = cuentas.get(key) ?? { account, usan: new Set<string>() };
    const persona = personas.get(cred.userId);
    if (slot) {
      for (const a of asignadas.filter((x) => x.ownerId === cred.userId && x.slot === slot)) entry.usan.add(personas.get(a.userId)?.name ?? `persona ${a.userId}`);
      if (asignadas.every((x) => !(x.ownerId === cred.userId && x.slot === slot))) entry.usan.add(`compartida ${slot} (sin asignar)`);
    } else {
      // El dueño usa su personal; un colaborador, la suya si no tiene una compartida asignada.
      if (persona?.dueno || !asignadas.some((x) => x.userId === cred.userId)) entry.usan.add(persona?.name ?? `persona ${cred.userId}`);
    }
    cuentas.set(key, entry);
  }

  return Promise.all(
    [...cuentas].map(async ([cuenta, { account, usan }]) => {
      const base = { cuenta, usan: [...usan] };
      try {
        const port = higgsfieldFakeMode() ? getHiggsfield() : createHiggsfieldPort({ account });
        if (!port.transactions) return { ...base, gastado: 0, devuelto: 0, movimientos: 0, porModelo: [], error: "Esta cuenta no da su historial" };
        const items = await port.transactions(account.userId, rango.desde);
        return { ...base, ...sumarMovimientos(items, rango), error: null };
      } catch {
        return { ...base, gastado: 0, devuelto: 0, movimientos: 0, porModelo: [], error: "No se pudo leer esta cuenta (¿desconectada?)" };
      }
    }),
  ).then((rows) => rows.sort((a, b) => b.gastado - a.gastado));
}
