import { sql } from "drizzle-orm";
import { getDb } from "@/db/client";
import type { HiggsfieldPort } from "@/connectors/higgsfield/port";
import type { AuthUser } from "@/server/auth";
import { HttpError } from "@/server/http";
import { getObjectStore } from "@/lib/object-store";
import { productNamesByIds } from "@/server/products";
import { videosDeLimpiezas } from "./referencia-limpia";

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
  // Hasta el final de hoy: lo apuntado en este mismo instante (con microsegundos) también entra.
  const finDeHoy = new Date(hoy.getTime() + DIA);
  if (periodo === "hoy") return { desde: hoy, hasta: finDeHoy };
  if (periodo === "7d") return { desde: new Date(hoy.getTime() - 6 * DIA), hasta: finDeHoy };
  if (periodo === "mes") {
    const { y, m } = partesMadrid(ahora);
    return { desde: medianocheMadrid(y, m, 1), hasta: finDeHoy };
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
  const KIND: Record<string, string> = { marca: "Imagen de marca", logo_web: "Logo de la web", caja: "Caja", apagado: "Versión apagada" };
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
  /** El archivo de cada resultado en Higgsfield y su trabajo, para abrir exactamente lo que costó. */
  enlaces: Array<{ url: string; jobId: string }>;
}

/** Cada ronda y cada generación de un vídeo (también las de fuera del periodo), con sus créditos. */
export async function detalleGastosVideo(user: AuthUser, videoId: number): Promise<GeneracionGasto[]> {
  soloDueno(user);
  if (!Number.isSafeInteger(videoId) || videoId <= 0) throw new HttpError(404, "No existe ese vídeo");
  const db = getDb();
  const gens = await db.execute(sql`
    select g.id, g.kind, g.round, g.status, g.credits_spent, g.quoted_credits, g.request->>'model' as model, g.intent_at, g.finished_at,
      coalesce((select json_agg(r.id order by r.index) from generation_results r where r.generation_id = g.id and r.ok and r.thumb is not null), '[]') as thumbs,
      coalesce((select json_agg(json_build_object('url', r.url, 'jobId', r.job_id) order by r.index) from generation_results r where r.generation_id = g.id and r.ok and r.job_id is not null), '[]') as enlaces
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
      enlaces: (typeof r.enlaces === "string" ? JSON.parse(r.enlaces) : (r.enlaces as Array<{ url: string; jobId: string }>))
        .filter((e: { jobId: string }) => /^[0-9a-f-]{36}$/i.test(e.jobId ?? ""))
        .map((e: { jobId: string }) => ({ url: enlaceGeneracion(e.jobId), jobId: e.jobId })),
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
      enlaces: [],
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

export interface CuentaHiggsfield {
  cuenta: string;
  /** Quién la usa en la app (el dueño, las personas asignadas…). */
  usan: string[];
  /** Lo que dice Higgsfield ahora mismo; null si la cuenta no responde. */
  saldo: number | null;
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
 * Las cuentas de Higgsfield conectadas, con su saldo y quién las usa. Una cuenta conectada en varios sitios
 * (personal y compartida) sale una vez. Su gasto se pide aparte, cuenta a cuenta.
 */
export async function cuentasHiggsfield(user: AuthUser): Promise<CuentaHiggsfield[]> {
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
      const port = higgsfieldFakeMode() ? getHiggsfield() : createHiggsfieldPort({ account });
      return { cuenta, usan: [...usan], saldo: await port.balance(account.userId).then((b) => b.credits, () => null) };
    }),
  ).then((rows) => rows.sort((a, b) => (b.saldo ?? -1) - (a.saldo ?? -1) || a.cuenta.localeCompare(b.cuenta)));
}

// ─── Apuntar el gasto real de cada generación ────────────────────────────────────────────────────

/**
 * Desde diciembre de 2026 Higgsfield ya no devuelve lo cobrado al enviar ni al consultar un trabajo, y la
 * app no cotiza antes de generar: las generaciones quedaban con 0 créditos. El cobro sí sale en el
 * historial de la cuenta (`transactions`), en el mismo segundo en que se envía el trabajo. Aquí se
 * atribuye a cada generación lo que su cuenta cobró en la ventana de su envío, sin usar un cobro dos veces.
 */
/** Página de la generación exacta en Higgsfield (la misma a la que lleva «Copiar enlace» de su web). */
export const enlaceGeneracion = (jobId: string) => `https://higgsfield.ai/share/${jobId}`;

export interface CobroCuenta {
  key: string;
  /** Nombre del modelo tal como lo pone el historial («Muse Video 2.0»). */
  model: string;
  credits: number;
  at: Date;
}

export interface EnvioGeneracion {
  id: number;
  /** Modelo de la petición («muse_video_2_0»). */
  modelo: string;
  /** Trabajos enviados: un cobro por trabajo. */
  trabajos: number;
  /** Momento del envío: se eligen los cobros más cercanos a él. */
  ancla: Date;
  desde: Date;
  hasta: Date;
}

/** Clave estable de un movimiento (el historial no da identificador). */
export const claveCobro = (t: { model: string; credits: number; at: Date }) => `${t.at.toISOString()}|${t.model}|${t.credits}`;

const normal = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
/** Modelos cuyo nombre en el historial no se parece a su identificador. */
const NOMBRE_EN_HISTORIAL: Record<string, string> = {
  hf_mult_motion_control: "higgsfieldgenjutsumotiontransfer",
  hf_mult_replace_object: "higgsfieldgenjutsuobjectswap",
};

/** ¿Este cobro del historial es del modelo de la petición? («muse_video_2_0» ↔ «Muse Video 2.0»). */
export function esDelModelo(modelo: string, nombreHistorial: string): boolean {
  const h = normal(nombreHistorial);
  const m = NOMBRE_EN_HISTORIAL[modelo] ?? normal(modelo);
  return m.length > 0 && (h === m || h.startsWith(m));
}

/**
 * Cada generación se queda con UN cobro por trabajo, del MISMO modelo y el más cercano a su envío, sin repetir
 * ninguno. Antes se sumaba todo lo cobrado en la ventana y una generación de Muse (8 créditos) se quedaba con los
 * cobros de sus hermanas y con un Seedance de otro vídeo (410 en total, vídeo 43).
 */
export function emparejarCobros(envios: EnvioGeneracion[], cobros: CobroCuenta[], usados: Set<string>): Map<number, { creditos: number; claves: string[] }> {
  const libres = cobros.filter((c) => !usados.has(c.key));
  const out = new Map<number, { creditos: number; claves: string[] }>();
  for (const envio of [...envios].sort((a, b) => a.ancla.getTime() - b.ancla.getTime())) {
    const mios = libres
      .filter((c) => !usados.has(c.key) && c.at >= envio.desde && c.at <= envio.hasta && esDelModelo(envio.modelo, c.model))
      .sort((a, b) => Math.abs(a.at.getTime() - envio.ancla.getTime()) - Math.abs(b.at.getTime() - envio.ancla.getTime()))
      .slice(0, Math.max(1, envio.trabajos));
    for (const c of mios) usados.add(c.key);
    out.set(envio.id, { creditos: Math.ceil(mios.reduce((s, c) => s + c.credits, 0)), claves: mios.map((c) => c.key) });
  }
  return out;
}

const ANTES_DEL_ENVIO_MS = 5_000;
const DESPUES_DEL_ENVIO_MS = 30_000;
/** Sin cobro encontrado pasado este tiempo, se apunta 0 (plan ilimitado o cobro devuelto) y no se reintenta. */
const SIN_COBRO_TRAS_MS = 60 * 60_000;

/** Barrido: apunta el gasto real de las generaciones terminadas sin cargo. Se llama cada pocos minutos. */
export async function apuntarGastoReal(ahora = new Date()): Promise<number> {
  const db = getDb();
  const pendientes = (
    await db.execute(sql`
      select id, hf_account, submit_started_at, submitted_at, request->>'model' as modelo,
        greatest(jsonb_array_length(job_ids), 1) as trabajos from generations
      where credits_spent is null and status in ('done', 'failed') and hf_account is not null
        and submit_started_at is not null and submit_started_at > ${new Date(ahora.getTime() - 3 * 86_400_000)}
        and coalesce(finished_at, submit_started_at) < ${new Date(ahora.getTime() - 2 * 60_000)}
      order by submit_started_at limit 500`)
  ).rows.map((r) => ({
    id: Number(r.id),
    cuenta: String(r.hf_account),
    inicio: new Date(r.submit_started_at as string),
    fin: new Date((r.submitted_at ?? r.submit_started_at) as string),
    modelo: String(r.modelo ?? ""),
    trabajos: Number(r.trabajos ?? 1),
  }));
  if (pendientes.length === 0) return 0;
  const { personalAccount, sharedAccount, slotOfKind } = await import("@/connectors/higgsfield/account");
  const { createHiggsfieldPort } = await import("@/connectors/higgsfield/adapter");
  const { higgsfieldFakeMode } = await import("@/connectors/higgsfield");
  if (higgsfieldFakeMode()) return 0;

  let apuntadas = 0;
  for (const cuenta of new Set(pendientes.map((p) => p.cuenta))) {
    const gens = pendientes.filter((p) => p.cuenta === cuenta);
    const sep = cuenta.indexOf(":");
    const userId = Number(cuenta.slice(0, sep));
    const kind = cuenta.slice(sep + 1);
    const slot = slotOfKind(kind);
    const account = slot ? sharedAccount(userId, slot) : personalAccount(userId);
    const desde = new Date(Math.min(...gens.map((g) => g.inicio.getTime())) - ANTES_DEL_ENVIO_MS);
    let cobros: CobroCuenta[];
    try {
      const port = createHiggsfieldPort({ account });
      if (!port.transactions) continue;
      cobros = (await port.transactions(userId, desde))
        .filter((t) => t.action === "spend" && t.credits < 0)
        .map((t) => ({ key: claveCobro(t), model: t.model, credits: -t.credits, at: t.at }));
    } catch {
      continue; // cuenta desconectada o sin respuesta: se reintenta en el próximo barrido
    }
    const usados = new Set(
      (
        await db.execute(sql`
          select credit_tx from generations where hf_account = ${cuenta} and credit_tx is not null
            and submit_started_at > ${new Date(desde.getTime() - 3_600_000)}`)
      ).rows.flatMap((r) => (Array.isArray(r.credit_tx) ? (r.credit_tx as string[]) : [])),
    );
    const parejas = emparejarCobros(
      gens.map((g) => ({ id: g.id, modelo: g.modelo, trabajos: g.trabajos, ancla: g.fin, desde: new Date(g.inicio.getTime() - ANTES_DEL_ENVIO_MS), hasta: new Date(g.fin.getTime() + DESPUES_DEL_ENVIO_MS) })),
      cobros,
      usados,
    );
    for (const g of gens) {
      const par = parejas.get(g.id)!;
      if (par.claves.length === 0 && ahora.getTime() - g.fin.getTime() < SIN_COBRO_TRAS_MS) continue;
      await db.execute(sql`
        update generations set credits_spent = ${par.creditos}, credit_tx = ${JSON.stringify(par.claves)}::jsonb
        where id = ${g.id} and credits_spent is null`);
      apuntadas += 1;
    }
  }
  return apuntadas;
}

// ─── Gasto por recarga ───────────────────────────────────────────────────────────────────────────

/** Movimientos del historial que meten créditos nuevos en la cuenta (cada uno abre una sección). */
const RECARGAS: Record<string, string> = {
  "Subscription Credits": "Créditos del plan",
  "Credit Package": "Recarga comprada",
  "Registration Credits": "Regalo de alta",
};

export interface Recarga {
  /** null = gasto anterior a la primera recarga que aparece en el historial. */
  tipo: string | null;
  fecha: string | null;
  creditos: number;
  gastado: number;
  devuelto: number;
  caducado: number;
  restante: number;
  cobros: number;
  porModelo: Array<{ modelo: string; creditos: number }>;
  /** Claves de los cobros (para encontrar sus generaciones de la app). */
  claves: string[];
  /** Cada cobro de la sección, del más reciente al más antiguo: lo que salió de ESTA recarga y lo que costó entero. */
  detalle: Array<{ key: string; model: string; credits: number; total: number; at: string }>;
}

/**
 * Reparte el historial de una cuenta entre sus recargas, como las gasta Higgsfield: cada cobro sale de la
 * recarga más antigua que aún tiene saldo; las devoluciones vuelven a la recarga del cobro del mismo modelo
 * más reciente; el «Subscription Credits Reset» del plan caduca lo que quedaba de créditos del plan.
 */
export function repartirPorRecargas(items: Array<{ model: string; credits: number; action: string; at: Date }>): Recarga[] {
  const orden = [...items].sort((a, b) => a.at.getTime() - b.at.getTime());
  const nueva = (tipo: string | null, fecha: Date | null, creditos: number): Recarga & { _m: Map<string, number> } => ({
    tipo, fecha: fecha?.toISOString() ?? null, creditos, gastado: 0, devuelto: 0, caducado: 0, restante: creditos, cobros: 0, porModelo: [], claves: [], detalle: [], _m: new Map(),
  });
  const secciones: Array<ReturnType<typeof nueva>> = [];
  let previa: ReturnType<typeof nueva> | null = null;
  const ultimaDelModelo = new Map<string, ReturnType<typeof nueva>>();
  for (const t of orden) {
    if (t.action === "grant" && RECARGAS[t.model]) {
      secciones.push(nueva(RECARGAS[t.model], t.at, t.credits));
      continue;
    }
    if (t.action === "spend" && t.credits < 0) {
      let falta = -t.credits;
      let primera: ReturnType<typeof nueva> | null = null;
      // Un cobro puede salir de dos recargas (lo último de una y el resto de la siguiente): va en las dos, con su parte.
      const apunta = (sec: ReturnType<typeof nueva>, parte: number) => {
        sec.cobros += 1;
        sec.claves.push(claveCobro(t));
        sec.detalle.push({ key: claveCobro(t), model: t.model, credits: Math.round(parte * 100) / 100, total: -t.credits, at: t.at.toISOString() });
      };
      for (const sec of secciones) {
        if (falta <= 0) break;
        if (sec.restante <= 0) continue;
        const toma = Math.min(sec.restante, falta);
        sec.restante -= toma;
        sec.gastado += toma;
        sec._m.set(t.model, (sec._m.get(t.model) ?? 0) + toma);
        falta -= toma;
        apunta(sec, toma);
        primera ??= sec;
      }
      if (falta > 0) {
        previa ??= nueva(null, null, 0);
        previa.gastado += falta;
        previa._m.set(t.model, (previa._m.get(t.model) ?? 0) + falta);
        apunta(previa, falta);
        primera ??= previa;
      }
      ultimaDelModelo.set(normal(t.model).replace(/(cashback|pricerefund)$/, ""), primera!);
      continue;
    }
    if (t.action === "refund" || (t.action === "grant" && t.credits > 0)) {
      const clave = normal(t.model).replace(/(cashback|pricerefund)$/, "");
      const sec = ultimaDelModelo.get(clave) ?? secciones.findLast((x) => x.gastado > 0) ?? previa;
      if (!sec) continue;
      sec.devuelto += t.credits;
      if (sec.tipo !== null) sec.restante += t.credits;
      continue;
    }
    if (t.action === "deduct" && t.credits < 0) {
      let falta = -t.credits;
      for (const sec of secciones) {
        if (falta <= 0) break;
        if (sec.tipo !== RECARGAS["Subscription Credits"] && sec.tipo !== RECARGAS["Registration Credits"]) continue;
        const quita = Math.min(sec.restante, falta);
        sec.restante -= quita;
        sec.caducado += quita;
        falta -= quita;
      }
    }
  }
  const todas = previa ? [previa, ...secciones] : secciones;
  const red = (n: number) => Math.round(n * 100) / 100;
  return todas
    .map(({ _m, ...r }) => ({
      ...r,
      detalle: [...r.detalle].reverse(),
      gastado: red(r.gastado),
      devuelto: red(r.devuelto),
      caducado: red(r.caducado),
      restante: red(Math.max(0, r.restante)),
      porModelo: [..._m].map(([modelo, creditos]) => ({ modelo, creditos: red(creditos) })).sort((a, b) => b.creditos - a.creditos),
    }))
    .reverse();
}

/** Una recarga en la lista (sin sus cobros: se piden al abrirla). */
export type RecargaResumen = Omit<Recarga, "claves" | "detalle"> & {
  id: string;
  /** Lo que suman sus cobros uno a uno: tiene que ser `gastado`. */
  sumaCobros: number;
  /** Créditos que según los movimientos quedarían, pero que Higgsfield ya no tiene en el saldo. */
  sinExplicar: number;
};

/**
 * Manda el saldo real de Higgsfield: si es menor que lo que queda según los movimientos, lo que falta se quita de
 * las recargas más antiguas (se gastan primero) y se enseña como «sin explicar». Con saldo 0 ninguna sigue en curso.
 * Higgsfield da el saldo sin decimales: una diferencia de menos de 1 crédito es redondeo.
 */
export function ajustarAlSaldo<T extends { tipo: string | null; restante: number }>(recargas: T[], saldo: number | null): Array<T & { sinExplicar: number }> {
  const queda = recargas.reduce((s, r) => s + (r.tipo === null ? 0 : r.restante), 0);
  let falta = saldo === null || queda - saldo < 1 ? 0 : queda - saldo;
  const red = (n: number) => Math.round(n * 100) / 100;
  return [...recargas]
    .reverse()
    .map((r) => {
      const quita = r.tipo === null ? 0 : Math.min(r.restante, falta);
      falta -= quita;
      return { ...r, restante: red(r.restante - quita), sinExplicar: red(quita) };
    })
    .reverse();
}

/** Identificador estable de una recarga: su fecha (o «previa» para el gasto anterior a la primera). */
const idDeRecarga = (r: Recarga) => r.fecha ?? "previa";

/** Un cobro de la recarga con lo que lo gastó: una generación de la app o una de fuera (web, Claude…). */
export interface CobroDeRecarga {
  fecha: string;
  modelo: string;
  /** Lo que salió de esta recarga. */
  creditos: number;
  /** Lo que costó entero, si el resto salió de otra recarga. */
  total: number | null;
  /** De la app: su vídeo, o el producto si es un mockup o una imagen de marca. */
  videoId: number | null;
  producto: string | null;
  /** `frame:2`, `clip`, `upscale`, `limpieza`, `mockup`, `marca`… */
  kind: string | null;
  /** Fuera de la app: el principio de su prompt, para reconocerla. */
  prompt: string | null;
  deLaApp: boolean;
  enlace: string | null;
}

/** El vídeo que hizo unos cobros, para ponerle cara. */
export interface VideoDeCobro {
  videoId: number;
  titulo: string;
  producto: string;
  persona: string;
  loteId: number | null;
  lote: string | null;
  /** Resultado con miniatura (`/api/resultados/<id>/miniatura`). */
  miniatura: number | null;
  /** Créditos de toda la vida del vídeo. */
  totalVideo: number;
  excede: boolean;
}

export interface CobrosConVideos {
  cobros: CobroDeRecarga[];
  videos: VideoDeCobro[];
  /** Todavía se lee el historial de Higgsfield: faltan nombres por poner a los cobros de fuera de la app. */
  identificando: boolean;
}

async function cuentaYPuerto(cuenta: string) {
  const { listHiggsfieldCredentials } = await import("@/server/credentials");
  const { personalAccount, sharedAccount, slotOfKind } = await import("@/connectors/higgsfield/account");
  const { createHiggsfieldPort } = await import("@/connectors/higgsfield/adapter");
  const { getHiggsfield, higgsfieldFakeMode } = await import("@/connectors/higgsfield");
  const cred = (await listHiggsfieldCredentials()).find((c) => (c.email ?? `${c.userId}:${c.kind}`) === cuenta);
  if (!cred) throw new HttpError(404, "Esa cuenta no está conectada");
  const slot = slotOfKind(cred.kind);
  const account = slot ? sharedAccount(cred.userId, slot) : personalAccount(cred.userId);
  return { account, port: higgsfieldFakeMode() ? getHiggsfield() : createHiggsfieldPort({ account }) };
}

/** Los movimientos se leen enteros (medio minuto en las cuentas grandes): la lista y sus cobros comparten la lectura. */
const LECTURA_MS = 60_000;
const lecturas = new Map<string, { hasta: number; valor: ReturnType<typeof leerRecargas> }>();

function recargasDe(cuenta: string): ReturnType<typeof leerRecargas> {
  const previa = lecturas.get(cuenta);
  if (previa && previa.hasta > Date.now()) return previa.valor;
  const entrada = { hasta: Infinity, valor: leerRecargas(cuenta) };
  lecturas.set(cuenta, entrada);
  entrada.valor.then(() => { entrada.hasta = Date.now() + LECTURA_MS; }, () => { if (lecturas.get(cuenta) === entrada) lecturas.delete(cuenta); });
  return entrada.valor;
}

/** Movimientos ya leídos de cada cuenta (los antiguos no cambian). */
const movimientos = new Map<string, Array<{ model: string; credits: number; action: string; at: Date }>>();

async function leerRecargas(cuenta: string) {
  const { account, port } = await cuentaYPuerto(cuenta);
  if (!port.transactions) return { account, port, items: [], recargas: [] as Recarga[] };
  // La primera vez, desde el inicio del año (hasta 200 páginas de 100); después solo lo de los dos últimos días.
  const antes = movimientos.get(cuenta) ?? [];
  const ultimo = antes.reduce((m, t) => Math.max(m, t.at.getTime()), 0);
  const desde = new Date(Math.max(Date.UTC(2026, 0, 1), ultimo - 2 * DIA));
  const nuevos = await port.transactions(account.userId, desde, 200);
  const items = [...nuevos, ...antes.filter((t) => t.at < desde)];
  movimientos.set(cuenta, items);
  return { account, port, items, recargas: repartirPorRecargas(items) };
}

/** Recargas de una cuenta (por su correo) con lo gastado en cada una. */
export async function gastoPorRecargas(user: AuthUser, cuenta: string): Promise<{ recargas: RecargaResumen[]; saldo: number | null; diferencia: number | null }> {
  soloDueno(user);
  const { account, port, recargas } = await recargasDe(cuenta);
  // El saldo que dice Higgsfield ahora mismo, para ver si cuadra con lo que queda de las recargas.
  const saldo = await port.balance(account.userId).then((b) => b.credits, () => null);
  const queda = recargas.reduce((s, r) => s + (r.tipo === null ? 0 : r.restante), 0);
  return {
    saldo,
    diferencia: saldo === null ? null : Math.round((saldo - queda) * 100) / 100,
    recargas: ajustarAlSaldo(recargas, saldo).map(({ claves: _c, detalle, ...r }) => ({
      ...r,
      id: r.fecha ?? "previa",
      sumaCobros: Math.round(detalle.reduce((s, c) => s + c.credits, 0) * 100) / 100,
    })),
  };
}

export interface GastoPeriodo extends CobrosConVideos {
  /** Suma de los cobros. */
  cobrado: number;
  devuelto: number;
  /** Cobrado menos devuelto. */
  gastado: number;
  porModelo: Array<{ modelo: string; creditos: number }>;
}

/** Lo gastado con una cuenta en un periodo, con cada cobro y su vídeo. Solo el dueño. */
export async function gastoDeCuenta(user: AuthUser, cuenta: string, rango: Rango): Promise<GastoPeriodo> {
  soloDueno(user);
  const { account, port, items } = await recargasDe(cuenta);
  const { gastado: cobrado, devuelto, porModelo } = sumarMovimientos(items, rango);
  const cobros = items
    .filter((t) => t.action === "spend" && t.credits < 0 && t.at >= rango.desde && t.at < rango.hasta)
    .sort((a, b) => b.at.getTime() - a.at.getTime())
    .map((t) => ({ key: claveCobro(t), model: t.model, credits: -t.credits, total: -t.credits, at: t.at.toISOString() }));
  return { cobrado, devuelto, gastado: Math.round((cobrado - devuelto) * 100) / 100, porModelo, ...(await identificarCobros(cuenta, account.userId, port, cobros)) };
}

/** Todos los cobros de una recarga, con su vídeo. Solo el dueño. */
export async function cobrosDeRecarga(user: AuthUser, cuenta: string, id: string): Promise<CobrosConVideos> {
  soloDueno(user);
  const { account, port, recargas } = await recargasDe(cuenta);
  const recarga = recargas.find((r) => idDeRecarga(r) === id);
  if (!recarga) throw new HttpError(404, "Esa recarga ya no está en el historial");
  return identificarCobros(cuenta, account.userId, port, recarga.detalle);
}

interface Historico { jobId: string; model: string; at: number; prompt: string | null }

/**
 * El historial ya leído de cada cuenta. Leer un mes entero puede pasar del minuto: se lee de fondo (imágenes y vídeos a la
 * vez), se guarda y las lecturas siguientes solo piden lo nuevo.
 */
const historiales = new Map<string, { trabajos: Map<string, Historico>; cubierto: number; hasta: number; lectura: Promise<void> | null; pedido: number }>();
const ESPERA_HISTORIAL_MS = 2500;

export async function historialDe(cuenta: string, userId: number, port: Pick<HiggsfieldPort, "history">, desde: number, esperaMs = ESPERA_HISTORIAL_MS): Promise<{ historial: Historico[]; leyendo: boolean }> {
  const h = historiales.get(cuenta) ?? { trabajos: new Map<string, Historico>(), cubierto: Infinity, hasta: 0, lectura: null, pedido: Infinity };
  historiales.set(cuenta, h);
  if (!h.lectura && (Date.now() - h.hasta > LECTURA_MS || desde < h.pedido)) {
    // Con el tramo ya cubierto basta llegar a un día antes de la última lectura.
    const tope = desde >= h.cubierto ? Math.max(desde, h.hasta - DIA) : desde;
    const inicio = Date.now();
    h.pedido = Math.min(h.pedido, desde);
    h.lectura = Promise.all((["image", "video"] as const).map((type) => leerTipo(type, tope))).then((bien) => {
      if (bien.every(Boolean)) h.cubierto = Math.min(h.cubierto, desde);
      h.hasta = inicio;
    }).finally(() => { h.lectura = null; });
  }
  if (h.lectura) await Promise.race([h.lectura, new Promise((r) => setTimeout(r, esperaMs))]);
  return { historial: [...h.trabajos.values()].filter((t) => t.at >= desde), leyendo: h.lectura !== null };

  async function leerTipo(type: "image" | "video", tope: number): Promise<boolean> {
    let cursor: string | number | null = null;
    for (let page = 0; page < 80; page += 1) {
      let res;
      try {
        res = await port.history(userId, type, 100, cursor, { onlyCompleted: false });
      } catch {
        return false;
      }
      let viejo = false;
      for (const it of res.items) {
        if (!it.createdAt) continue;
        if (it.createdAt.getTime() < tope) viejo = true;
        else h.trabajos.set(it.jobId, { jobId: it.jobId, model: it.model, at: it.createdAt.getTime(), prompt: it.prompt });
      }
      if (viejo || res.end || res.nextCursor === null || res.items.length === 0) return true;
      cursor = res.nextCursor;
    }
    return true;
  }
}

/**
 * De qué es cada cobro: los de la app con su vídeo (o producto) y los de fuera (web de Higgsfield, Claude…)
 * reconocidos en el historial de generaciones de la cuenta por modelo y momento, con su enlace.
 */
async function identificarCobros(cuenta: string, userId: number, port: Pick<HiggsfieldPort, "history">, cobros: Recarga["detalle"]): Promise<CobrosConVideos> {
  if (cobros.length === 0) return { cobros: [], videos: [], identificando: false };

  // Generaciones de la app que se quedaron con estos cobros.
  const deLaApp = new Map<string, { videoId: number | null; kind: string; enlace: string | null }>();
  const usados = new Set<string>();
  const filas = await getDb().execute(sql`
    select g.kind, g.credit_tx, g.job_ids, g.video_id from generations g
    where g.credit_tx ?| array[${sql.join(cobros.map((c) => sql`${c.key}`), sql`, `)}]::text[]`);
  for (const f of filas.rows) {
    const jobs = (Array.isArray(f.job_ids) ? f.job_ids : []).map(String);
    // Sus trabajos ya tienen cobro: no se le dan a otro cobro cercano.
    for (const j of jobs) usados.add(j);
    const gen = { videoId: num(f.video_id), kind: String(f.kind), enlace: jobs[0] && /^[0-9a-f-]{36}$/i.test(jobs[0]) ? enlaceGeneracion(jobs[0]) : null };
    for (const k of (Array.isArray(f.credit_tx) ? f.credit_tx : []) as string[]) deLaApp.set(k, gen);
  }

  // Historial de generaciones de la cuenta, para los cobros de fuera de la app. Mientras se lee, se enseña lo que ya hay.
  const desde = Math.min(...cobros.map((c) => Date.parse(c.at))) - 10 * 60_000;
  const { historial, leyendo } = cobros.some((c) => !deLaApp.has(c.key))
    ? await historialDe(cuenta, userId, port, desde)
    : { historial: [], leyendo: false };
  const parejas = cobros.map((c) => {
    if (deLaApp.has(c.key)) return null;
    const at = Date.parse(c.at);
    const pareja = historial
      .filter((h) => !usados.has(h.jobId) && Math.abs(h.at - at) <= 300_000 && esDelModelo(h.model, c.model))
      .sort((a, b) => Math.abs(a.at - at) - Math.abs(b.at - at))[0];
    if (pareja) usados.add(pareja.jobId);
    return pareja ?? null;
  });
  // Trabajos del historial que son de la app aunque el cobro no se apuntara en su generación.
  const jobs = parejas.filter((p): p is NonNullable<typeof p> => p !== null).map((p) => p.jobId);
  const porTrabajo = new Map<string, { videoId: number | null; productoId: number | null; kind: string }>();
  if (jobs.length > 0) {
    const lista = sql.join(jobs.map((j) => sql`${j}`), sql`, `);
    const rows = await getDb().execute(sql`
      select j.job_id, g.kind, g.video_id, null::bigint as product_id from generations g
      cross join lateral jsonb_array_elements_text(g.job_ids) as j(job_id)
      where g.job_ids ?| array[${lista}]::text[]
      union all select mockup_job_id, 'mockup', null, product_id from product_intakes where mockup_job_id in (${lista})
      union all select job_id, 'marca', null, product_id from product_brand_assets where job_id in (${lista})`);
    for (const r of rows.rows) porTrabajo.set(String(r.job_id), { videoId: num(r.video_id), productoId: num(r.product_id), kind: String(r.kind) });
  }
  const productos = await productNamesByIds([...new Set([...porTrabajo.values()].flatMap((t) => (t.productoId === null ? [] : [t.productoId])))]);
  // La limpieza de textos de la referencia la mandaba la app (apagada el 18/12/2026), sin generación propia.
  const esLimpieza = (prompt: string | null | undefined) => Boolean(prompt?.startsWith("Erase every piece of overlaid edit text"));
  const fechas = cobros.map((c) => Date.parse(c.at));
  const limpiezas = await Promise.race([
    videosDeLimpiezas(parejas.flatMap((p) => (p && esLimpieza(p.prompt) ? [p.jobId] : [])), new Date(Math.min(...fechas)), new Date(Math.max(...fechas)), getObjectStore()),
    // Un almacén que no contesta no puede dejar la pantalla cargando.
    new Promise<Map<string, number>>((r) => setTimeout(() => r(new Map()), 8000)),
  ]);
  const identificados = cobros.map((c, i): CobroDeRecarga => {
    const base = { fecha: c.at, modelo: c.model, creditos: c.credits, total: c.total - c.credits > 0.005 ? c.total : null, producto: null, prompt: null };
    const app = deLaApp.get(c.key);
    if (app) return { ...base, ...app, deLaApp: true };
    const pareja = parejas[i];
    const enlace = pareja ? enlaceGeneracion(pareja.jobId) : null;
    const gen = pareja ? porTrabajo.get(pareja.jobId) : undefined;
    if (gen) return { ...base, videoId: gen.videoId, producto: gen.productoId === null ? null : productos.get(gen.productoId) ?? "producto borrado", kind: gen.kind, deLaApp: true, enlace };
    if (pareja && esLimpieza(pareja.prompt)) return { ...base, videoId: limpiezas.get(pareja.jobId) ?? null, kind: "limpieza", deLaApp: true, enlace };
    return { ...base, videoId: null, kind: null, prompt: pareja?.prompt ? pareja.prompt.replace(/\s+/g, " ").slice(0, 90) : null, deLaApp: false, enlace };
  });
  return { cobros: identificados, identificando: leyendo, videos: await videosDeCobros([...new Set(identificados.flatMap((c) => (c.videoId === null ? [] : [c.videoId])))]) };
}

async function videosDeCobros(ids: number[]): Promise<VideoDeCobro[]> {
  if (ids.length === 0) return [];
  const [info, totales] = await Promise.all([
    getDb().execute(sql`
      select v.id, v.title, v.product_id, v.batch_id, b.name as lote, u.name as persona,
        (select r.id from generation_results r join generations g on g.id = r.generation_id
          where g.video_id = v.id and r.ok and r.thumb is not null order by r.id desc limit 1) as miniatura
      from videos v left join batches b on b.id = v.batch_id left join users u on u.id = v.created_by
      where v.id in (${sql.join(ids.map((id) => sql`${id}`), sql`, `)})`),
    totalesDeVideos(ids),
  ]);
  const productos = await productNamesByIds([...new Set(info.rows.map((r) => Number(r.product_id)))]);
  return info.rows.map((r) => {
    const totalVideo = totales.get(Number(r.id)) ?? 0;
    return {
      videoId: Number(r.id),
      titulo: String(r.title),
      producto: productos.get(Number(r.product_id)) ?? "—",
      persona: r.persona ? String(r.persona) : "—",
      loteId: num(r.batch_id),
      lote: r.lote ? String(r.lote) : null,
      miniatura: num(r.miniatura),
      totalVideo,
      excede: totalVideo > UMBRAL_AVISO,
    };
  });
}
