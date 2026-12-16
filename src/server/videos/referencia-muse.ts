/**
 * Muse trae los vídeos de referencia de Instagram y Facebook (orden de Emmanuel, 13/12/2026: los enlaces del Mac con
 * yt-dlp fallaban por los bloqueos 429 y las sesiones; Muse tiene conexión nativa con Meta). Muse llama a la app, la
 * app no puede llamar a Muse: con su tarea programada pide `enlacesPendientesMuse` y entrega cada MP4 con
 * `entregarReferenciaMuse`. El vídeo entra por el mismo camino que el archivo del Mac (`finishUpload` con la tarea
 * del enlace), así que conserva el enlace original y todo lo demás sigue igual. Si Muse no lo entrega en
 * `MUSE_LINK_WAIT_MS`, lo intenta el Mac como siempre.
 */
import crypto from "node:crypto";
import dns from "node:dns/promises";
import fs from "node:fs/promises";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { and, desc, eq, inArray, isNotNull } from "drizzle-orm";
import { getDb, schema } from "@/db/client";
import { closeLinkTaskByMuse, isMuseLink, linkTaskForMuse } from "@/server/agent-tasks";
import type { AuthUser } from "@/server/auth";
import { HttpError } from "@/server/http";
import type { ObjectStore } from "@/lib/object-store";
import { downloadLinkMedia, storedLinkMedia } from "@/server/link-media";
import { expectLinkReference, finishUpload, lockVideoReference, removeUploadFiles, totalChunksOf, uploadPath } from "./upload";
import { getVideoFor, MAX_REFERENCE_BYTES } from "./videos";

/** Lo que espera un enlace de Instagram o Facebook a que lo entregue Muse antes de que lo intente el Mac. */
export const MUSE_LINK_WAIT_MS = 20 * 60_000;

/**
 * Muse trae los enlaces de Instagram y Facebook. APAGADO desde el 15/12/2026 por orden de Emmanuel («sí, sin cuentas»):
 * Instagram le bloqueó también la cuenta conectada a Muse. Los enlaces los baja el Mac sin ninguna sesión, y Muse no
 * recibe ninguno pendiente aunque su tarea programada siga preguntando. Solo se enciende con `MUSE_TRAE_ENLACES=1`.
 */
export function museEnabled(): boolean {
  return process.env.MUSE_TRAE_ENLACES === "1" && (process.env.MUSE_CONECTOR_CLAVE ?? "").trim().length >= 24;
}

/** Hora a la que el Mac puede reservar un enlace nuevo: con Muse conectado, un enlace de Meta espera a Muse. */
export function museLinkWait(url: string, now: Date): Date | null {
  return museEnabled() && isMuseLink(url) ? new Date(now.getTime() + MUSE_LINK_WAIT_MS) : null;
}

export interface EnlacePendiente {
  video_id: number;
  lote_id: number | null;
  titulo: string;
  enlace: string;
  /** `esperando`: aún en cola; `fallido`: el Mac no pudo («Enlace no disponible»). */
  estado: "esperando" | "fallido";
  desde: string;
}

/** Los vídeos que esperan su referencia de Instagram o Facebook (o se quedaron en «Enlace no disponible»). */
export async function enlacesPendientesMuse(user: AuthUser): Promise<{ pendientes: EnlacePendiente[] }> {
  if (!museEnabled()) return { pendientes: [] };
  const v = schema.videos;
  const t = schema.agentTasks;
  const rows = await getDb()
    .select({ id: v.id, batchId: v.batchId, title: v.title, createdBy: v.createdBy, status: t.status, url: t.url, at: t.createdAt })
    .from(v)
    .innerJoin(t, eq(t.id, v.linkTaskId))
    .where(and(isNotNull(v.linkTaskId), inArray(v.referenceStatus, ["uploading", "failed"]), eq(t.kind, "link_download"), inArray(t.status, ["queued", "failed"])))
    .orderBy(desc(t.createdAt))
    .limit(100);
  const pendientes = rows
    .filter((row) => isMuseLink(row.url) && (user.role === "dueno" || row.createdBy === user.id))
    .map((row) => ({ video_id: row.id, lote_id: row.batchId, titulo: row.title, enlace: row.url!, estado: row.status === "queued" ? "esperando" as const : "fallido" as const, desde: row.at.toISOString() }));
  return { pendientes };
}

type FetchFn = (url: string, init: RequestInit) => Promise<Response>;
export interface MuseDeps {
  fetch?: FetchFn;
  /** Solo en pruebas: si una dirección es de la red interna. */
  isPrivate?: (host: string) => Promise<boolean>;
}

const NOT_MP4 = "Lo entregado no es un vídeo MP4.";
const TOO_BIG = "El vídeo pesa demasiado (máximo 100 MB).";

/** Un MP4/MOV empieza con la caja `ftyp` en el byte 4. */
function looksLikeMp4(bytes: Buffer): boolean {
  return bytes.length > 12 && bytes.subarray(4, 8).toString("latin1") === "ftyp";
}

function privateIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split(".").map(Number);
    return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || a >= 224;
  }
  const low = ip.toLowerCase();
  if (low.startsWith("::ffff:")) return privateIp(low.slice(7));
  return low === "::" || low === "::1" || low.startsWith("fc") || low.startsWith("fd") || low.startsWith("fe80");
}

async function hostIsPrivate(host: string): Promise<boolean> {
  if (net.isIP(host)) return privateIp(host);
  const found = await dns.lookup(host, { all: true }).catch(() => []);
  return found.length === 0 || found.some((r) => privateIp(r.address));
}

/** Descarga el MP4 de `raw`: solo https, nunca la red interna, como mucho 3 saltos y 100 MB. */
async function downloadMp4(raw: string, deps: MuseDeps): Promise<Buffer> {
  const fetchFn = deps.fetch ?? ((url, init) => fetch(url, init));
  const isPrivate = deps.isPrivate ?? hostIsPrivate;
  let current = raw;
  for (let hop = 0; hop < 4; hop++) {
    let url: URL;
    try { url = new URL(current); } catch { throw new HttpError(400, "El enlace del MP4 no es válido."); }
    if (url.protocol !== "https:" || url.username || url.password) throw new HttpError(400, "El enlace del MP4 tiene que ser https.");
    if (await isPrivate(url.hostname)) throw new HttpError(400, "Ese enlace no se puede abrir.");
    const response = await fetchFn(url.href, { redirect: "manual", signal: AbortSignal.timeout(120_000) });
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      if (!location) break;
      current = new URL(location, url.href).href;
      continue;
    }
    if (!response.ok || !response.body) throw new HttpError(400, `No se pudo descargar el MP4 (HTTP ${response.status}).`);
    if (Number(response.headers.get("content-length") ?? 0) > MAX_REFERENCE_BYTES) throw new HttpError(400, TOO_BIG);
    const reader = response.body.getReader();
    const parts: Uint8Array[] = [];
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_REFERENCE_BYTES) {
        await reader.cancel().catch(() => {});
        throw new HttpError(400, TOO_BIG);
      }
      parts.push(value);
    }
    return Buffer.concat(parts);
  }
  throw new HttpError(400, "El enlace del MP4 redirige demasiadas veces.");
}

/**
 * Muse entrega el vídeo de un enlace de Instagram o Facebook que la app espera (en cola o ya fallido): por
 * `mp4_url` (https) o `mp4_base64`. Se cierra la tarea del enlace (el Mac ya no la coge) y el archivo entra en la
 * preparación de siempre, con el enlace original como origen.
 */
export async function entregarReferenciaMuse(
  user: AuthUser,
  videoId: number,
  input: { mp4_url?: string; mp4_base64?: string },
  deps: MuseDeps = {},
): Promise<{ video_id: number; estado: string }> {
  const video = await getVideoFor(user, videoId);
  const taskId = video.linkTaskId;
  if (taskId === null) throw new HttpError(409, "Este vídeo no espera ningún enlace.");
  const task = await linkTaskForMuse(getDb(), taskId);
  if (!task || task.kind !== "link_download") throw new HttpError(409, "Este vídeo no espera ningún enlace.");
  if (!isMuseLink(task.url)) throw new HttpError(409, "Muse solo entrega enlaces de Instagram o Facebook.");
  if (task.status === "leased") throw new HttpError(409, "El Mac lo está trayendo ahora mismo; vuelve a mirarlo en unos minutos.");
  if (task.status !== "queued" && task.status !== "failed") throw new HttpError(409, "Este enlace ya se entregó.");

  let bytes: Buffer;
  if (input.mp4_base64) {
    bytes = Buffer.from(input.mp4_base64.replace(/^data:[^,]*,/, ""), "base64");
    if (bytes.length > MAX_REFERENCE_BYTES) throw new HttpError(400, TOO_BIG);
  } else if (input.mp4_url) {
    bytes = await downloadMp4(input.mp4_url, deps);
  } else {
    throw new HttpError(400, "Falta el vídeo: mp4_url o mp4_base64.");
  }
  if (!looksLikeMp4(bytes)) throw new HttpError(400, NOT_MP4);

  await entregarArchivoDeEnlace(video.id, taskId, bytes);
  return { video_id: video.id, estado: "Recibido: la app lo está preparando y el vídeo sigue solo." };
}

/**
 * El MP4 de un enlace que el vídeo espera entra en la preparación de siempre: se cierra la tarea `taskId` (el Mac ya
 * no la coge) y se conserva el enlace original. Lo usan Muse y el vídeo que la app ya tenía guardado.
 */
async function entregarArchivoDeEnlace(videoId: number, taskId: number, bytes: Buffer): Promise<void> {
  const uploadId = crypto.randomBytes(24).toString("base64url");
  const file = uploadPath(uploadId);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, bytes);
  let discarded: string[] = [];
  try {
    discarded = await getDb().transaction(async (tx) => {
      const locked = await lockVideoReference(tx, videoId);
      if (!locked || locked.linkTaskId !== taskId) throw new HttpError(409, "El vídeo ya no espera ese enlace.");
      if (!(await closeLinkTaskByMuse(tx, taskId))) throw new HttpError(409, "El Mac lo está trayendo ahora mismo; vuelve a mirarlo en unos minutos.");
      const old = await expectLinkReference(tx, videoId, taskId);
      await tx.insert(schema.uploadSessions).values({
        id: uploadId, videoId, userId: locked.createdBy, agentTaskId: taskId, filename: "enlace", totalBytes: bytes.length,
        received: totalChunksOf(bytes.length), mime: "video/mp4",
      });
      return old;
    });
  } catch (error) {
    await fs.rm(file, { force: true });
    throw error;
  }
  await removeUploadFiles(discarded);
  await finishUpload(uploadId, { agentTaskId: taskId }, videoId, bytes.length);
}

/**
 * Los vídeos que esperan un enlace que la app YA tiene guardado (lo bajó para la miniatura) lo usan en vez de volver a
 * pedírselo a Instagram. Lotes 157 y 158 (16/12/2026): Instagram rechazaba al Mac con 429 y los dos se quedaron casi
 * una hora «subiendo» con el MP4 ya en el almacén. Lo llama el seguimiento cada minuto. Devuelve cuántos puso.
 */
export async function entregarEnlacesGuardados(deps: { store?: ObjectStore | null } = {}): Promise<number> {
  const v = schema.videos;
  const t = schema.agentTasks;
  const rows = await getDb()
    .select({ id: v.id, taskId: t.id, url: t.url })
    .from(v)
    .innerJoin(t, eq(t.id, v.linkTaskId))
    .where(and(inArray(v.referenceStatus, ["uploading", "failed"]), eq(t.kind, "link_download"), inArray(t.status, ["queued", "failed"])))
    .orderBy(desc(t.createdAt))
    .limit(50);
  let entregados = 0;
  for (const row of rows) {
    const guardado = row.url ? await storedLinkMedia(row.url) : null;
    if (!guardado?.objectKey || guardado.mime !== "video/mp4" || (guardado.size ?? 0) > MAX_REFERENCE_BYTES) continue;
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "enlace-guardado-"));
    try {
      const file = path.join(dir, "video.mp4");
      if (!(await downloadLinkMedia(guardado, file, deps))) continue;
      const bytes = await fs.readFile(file);
      if (!looksLikeMp4(bytes) || bytes.length > MAX_REFERENCE_BYTES) continue;
      await entregarArchivoDeEnlace(row.id, row.taskId, bytes);
      entregados += 1;
    } catch (error) {
      // El Mac lo cogió entretanto, o el almacén falló: se reintenta en la siguiente pasada.
      console.error(`[videos] No se pudo usar el enlace guardado del vídeo ${row.id}:`, error);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  }
  return entregados;
}
