import { and, desc, eq, sql, type SQL } from "drizzle-orm";
import type { PgUpdateSetSource } from "drizzle-orm/pg-core";
import { getDb, schema } from "@/db/client";
import { executionMacOwner } from "@/server/mac-access";
import { HttpError } from "@/server/http";

export const URL_TASK = "url_download";
const tasks = schema.agentTasks;
export class UrlDownloadPending extends Error {}
export interface ClaimedUrlDownload { taskId: number; kind: "url_json"; url: string; uploadId: string }
/** Solo URLs públicas de Shopify; el cliente vuelve a comprobar DNS y cada redirección. */
export function shopJsonUrl(value: string): boolean {
  try {
    const u = new URL(value);
    return u.protocol === "https:" && !u.username && !u.password && !u.port && /\/products(?:\/[^/]+)?\.json$/.test(u.pathname);
  } catch { return false; }
}
export async function downloadJsonFromMac(url: string, ownerId: number): Promise<Buffer | null> {
  if (!shopJsonUrl(url)) return null;
  const [task] = await getDb().select().from(tasks).where(and(eq(tasks.kind, URL_TASK), eq(tasks.url, url), eq(tasks.createdBy, ownerId))).orderBy(desc(tasks.id)).limit(1);
  if (task?.status === "done") {
    const data = task.payload as { body?: string } | null;
    return typeof data?.body === "string" ? Buffer.from(data.body) : null;
  }
  if (task && ["queued", "leased"].includes(task.status)) {
    if (Date.now() - task.createdAt.getTime() < 10 * 60_000) throw new UrlDownloadPending();
    return null;
  }
  const macOwner = await executionMacOwner(ownerId);
  if (task || macOwner === null) return null;
  const [mac] = await getDb().select({ seen: schema.agents.lastSeenAt }).from(schema.agents)
    .where(and(eq(schema.agents.createdBy, macOwner), sql`${schema.agents.revokedAt} is null`))
    .orderBy(desc(schema.agents.lastSeenAt)).limit(1);
  if (!mac?.seen || Date.now() - mac.seen.getTime() > 90_000) return null;
  await getDb().insert(tasks).values({ kind: URL_TASK, url, createdBy: ownerId });
  throw new UrlDownloadPending();
}
export async function claimUrlDownload(taskId: number, queued: SQL | undefined, lease: PgUpdateSetSource<typeof tasks>): Promise<ClaimedUrlDownload | null> {
  const uploadId = crypto.randomUUID();
  const [task] = await getDb().update(tasks).set({ ...lease, uploadId }).where(and(eq(tasks.id, taskId), eq(tasks.kind, URL_TASK), queued)).returning();
  return task ? { taskId, kind: "url_json", url: task.url, uploadId } : null;
}
export async function finishUrlDownload(agentId: number, taskId: number, result: { ok: boolean; uploadId: string; resultado?: unknown; error?: string }, now: Date): Promise<void> {
  const [task] = await getDb().select().from(tasks).where(and(eq(tasks.id, taskId), eq(tasks.agentId, agentId), eq(tasks.kind, URL_TASK)));
  if (!task || task.uploadId !== result.uploadId || !["leased", "done"].includes(task.status)) throw new HttpError(409, "Esta tarea ya no es tuya.");
  if (task.status === "done") return;
  const body = result.resultado;
  if (result.ok && (typeof body !== "string" || Buffer.byteLength(body) > 3 * 1024 * 1024)) throw new HttpError(400, "JSON no válido.");
  if (result.ok) { try { JSON.parse(body as string); } catch { throw new HttpError(400, "JSON no válido."); } }
  await getDb().update(tasks).set({ status: result.ok ? "done" : "failed", payload: result.ok ? { body } : null, error: result.ok ? null : (result.error || "No se pudo descargar").slice(0, 500), leaseExpiresAt: null, updatedAt: now }).where(and(eq(tasks.id, taskId), eq(tasks.status, "leased"), eq(tasks.uploadId, result.uploadId)));
}
