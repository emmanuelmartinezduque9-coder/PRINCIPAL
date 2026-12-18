import { and, asc, desc, eq, gte, inArray, max, sql } from "drizzle-orm";
import { schema, type Db } from "@/db/client";
import { redDe } from "@/connectors/scrapecreators/client";

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
const tareas = schema.agentTasks;
const instagram = and(inArray(tareas.kind, ["link_download", "profile_fetch", "media_fetch"]),
  sql`${tareas.url} ~* '^https://([a-z0-9-]+[.])*instagram[.]com/'`);
const cola = and(instagram, eq(tareas.status, "queued"));
export const LINK_STAGGER_MS = 45_000;
const hora = 3600_000;

export function isRateLimited(error: string | null | undefined) {
  return !!error && /\b429\b|too many requests|rate[- ]?limit|please wait a few minutes|try again later/i.test(error);
}
export function definitivo(error: string | null) {
  return !!error && /this content isn['’]t available|no suitable extractor|unsupported url|solo para adultos/i.test(error);
}
export function rateLimitDelayMs(retry: number) {
  return Math.min(300_000 * 2 ** Math.max(0, retry), hora);
}

async function bloqueos(tx: Tx, now: Date) {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext('mac:instagram'))`);
  const recientes = await tx.select({ error: tareas.error, fecha: tareas.updatedAt, intento: tareas.autoRetry })
    .from(tareas).where(and(instagram, eq(tareas.status, "failed"), gte(tareas.updatedAt, new Date(now.getTime() - hora))))
    .orderBy(desc(tareas.updatedAt));
  return recientes.filter(t => isRateLimited(t.error));
}

export async function turnoInstagram(tx: Tx, url: string, now: Date, minimo: Date | null = null) {
  if (redDe(url) !== "instagram") return minimo;
  const fallos = await bloqueos(tx, now);
  if (!fallos.length) return minimo;
  const [ultima] = await tx.select({ fecha: max(tareas.availableAt) }).from(tareas).where(cola);
  const fin = fallos[0].fecha.getTime() + rateLimitDelayMs(Math.max(fallos.length - 1, fallos[0].intento));
  return new Date(Math.max(minimo?.getTime() ?? 0, fin, (ultima.fecha?.getTime() ?? now.getTime()) + LINK_STAGGER_MS));
}

/** Se llama dentro de la transacción que acaba de registrar el fallo. */
export async function frenarInstagram(tx: Tx, url: string, error: string, now: Date, intento = 0) {
  if (redDe(url) !== "instagram" || !isRateLimited(error)) return null;
  const fallos = await bloqueos(tx, now);
  const inicio = now.getTime() + rateLimitDelayMs(Math.max(intento, fallos.length - 1));
  const pendientes = await tx.select({ id: tareas.id, fecha: tareas.availableAt }).from(tareas).where(cola).orderBy(asc(tareas.id));
  let turno = inicio;
  for (const tarea of pendientes) {
    turno = Math.max(turno + LINK_STAGGER_MS, tarea.fecha?.getTime() ?? 0);
    await tx.update(tareas).set({ availableAt: new Date(turno) }).where(and(eq(tareas.id, tarea.id), cola));
  }
  return new Date(inicio);
}
