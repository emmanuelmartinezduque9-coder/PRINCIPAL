import { HttpError } from "@/server/http";
import { NO_SONG } from "@/lib/sin-cancion";
import { palabraComentario, soloVozNativa } from "./adaptar-control";
import { porTomas } from "@/lib/video-por-tomas";
import { MAX_EDIT_TEXT } from "@/db/schema";
import { approveCaptions, rotulosEdicion } from "./rotulos-edicion";
import { correctSpelling, mustWaitForClaude, saveSpelling } from "./ortografia-rotulos";
import { requireDialogueVerification, requiredDialogue } from "@/server/videos/dialogue-contract";
import { answersText } from "@/server/videos/brief";
import { bodyRangeFromPlan, phaseOrders, sameCardPlan } from "@/server/videos/card-plan";
import { currentCardPlan } from "@/server/videos/card-plan-current";
import { checkMountedCardPlan, readMountedEvidence, readClipProvenance, type CardCheck } from "@/server/videos/card-plan-check";
import { PLAN_CHANGED_REASON, recoverCardCompliance } from "@/server/videos/card-plan-recovery";
import { bodyTrimFromNote } from "@/server/videos/body-note-trims";
import { productNotesOf } from "@/server/videos/videos";
import { batchPaused, ownerRedoPending } from "@/server/videos/batch-pause";
import { createReadStream, createWriteStream } from "node:fs";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { and, desc, eq, inArray, lt, sql } from "drizzle-orm";
import { getDb, schema } from "@/db/client";
import { getActiveUser } from "@/server/auth";
import { getVideoProduct } from "@/server/products";
import type { ElevenLabsPort } from "@/connectors/elevenlabs";
import type { HiggsfieldPort } from "@/connectors/higgsfield";
import { getObjectStore, type ObjectStore } from "@/lib/object-store";
import { LlmCapReachedError } from "@/llm/gateway";
import { macOnline } from "@/server/agent-tasks";
import { esperaNube, downloadLinkMedia, ensureLinkMedia, fetchInCloud, macTaskStatus, requestFromMac, saveBreakdown, type FetchDeps } from "@/server/link-media";
import { comprobarAudioFinal, detectCuts, extractAudio, MediaError, probeVideo, spliceClips } from "@/server/media/ffmpeg";
import { killPrograms, lastLine, runProgram } from "@/server/media/programs";
import { latestSongWithDrop, readSongFile } from "@/server/songs";
import { isLampProduct, lampSwitchOn } from "@/server/videos/encendido";
import { storedOriginalKey } from "@/server/videos/archive";
import { openClipStream } from "@/server/videos/clip";
import { checkFinalDialogue, dubbedAudio, referencePhrasesFor, requireRedub, restoreOriginal } from "@/server/videos/doblaje";
import { describeOwnAudio, ownAudioPlan, ownAudioWindows, seedanceJobIds, type OwnAudioResult } from "@/server/videos/audio-propio";
import { keepOriginalVoice, keepsReferenceVoice } from "@/server/videos/voz-original";
import { selectedSongOverlay, describeOverSong, placeOnEdit, type AppliedPlan, type OverSongResult } from "@/server/videos/voz-sobre-cancion";
import { referenceEdit, targetPlace, withLocalPlaces, type ReferenceEdit } from "@/server/videos/edicion-referencia";
import { applyEditChange, changeSummary, ctaInLastTwo, recordChangeCheck, saveEditChange, withoutRepeatedCues, type EditChangeResult } from "@/server/videos/cambio-montaje";
import { checkOwnerCues, latestEditMap, mapFromCuts, type AppliedRender, type OwnerCue } from "@/server/videos/mapa-montaje";
import { localizeText, marketOf, shopOfLocalization, type LocalizationItem } from "@/server/videos/localization";
import { batchOfVideo, cleanSelfCheck, requireSuccessfulEditCheck, requireAdaptedEditTexts, currentSpec, failEdit, MAX_EDIT_BYTES, queueEdit, readReferenceAudio, saveEdit, settleBatch, type EditSpec } from "@/server/videos/edits";

/**
 * El montaje en la nube: el proceso en segundo plano de Railway monta los vídeos de la cola
 * `edit_runs` con el montador de siempre (`montador/montar_auto.py`, Python con librosa; los
 * rótulos con `texto06b.py`, igual que el Swift del Mac) y rea-video para la referencia de edición.
 *
 * - **Varias personas a la vez**: cada proceso monta hasta `MONTAJE_CONCURRENCIA` vídeos a la vez
 *   (8 por defecto); el resto espera en la cola, por orden de llegada. Reservar es `for update
 *   skip locked`: dos procesos nunca montan el mismo.
 * - **Latido** cada 30 s. Un montaje sin latido en 3 minutos (el proceso se reinició, una
 *   publicación nueva) vuelve a la cola; a los 5 intentos falla y el vídeo lo dice.
 * - **Entradas**: los clips del almacén propio (o de Higgsfield si aún no se copiaron), la canción
 *   de la biblioteca, el audio de la referencia y la referencia de edición (`link-media.ts`: la
 *   nube con yt-dlp y, si no puede, el Mac). Mientras el Mac trae un enlace y da señales, el
 *   montaje espera (hasta 20 minutos desde que se pidió); si la referencia no llega, falla sin
 *   sustituir su edición por un patrón genérico.
 * - **Salida**: el MP4 al almacén (`montajes/<vídeo>/<montaje>.mp4`; sin almacén, a la base de
 *   datos) y una versión nueva en `edits`.
 */

/** 8 a la vez por defecto (23/11/2026: todos los montajes del lote juntos; la máquina de Railway tiene 24 vCPU y 24 GB). */
export const MONTAJE_CONCURRENCY = Math.max(1, Math.min(8, Number(process.env.MONTAJE_CONCURRENCIA) || 3)); // con 8 a la vez ffmpeg se quedaba sin recursos (lote 10, 25/11)
export const RUN_HEARTBEAT_MS = 30_000;
export const RUN_STALE_MS = 3 * 60_000;
/** Intentos de un montaje cortado sin latido (cada publicación reinicia el proceso; varias seguidas no deben agotarlos). */
export const MAX_RUN_ATTEMPTS = 5;
export const MONTADOR_TIMEOUT_MS = 25 * 60_000;
export const REA_VIDEO_TIMEOUT_MS = 10 * 60_000;
/** Separar la voz o mezclar el doblaje (`doblar.py`). */
export const DOBLAR_TIMEOUT_MS = 15 * 60_000;
/** Lo más que un montaje espera a que el Mac traiga un enlace, desde que se pidió el montaje. */
export const LINK_WAIT_MAX_MS = 20 * 60_000;
/** Cada cuánto se vuelve a mirar si el enlace ya llegó. */
export const LINK_RECHECK_MS = 60_000;
/** Dónde está la fuente de los rótulos en el almacén (se sube una vez: `scripts/subir-fuente.ts`). */
export const FONT_KEY = "recursos/fuentes/TikTok-Display-Medium.ttf";
/**
 * Los emojis de los rótulos, como en el iPhone: la fuente Apple Color Emoji del Mac en el almacén (se
 * sube una vez: `scripts/subir-fuente.ts --emojis`). Sin ella, Noto Color Emoji (los de Android) y un aviso.
 */
export const EMOJI_FONT_KEY = "recursos/fuentes/AppleColorEmoji.ttc";
export const NO_APPLE_EMOJI = "Los emojis salen como en Android: falta la fuente de emojis del iPhone en el almacén";

export const INTERRUPTED = "El montaje se interrumpió varias veces. Vuelve a montarlo.";
export const INTERNAL = "No se pudo montar: error interno del montaje.";
export const montajeFailure = (detail: string) => `No se pudo montar: ${detail || "el montador no dio detalles"}`;

const runs = schema.editRuns;
type Run = typeof runs.$inferSelect;
const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error)).slice(0, 500);

export interface MontajeDeps {
  soloArchivo?: boolean;
  store?: ObjectStore | null;
  fetch?: typeof fetch;
  now?: () => Date;
  /** Python con las dependencias del montador (`MONTADOR_PYTHON`, por defecto `python3`). */
  python?: string;
  /** Python con rea-video (`REA_VIDEO_PYTHON`; sin él, el del montador). `null`: no desglosar. */
  reaPython?: string | null;
  /** Fuente de los rótulos ya en el disco (si no, `MONTADOR_FUENTE` o la del almacén). */
  font?: string;
  /** Fuente de los emojis del iPhone ya en el disco (si no, la del almacén). */
  emojiFont?: string;
  /** Carpeta del montador (por defecto `montador/` del proyecto). */
  montadorDir?: string;
  /** yt-dlp simulado (pruebas). */
  isPrivate?: FetchDeps["isPrivate"];
  runYtDlp?: FetchDeps["runYtDlp"];
  /** Claude (pruebas: uno simulado) para leer la edición de la referencia. */
  gateway?: import("@/llm/gateway").LlmGateway;
  /** Dependencia de Higgsfield conservada para los consumidores existentes del montaje. */
  higgsfield?: HiggsfieldPort;
  /** ElevenLabs para el doblaje y las reparaciones de diálogo. */
  elevenlabs?: ElevenLabsPort;
  dubPollSeconds?: number;
}

const nowOf = (deps: MontajeDeps) => deps.now?.() ?? new Date();

// ───────────────────────── Cola ─────────────────────────

/** Reserva el montaje más antiguo cuya hora ha llegado; `null` si no hay. */
export async function claimRun(now: Date): Promise<Run | null> {
  const result = await getDb().execute<{ id: string }>(sql`
    update edit_runs set status = 'running', attempts = attempts + 1, started_at = ${now.toISOString()}::timestamptz,
      heartbeat_at = ${now.toISOString()}::timestamptz
    where id = (
      select id from edit_runs where status = 'queued'
      and not exists (select 1 from videos v join batches b on b.id = v.batch_id
        where v.id = edit_runs.video_id and b.status = 'pausado' and coalesce(v.owner_redo->>'kind', '') <> 'clip') and available_at <= ${now.toISOString()}::timestamptz
      order by id limit 1 for update skip locked)
    returning id`);
  const id = result.rows[0]?.id;
  if (!id) return null;
  const [run] = await getDb().select().from(runs).where(eq(runs.id, Number(id)));
  return run ?? null;
}

/** Montajes sin latido: vuelven a la cola o, agotados los intentos, fallan. */
export async function requeueStaleRuns(now: Date): Promise<void> {
  const stale = await getDb()
    .select()
    .from(runs)
    .where(and(eq(runs.status, "running"), lt(runs.heartbeatAt, new Date(now.getTime() - RUN_STALE_MS))));
  for (const run of stale) {
    if (run.attempts < MAX_RUN_ATTEMPTS) {
      await getDb()
        .update(runs)
        .set({ status: "queued", availableAt: now })
        .where(and(eq(runs.id, run.id), eq(runs.status, "running"), lt(runs.heartbeatAt, new Date(now.getTime() - RUN_STALE_MS))));
    } else {
      await finishFailed(run, INTERRUPTED, "sin latido", now);
    }
  }
}

async function finishFailed(run: Run, shown: string, detail: string, now: Date, notes: string[] = []): Promise<void> {
  console.warn(`[montaje] Vídeo ${run.videoId}: el montaje ${run.id} falló: ${shown} (${detail.slice(0, 1500)})`);
  await getDb().transaction(async (tx) => {
    const [row] = await tx
      .update(runs)
      .set({ status: "failed", error: detail.slice(0, 500), finishedAt: now, notes })
      .where(and(eq(runs.id, run.id), eq(runs.status, "running")))
      .returning({ id: runs.id });
    if (row) await failEdit(tx, run.videoId, run.id, shown, (run.spec as EditSpec)?.automaticReview);
  });
  await settleBatch(await batchOfVideo(run.videoId));
}

/**
 * Lo más que espera un montaje a que Claude pueda leer la edición de su referencia (la API sin saldo y
 * el Mac del dueño apagado o sin sesión). Pasado este tiempo falla sin fabricar una edición.
 */
export const CLAUDE_WAIT_MS = 3 * 60 * 60_000;
/** TEMPORAL (hasta el 25/11/2026): enlaces firmados (2 h) del último montaje de esos vídeos, en el registro. */
export async function logVerifyLinks(videoIds: number[], now: Date = new Date()): Promise<void> {
  const store = getObjectStore();
  if (!store || now >= VERIFY_UNTIL) return;
  for (const id of videoIds) {
    const [edit] = await getDb().select().from(schema.edits).where(eq(schema.edits.videoId, id)).orderBy(sql`${schema.edits.version} desc`).limit(1);
    if (!edit?.storageKey) continue;
    const link = await store.signedUrl(edit.storageKey, { expiresIn: 2 * 3600 }).catch(() => null);
    console.log(`[montaje] Vídeo ${id} (versión ${edit.version}); comprobación: ${link ?? "sin enlace"}`);
  }
}

/** TEMPORAL: vídeos del lote 6 cuyo montaje final se comprueba a mano (enlace firmado en el registro). */
const VERIFY_VIDEOS = new Set([11, 15, 16, 19, 20, 21, 22, 24]);
const VERIFY_UNTIL = new Date("2026-11-25T12:00:00Z");
/** Cada cuánto vuelve a probar un montaje que espera a Claude (y al momento cuando el Mac está listo). */
export const CLAUDE_RETRY_MS = 5 * 60_000;

/**
 * El Mac del dueño acaba de tener Claude Code listo: los montajes que esperaban a Claude (en cola con la
 * hora más adelante) se adelantan a ahora. Devuelve cuántos.
 */
export async function wakeRunsWaitingForClaude(now: Date = new Date()): Promise<number> {
  const woken = await getDb()
    .update(runs)
    .set({ availableAt: now })
    .where(and(eq(runs.status, "queued"), sql`${runs.availableAt} > ${now.toISOString()}::timestamptz`, sql`${runs.error} = ${WAITING_CLAUDE}`))
    .returning({ id: runs.id });
  return woken.length;
}

/** Marca (en `edit_runs.error` mientras espera en cola) de un montaje que espera a Claude. */
export const WAITING_CLAUDE = "Esperando al Mac del dueño.";

/** Devuelve el montaje a la cola para dentro de `delayMs` sin gastar un intento (espera a un enlace). */
async function defer(run: Run, delayMs: number, now: Date): Promise<void> {
  await getDb()
    .update(runs)
    .set({ status: "queued", attempts: sql`greatest(${runs.attempts} - 1, 0)`, availableAt: new Date(now.getTime() + delayMs) })
    .where(and(eq(runs.id, run.id), eq(runs.status, "running")));
}

// ───────────────────────── Programas ─────────────────────────

/** Mata los programas en marcha (al parar el proceso). */
export function killMontajePrograms(): void {
  killPrograms();
}

const fontCache = path.join(os.tmpdir(), "principal-recursos");

/** Un recurso del almacén en el disco (se baja una vez por proceso y se reutiliza). `null` si no está. */
async function cachedResource(store: ObjectStore, key: string): Promise<string | null> {
  const target = path.join(fontCache, path.basename(key));
  if (await fs.stat(target).then((s) => s.size > 0, () => false)) return target;
  if ((await store.head(key)) === null) return null;
  await fs.mkdir(fontCache, { recursive: true });
  const temp = `${target}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;
  await store.download(key, temp);
  await fs.rename(temp, target);
  return target;
}

/** La fuente de los rótulos en el disco: la indicada, `MONTADOR_FUENTE` o la del almacén (se baja una vez). */
export async function fontFile(store: ObjectStore | null, deps: MontajeDeps): Promise<string | null> {
  for (const candidate of [deps.font, process.env.MONTADOR_FUENTE]) {
    if (candidate && (await fs.stat(candidate).then((s) => s.isFile(), () => false))) return candidate;
  }
  return store ? cachedResource(store, FONT_KEY) : null;
}

/** La fuente de los emojis del iPhone: la indicada, la del almacén o, en el Mac, la del sistema. `null`: no hay. */
export async function appleEmojiFile(store: ObjectStore | null, deps: MontajeDeps): Promise<string | null> {
  for (const candidate of [deps.emojiFont, "/System/Library/Fonts/Apple Color Emoji.ttc"]) {
    if (candidate && (await fs.stat(candidate).then((s) => s.isFile(), () => false))) return candidate;
  }
  return store ? cachedResource(store, EMOJI_FONT_KEY).catch(() => null) : null;
}

// ───────────────────────── Entradas ─────────────────────────

/**
 * Lleva el tramo de una escena a su corte real: el corte detectado más cercano a su inicio previsto (a menos de 0,8 s)
 * desplaza el tramo entero, sin alargarlo y sin pasar del final del clip.
 */
export function shiftToCut(trim: { fromS: number; toS: number }, plannedStartS: number, cutsS: number[], clipS: number): { fromS: number; toS: number } {
  if (plannedStartS <= 0) return trim;
  const near = cutsS.filter((c) => Math.abs(c - plannedStartS) <= 0.8).sort((a, b) => Math.abs(a - plannedStartS) - Math.abs(b - plannedStartS))[0];
  if (near === undefined) return trim;
  const length = trim.toS - trim.fromS;
  const fromS = Math.max(0, Math.min(trim.fromS + (near - plannedStartS), clipS - length));
  return { fromS: Math.round(fromS * 100) / 100, toS: Math.round((fromS + length) * 100) / 100 };
}

/**
 * Un clip a `target`. En «Desde cero» (`parts`), el de cada toma y su empalme por orden, cortando lo que Seedance
 * generó de más (cada toma dura lo que su plano en la referencia).
 */
export async function fetchClip(clip: EditSpec["clips"][number], target: string, store: ObjectStore | null, deps: MontajeDeps, videoId: number, desdeCero = false): Promise<void> {
  if (!clip.parts) {
    await fetchOne(clip, target, store, deps);
    await restoreUpscaledAudio(videoId, clip, target, store, deps);
    return;
  }
  const rutas = new Map<typeof clip.parts[number], string>();
  const fuentes = new Map<string, { file: string; cortes: number[]; ms: number }>();
  for (const [i, part] of clip.parts.entries()) {
    const clave = part.jobId || part.url;
    let fuente = fuentes.get(clave);
    if (!fuente) {
      const file = `${target.replace(/\.mp4$/, "")}-toma-${i}.mp4`;
      await fetchOne(part, file, store, deps);
      await restoreUpscaledAudio(videoId, { ...clip, ...part, parts: undefined }, file, store, deps);
      fuente = { file, cortes: part.historia ? await detectCuts(file) : [], ms: part.historia ? (await probeVideo(file, true)).durationMs : 0 };
      if (part.historia) fuentes.set(clave, fuente);
    }
    const { file, cortes, ms } = fuente;
    if (deps.soloArchivo && part.description && part.jobId && part.startMs == null) {
      const { readShotWindow } = await import("./shot-window-store");
      const previa = await readShotWindow(videoId, part.jobId, part.shotIndex ?? i, part.description, part.speech?.text, part.context, part.durationMs);
      if (previa) Object.assign(part, previa);
    }
    if (!deps.soloArchivo && part.description !== undefined) {
      const { storedShotWindow } = await import("./shot-window-store");
      const [owner] = await getDb().select().from(schema.videos).where(eq(schema.videos.id, videoId));
      if (porTomas(owner?.kind)) {
        const pace = part.historia ? "fast" : owner.kind !== "desde_cero" || part.context ? "legacy" : part.slow ? "normal" : "fast";
        const window = await storedShotWindow({ historia: part.historia, golpe: part.golpe, pace, file, durationMs: part.durationMs, description: part.description, speech: part.speech?.text, context: part.context, stepKey: `video:${videoId}:window:${part.jobId}:${part.shotIndex}`, userId: owner.createdBy, productId: owner.productId, gateway: deps.gateway, jobId: part.jobId, videoId, shotIndex: part.shotIndex ?? i });
        const { validateShotWindow, ajustarAVentana, inicioDeHistoria } = await import("./shot-window");
        if (part.historia && part.ventana) {
          const inicio = inicioDeHistoria(window.startMs, part.ventana.startMs, cortes, ms);
          const ajuste = ajustarAVentana(inicio, cortes, ms, part.durationMs, !!part.speech);
          Object.assign(part, ajuste);
          const fin = ajuste.startMs + ajuste.durationMs * ajuste.speed;
          if (part.golpe) part.golpeMs = window.golpeMs != null && window.golpeMs >= ajuste.startMs && window.golpeMs <= fin
            ? window.golpeMs : (ajuste.startMs + fin) / 2;
        } else Object.assign(part, validateShotWindow(window, part.durationMs, (await probeVideo(file)).durationMs, !!part.speech, pace));
      }
    }
    rutas.set(part, file);
  }
  if (!deps.soloArchivo && (fuentes.size || desdeCero)) {
    const { sinRepetir, velocidadCamara } = await import("./shot-window");
    const partes = clip.parts;
    const quitar = new Set<typeof partes[number]>();
    for (const { file, cortes, ms } of fuentes.values()) {
      const grupo = partes.filter(p => rutas.get(p) === file);
      const extremos = [grupo.indexOf(partes[0]), grupo.indexOf(partes[partes.length - 1])];
      const elegidas = sinRepetir(grupo.map((p, i) => ({ ...p, i })), cortes, ms, extremos);
      for (const p of grupo) quitar.add(p);
      for (const { i, ...ajuste } of elegidas) {
        Object.assign(grupo[i], ajuste);
        quitar.delete(grupo[i]);
      }
    }
    clip.parts = partes.filter(p => !quitar.has(p));
    if (fuentes.size) clip.durationMs = clip.parts.reduce((s, p) => s + p.durationMs, 0);
    if (desdeCero) for (const p of clip.parts) {
      if (!p.historia && p.speed) p.speed = velocidadCamara(p.description, p.speed);
    }
  }
  const files = clip.parts.map(p => ({ path: rutas.get(p)!, durationMs: p.durationMs, startMs: p.startMs ?? 0, speed: p.speed }));
  await spliceClips(files, target, desdeCero);
  console.log(`[montaje] Empalme de ${files.length} tomas: ${files.map((f) => `${(f.durationMs / 1000).toFixed(2)} s`).join(" + ")}.`);
}

/** Un clip a `target`: del almacén propio si ya está copiado; si no, de Higgsfield. */
async function fetchOne(clip: { jobId: string | null; url: string }, target: string, store: ObjectStore | null, deps: MontajeDeps): Promise<void> {
  const key = store && clip.jobId ? await storedOriginalKey(clip.jobId) : null;
  if (store && key) {
    await store.download(key, target);
    return;
  }
  if (deps.soloArchivo) throw new HttpError(409, "Falta un clip en el archivo. Reinténtalo cuando se haya guardado.");
  const { body } = await openClipStream(clip.url, { fetch: deps.fetch });
  await pipeline(Readable.fromWeb(body as import("node:stream/web").ReadableStream), createWriteStream(target));
}

/** La imagen es de Topaz y el audio del clip generado original; jamás la pista muda del upscale. */
export function topazAudioRemuxArgs(upscale: string, original: string, output: string): string[] {
  return ["-nostdin", "-v", "error", "-y", "-i", upscale, "-i", original, "-map", "0:v:0", "-map", "1:a:0", "-c:v", "copy", "-c:a", "copy", "-shortest", output];
}

/** Descarga pública del clip: también reconstituye el audio de Topaz antes de servirlo. El acceso al vídeo ya está comprobado. */
export async function openUpscaledDownload(videoId: number, clip: {jobId: string | null; url: string}): Promise<{body: ReadableStream<Uint8Array>; length: number} | null> {
  if (!clip.jobId) return null;
  const [row] = await getDb().select({ request: schema.generations.request }).from(schema.generationResults)
    .innerJoin(schema.generations, eq(schema.generations.id, schema.generationResults.generationId))
    .where(and(eq(schema.generations.videoId, videoId), eq(schema.generationResults.jobId, clip.jobId)));
  if ((row?.request as {model?: string} | null)?.model !== "topaz_video") return null;
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "clip-download-audio-"));
  try {
    const file = path.join(dir, "clip.mp4");
    await fetchClip({ ...clip, role: "clip" }, file, getObjectStore(), {}, videoId);
    const {size} = await fs.stat(file);
    const stream = createReadStream(file);
    stream.once("close", () => { void fs.rm(dir, {recursive: true, force: true}); });
    return {body: Readable.toWeb(stream) as ReadableStream<Uint8Array>, length: size};
  } catch (error) {
    await fs.rm(dir, {recursive: true, force: true});
    throw error;
  }
}

/** Topaz entrega imagen mejorada; la pista autoritativa sigue siendo la del clip original de ESTE vídeo. */
async function restoreUpscaledAudio(videoId: number, clip: EditSpec["clips"][number], target: string, store: ObjectStore | null, deps: MontajeDeps): Promise<void> {
  if (!clip.jobId || clip.parts?.length) return;
  const [row] = await getDb().select({ request: schema.generations.request })
    .from(schema.generationResults).innerJoin(schema.generations, eq(schema.generations.id, schema.generationResults.generationId))
    .where(and(eq(schema.generations.videoId, videoId), eq(schema.generationResults.jobId, clip.jobId)));
  const request = row?.request as { model?: string; medias?: Array<{ role: string; value: string }> } | null;
  const sourceJob = request?.model === "topaz_video" ? request.medias?.find((m) => m.role === "video_references")?.value : null;
  if (!sourceJob) return;
  const [source] = await getDb().select({ jobId: schema.generationResults.jobId, url: schema.generationResults.url })
    .from(schema.generationResults).innerJoin(schema.generations, eq(schema.generations.id, schema.generationResults.generationId))
    .where(and(eq(schema.generations.videoId, videoId), eq(schema.generationResults.jobId, sourceJob)));
  if (!source) throw new Error("No se puede recuperar la pista original anterior a Topaz en este vídeo.");
  const original = `${target}.original.mp4`;
  await fetchOne({ jobId: source.jobId, url: source.url ?? "" }, original, store, deps);
  const audio = `${target}.original.m4a`;
  if (!(await extractAudio(original, audio))) return;
  const restored = `${target}.restored.mp4`;
  const ran = await runProgram("ffmpeg", topazAudioRemuxArgs(target, original, restored), { timeoutMs: 120_000 });
  if (ran.code !== 0) throw new Error("No se pudo conservar la voz original después de Topaz.");
  await fs.rename(restored, target);
}

type LinkOutcome = { linkId?: number; file: string | null; breakdown: string | null; defer: boolean };

/**
 * Lo que hace falta de un enlace (`kind`: referencia de edición o audio de la referencia). Lo
 * baja si ya está; si no, lo intenta en la nube y, si no puede, se lo pide al Mac y dice si
 * merece la pena esperar (`defer`). Lo que no llega se apunta en `notes`.
 */
async function resolveLink(
  url: string,
  kind: "edicion" | "audio",
  run: Run,
  dir: string,
  store: ObjectStore | null,
  notes: string[],
  deps: MontajeDeps,
): Promise<LinkOutcome> {
  const what = kind === "edicion" ? "la referencia de edición" : "el audio de la referencia";
  const none: LinkOutcome = { file: null, breakdown: null, defer: false };
  if (!store) {
    notes.push(`Sin almacén de archivos: no se puede recuperar ${what}`);
    return none;
  }
  let row = await ensureLinkMedia(url);
  if (!row) {
    notes.push(`El enlace de ${what} no es de un sitio admitido`);
    return none;
  }
  if (row.status === "pending" && !row.cloudTriedAt) {
    await fetchInCloud(row, { store, fetch: deps.fetch, isPrivate: deps.isPrivate, runYtDlp: deps.runYtDlp, now: deps.now });
    row = (await ensureLinkMedia(url))!;
  }
  if (row.status === "pending") {
    if (store && esperaNube(row)) return { ...none, defer: true };
    const task = await macTaskStatus(row);
    if (task === null || task === "done" || task === "failed") {
      if (!(await requestFromMac(row, nowOf(deps)))) {
        notes.push(`La nube no pudo traer ${what} y no hay Mac`);
        return none;
      }
    }
    const waited = nowOf(deps).getTime() - run.createdAt.getTime();
    if (waited < LINK_WAIT_MAX_MS && (await macOnline(nowOf(deps)))) return { ...none, defer: true };
    notes.push(`El Mac no responde y la nube no pudo traer ${what}`);
    return none;
  }
  if (row.status !== "ready") {
    notes.push(`No se pudo traer ${what}`);
    return none;
  }
  const file = path.join(dir, kind === "edicion" ? "referencia-edicion.mp4" : "referencia-audio.mp4");
  if (!await downloadLinkMedia(row, file, { store })) {
    notes.push(`No se pudo descargar ${what}`);
    return none;
  }
  if (kind === "audio") return { file, breakdown: null, defer: false };

  // El desglose de rea-video se hace una vez por enlace.
  let breakdown = row.breakdownStatus === "done" ? row.breakdown : null;
  if (row.breakdownStatus === null) {
    breakdown = await decompose(file, dir, deps);
    await saveBreakdown(row.id, breakdown, nowOf(deps));
    if (!breakdown) notes.push("rea-video no pudo analizar la referencia de edición: se lee por fotogramas con el editor");
  }
  if (!breakdown) return { linkId: row.id, file, breakdown: null, defer: false };
  const breakdownFile = path.join(dir, "breakdown.json");
  await fs.writeFile(breakdownFile, JSON.stringify(breakdown));
  return { linkId: row.id, file, breakdown: breakdownFile, defer: false };
}

/** rea-video `decompose` de un vídeo: su `breakdown.json` o `null`. */
async function decompose(file: string, dir: string, deps: MontajeDeps): Promise<unknown | null> {
  const python = deps.reaPython === undefined ? process.env.REA_VIDEO_PYTHON || deps.python || process.env.MONTADOR_PYTHON || "python3" : deps.reaPython;
  if (!python) return null;
  const out = path.join(dir, "rea");
  const ran = await runProgram(python, ["-m", "rea_video", "decompose", file, "-o", out], { cwd: dir, timeoutMs: REA_VIDEO_TIMEOUT_MS, env: safeEnv(numbaCacheOf(dir)) });
  if (ran.code !== 0) {
    console.warn(`[montaje] rea-video no pudo: ${ran.timedOut ? "tardó demasiado" : lastLine(ran.stderr)}`);
    return null;
  }
  try {
    return JSON.parse(await fs.readFile(path.join(out, "breakdown.json"), "utf8"));
  } catch {
    return null;
  }
}

/**
 * Caché de numba (la usa librosa) de UN montaje, dentro de su carpeta. Una caché compartida (`/tmp/numba`) por varios
 * montajes a la vez se corrompe y el montador muere con SIGSEGV en `librosa.onset` (vídeo 21 del lote 6, 24/11/2026).
 */
const numbaCacheOf = (dir: string) => ({ NUMBA_CACHE_DIR: path.join(dir, "numba") });

/** Entorno de los programas: sin secretos de la web (base de datos, bóveda, claves). */
function safeEnv(extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  const keep = ["PATH", "HOME", "LANG", "LC_ALL", "TMPDIR", "PYTHONPATH", "UV_CACHE_DIR", "XDG_CACHE_HOME", "NUMBA_CACHE_DIR", "MPLCONFIGDIR", "EMOJI_FONT", "REA_VIDEO_HOME", "REA_VIDEO_MODELS", "WHISPER_MODELS"];
  const env: Record<string, string> = {};
  for (const name of keep) if (process.env[name]) env[name] = process.env[name]!;
  // Lote 10 (25/11/2026): el contenedor admite 1000 hilos y cada librería abría uno por núcleo (48): con varios
  // montajes a la vez ffmpeg y numpy fallaban con «Resource temporarily unavailable».
  const threads = { OMP_NUM_THREADS: "4", OPENBLAS_NUM_THREADS: "4", MKL_NUM_THREADS: "4", NUMBA_NUM_THREADS: "4", VECLIB_MAXIMUM_THREADS: "4", NUMEXPR_MAX_THREADS: "4" };
  return { ...env, ...threads, PYTHONDONTWRITEBYTECODE: "1", ...extra } as unknown as NodeJS.ProcessEnv;
}

let pinSlot = 0;
/**
 * El montador limitado a 8 núcleos (`taskset`): ffmpeg y libx264 calculan sus hilos con los núcleos que ven, así que
 * cada montaje abre unos 12 en vez de 72. Cada montaje va a otro bloque de núcleos. Sin `taskset` (Mac), tal cual.
 */
function pinned(command: string, args: string[]): [string, string[]] {
  const cpus = os.cpus().length;
  if (process.platform !== "linux" || cpus <= 8) return [command, args];
  const blocks = Math.floor(cpus / 8);
  const start = (pinSlot++ % blocks) * 8;
  return ["taskset", ["-c", `${start}-${start + 7}`, command, ...args]];
}

const AUDIO_EXT: Record<string, string> = { "audio/mpeg": "mp3", "audio/mp4": "m4a", "audio/wav": "wav" };

// ───────────────────────── Montar ─────────────────────────

/** Una canción de la biblioteca para un vídeo que se quedaría mudo: la más reciente con el drop marcado. */
async function fallbackSong(dir: string): Promise<(NonNullable<EditSpec["song"]> & { path: string }) | null> {
  const row = await latestSongWithDrop();
  if (!row) return null;
  const file = await readSongFile(row.id);
  if (!file) return null;
  const songPath = path.join(dir, `cancion-respaldo.${AUDIO_EXT[file.mime] ?? "mp3"}`);
  await fs.writeFile(songPath, file.data);
  return { id: row.id, title: row.title, dropMs: row.dropMs, startMs: row.startMs ?? 0, durationMs: row.durationMs, path: songPath };
}

/** La tarjeta puede cambiar mientras un montaje espera o se renderiza: nunca publicar la música anterior. */
async function refreshSelectedSong(run: Run, spec: EditSpec, now: Date): Promise<boolean> {
  const [video] = await getDb().select({ songId: schema.videos.songId, audioMode: schema.videos.audioMode })
    .from(schema.videos).where(eq(schema.videos.id, run.videoId));
  if (!video || (video.songId === (spec.song?.id ?? null) && !(video.audioMode === "cancion" && video.songId === null) && (!!spec.song || (video.audioMode === NO_SONG) === !!spec.noSong))) return false;
  // currentSpec aplica los mismos límites de canción a réplica, gancho, desde cero y cambios de montaje.
  const current = await currentSpec(run.videoId);
  await getDb().update(runs).set({ spec: current }).where(eq(runs.id, run.id));
  await defer(run, 0, now);
  return true;
}

/**
 * A rendering can finish hours after its brief was edited; an old plan cannot approve it. Only a real
 * change counts: the plans are compared by content (`sameCardPlan`, never by key order), a missing plan
 * is calculated once (`currentCardPlan`), and a stale brief that leaves the card text alone keeps its plan.
 */
async function refreshCardPlan(run: Run, spec: EditSpec, now: Date, gateway?: MontajeDeps["gateway"]): Promise<"same" | "deferred" | "failed"> {
  const [video] = await getDb().select().from(schema.videos).where(eq(schema.videos.id, run.videoId));
  if (!video) return "failed";
  const current = await currentCardPlan(video, gateway);
  if (current?.referenceChanged || (spec.cardPlan && current && !sameCardPlan(spec.cardPlan, current.plan))) {
    await recoverCardCompliance(run, { kind: "repair", phase: "desglose", reason: PLAN_CHANGED_REASON }, now);
    return "failed";
  }
  // Fichas en cola anteriores a la política de audio nativo y Motion Transfer íntegro.
  if (spec.nativeAudio === undefined || (!spec.cardPlan && current)) {
    await getDb().update(runs).set({ spec: await currentSpec(run.videoId) }).where(eq(runs.id, run.id));
    await defer(run, 0, now);
    return "deferred";
  }
  return "same";
}

/**
 * Monta el vídeo de un montaje ya reservado (`running`). Termina siempre: bien (versión nueva),
 * mal (el vídeo dice por qué) o de vuelta a la cola (esperando un enlace del Mac).
 */
export async function runEdit(run: Run, deps: MontajeDeps = {}): Promise<"done" | "failed" | "deferred"> {
  if (await batchPaused(run.videoId) && !await ownerRedoPending(run.videoId, "clip")) {
    await defer(run, 60_000, nowOf(deps));
    return "deferred";
  }
  const store = deps.store === undefined ? getObjectStore() : deps.store;
  const spec = run.spec as EditSpec;
  if (spec.nativeAudio) {
    spec.dubDialogue = spec.dubForced = false;
    if (!spec.originalReplica) spec.referenceAudio = null;
  }
  try {
    const cardRefresh = await refreshCardPlan(run, spec, nowOf(deps), deps.gateway);
    if (cardRefresh !== "same") return cardRefresh;
    if (await refreshSelectedSong(run, spec, nowOf(deps))) return "deferred";
  } catch (error) {
    await finishFailed(run, montajeFailure(messageOf(error)), "canción elegida no disponible", nowOf(deps), []);
    return "failed";
  }
  const personalized = spec.product.kind === "cancion";
  if (personalized) {
    // También protege fichas antiguas y cambios de doblaje pedidos sobre este tipo de producto.
    if (!spec.song) {
      await finishFailed(run, montajeFailure("falta la canción personalizada"), "sin canción", nowOf(deps), []);
      return "failed";
    }
    spec.song = { ...spec.song, dropMs: 0, startMs: 0 };
    spec.referenceAudio = null;
    spec.dubDialogue = false;
    spec.dubForced = false;
  }
  const notes: string[] = [];
  // Correcciones aprendidas («Mejoras») que use este montaje (rótulos y doblaje): se guardan para medir su efecto.
  const learned: number[] = [];
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), `montaje-${run.id}-`));
  const beat = setInterval(() => {
    void getDb().update(runs).set({ heartbeatAt: new Date() }).where(and(eq(runs.id, run.id), eq(runs.status, "running"))).catch(() => {});
  }, RUN_HEARTBEAT_MS);
  try {
    // 1. Enlaces (antes de bajar nada: si hay que esperar al Mac, no se ha gastado nada).
    // Sin referencia de edición, la de la réplica (regla de Codex): su enlace, si no está guardada entera.
    const replicaLink = !spec.editReferenceUrl && spec.replicaReference?.source === "enlace" ? spec.replicaReference.url : null;
    const editRef = spec.editReferenceUrl || replicaLink ? await resolveLink((spec.editReferenceUrl ?? replicaLink)!, "edicion", run, dir, store, notes, deps).catch(error => {
      if (!spec.editReferenceUrl) throw error;
      notes.push("No se pudo descargar la edición de referencia");
      return null;
    }) : null;
    const audioLink = spec.referenceAudio?.source === "enlace" ? await resolveLink(spec.referenceAudio.url, "audio", run, dir, store, notes, deps) : null;
    if (editRef?.defer || audioLink?.defer) {
      await defer(run, LINK_RECHECK_MS, nowOf(deps));
      return "deferred";
    }

    if (replicaLink && !editRef?.file) {
      throw new Error("No se puede acceder a la referencia de edición; no se sustituye por un montaje genérico.");
    }

    // 2. Clips, canción, audio de la referencia y fuente.
    const clips: Array<{ role: string; path: string; trim?: { fromS: number; toS: number }; durationMs?: number }> = [];
    const sceneCuts = new Map<string, number[]>();
    for (const [i, clip] of spec.clips.entries()) {
      const target = path.join(dir, `clip-${i}.mp4`);
      try {
        await fetchClip(clip, target, store, deps, spec.videoId, spec.kind === "desde_cero");
      } catch (error) {
        const motivo = messageOf(error);
        await finishFailed(run, montajeFailure(motivo.startsWith("No hay espacio sin repetir") ? motivo : "no se pudo descargar un clip"), motivo, nowOf(deps), notes);
        return "failed";
      }
      let trim = clip.trim;
      // Una escena del clip de Seedance de varias escenas: su corte real (detección de cortes) manda sobre el tiempo
      // previsto en el prompt (Seedance corta antes o después); el tramo se desplaza con él y nunca se alarga.
      if (clip.scene && trim) {
        const detected = sceneCuts.get(target) ?? (await detectCuts(target).catch(() => [] as number[])).map((ms) => ms / 1000);
        sceneCuts.set(target, detected);
        const { durationMs } = await probeVideo(target);
        trim = shiftToCut(trim, clip.scene.startS, detected, durationMs / 1000);
      }
      if (clip.role === "body" && clip.bodyId !== undefined) {
        const [video] = await getDb().select().from(schema.videos).where(eq(schema.videos.id, spec.videoId));
        if (!video) throw new Error("El vídeo ya no existe.");
        // Todo lo que él escribe: indicaciones del producto, nota de la tarjeta y la adaptación (ahí puso
        // «del cuerpo que te adjunté solo usa los dos últimos» en KreuzKapuze, lote 14).
        const note = `Producto: ${await productNotesOf(video) ?? ""}\nTarjeta: ${video.note ?? ""}\nAdaptación: ${video.adaptation ?? ""}\nRespuestas: ${answersText(video.ownerAnswers) ?? ""}${phaseOrders(spec.cardPlan, "montaje")}`;
        // Una orden de la tarjeta no puede perderse y devolver el cuerpo entero por un fallo de lectura.
        let proposed = await bodyTrimFromNote({
          note, bodyId: clip.bodyId, userId: video.createdBy, productId: video.productId,
          existing: video.bodyClipTrims[String(clip.bodyId)], gateway: deps.gateway,
          inspect: async () => ({ durationS: (await probeVideo(target)).durationMs / 1000, cutsS: (await detectCuts(target)).map((ms) => ms / 1000) }),
        }).catch((error) => {
          if (spec.cardPlan?.orders.some((order) => order.phases.includes("montaje"))) throw error;
          console.error("[montaje] No se pudo leer la nota del cuerpo; se usa como estaba:", error);
          return video.bodyClipTrims[String(clip.bodyId)];
        });
        if (spec.cardPlan) {
          const bodyDurationS = (await probeVideo(target)).durationMs / 1000;
          const boundaries = [0, ...(await detectCuts(target)).map((ms) => ms / 1000), bodyDurationS];
          const calculated = bodyRangeFromPlan(spec.cardPlan, boundaries);
          if (calculated) proposed = { ...calculated, automatic: true };
        }
        // Bloquear y releer: una edición manual hecha durante la llamada siempre prevalece.
        trim = await getDb().transaction(async (tx) => {
          const [latest] = await tx.select().from(schema.videos).where(eq(schema.videos.id, video.id)).for("update");
          if (!latest) throw new Error("El vídeo ya no existe.");
          const current = latest.bodyClipTrims[String(clip.bodyId)];
          if (current && !current.automatic) return current;
          if (proposed?.automatic) {
            await tx.update(schema.videos).set({ bodyClipTrims: { ...latest.bodyClipTrims, [String(clip.bodyId)]: proposed } }).where(eq(schema.videos.id, video.id));
          }
          return proposed;
        });
      }
      clips.push({ role: clip.role, path: target, ...(soloVozNativa(spec.kind) && clip.speech ? { speech: true } : {}), ...(trim ? { trim } : {}), ...(clip.durationMs ? { durationMs: clip.durationMs } : {}) });
    }
    let song: (NonNullable<EditSpec["song"]> & { path: string }) | null = null;
    if (spec.song) {
      const file = await readSongFile(spec.song.id);
      if (!file) {
        await finishFailed(run, montajeFailure("la canción ya no está en la biblioteca"), "canción borrada", nowOf(deps), notes);
        return "failed";
      }
      const songPath = path.join(dir, `cancion.${AUDIO_EXT[file.mime] ?? "mp3"}`);
      await fs.writeFile(songPath, file.data);
      song = { ...spec.song, path: songPath };
    }
    let referenceAudio: { path: string } | null = null;
    if (spec.referenceAudio?.source === "web") {
      const audio = await readReferenceAudio(spec.videoId);
      if (audio) {
        referenceAudio = { path: path.join(dir, "referencia-audio.m4a") };
        await fs.writeFile(referenceAudio.path, audio.data);
      } else notes.push("No está el audio de la referencia: el vídeo queda sin él");
    } else if (audioLink?.file) {
      const out = path.join(dir, "referencia-audio.m4a");
      try {
        if (await extractAudio(audioLink.file, out)) referenceAudio = { path: out };
        else notes.push("La referencia no trae audio: el vídeo queda sin él");
      } catch (error) {
        if (!(error instanceof MediaError)) throw error;
        notes.push("No se pudo sacar el audio de la referencia: el vídeo queda sin él");
      }
    }
    // La edición de la referencia efectiva: rótulos adaptados con sus tiempos y cortes (`edicion-referencia.ts`).
    let referenceFile = editRef?.file ?? null;
    if (!referenceFile && !spec.editReferenceUrl && spec.replicaReference?.source === "almacen" && store) {
      const target = path.join(dir, "referencia-replica.mp4");
      try {
        await store.download(spec.replicaReference.key, target);
        referenceFile = target;
      } catch (error) {
        throw new Error(`No se pudo bajar la referencia de la réplica: ${messageOf(error)}`);
      }
    }
    // Se compara el plan guardado antes de filtrar las frases. El desglose no se modifica.
    const storedPlan = spec.cardPlan;
    if (spec.originalReplica && storedPlan?.referenceDialogue?.length && (referenceAudio || referenceFile)) {
      const { recheckDialogue } = await import("./habla-referencia");
      const referenceDialogue = await recheckDialogue(spec.videoId, run.requestedBy, referenceAudio?.path ?? referenceFile!, dir,
        storedPlan.referenceDialogue, deps.gateway).catch(error => {
          notes.push(`No se pudo revisar el diálogo de la referencia (${messageOf(error).slice(0, 120)}). Se conserva el plan.`);
          return storedPlan.referenceDialogue;
        });
      spec.cardPlan = { ...storedPlan, referenceDialogue };
      spec.dialogueRequired = requiredDialogue(spec.cardPlan, spec.product.language);
      if (!spec.dialogueRequired.length) {
        spec.nativeAudio = spec.preserveClipAudio = false;
        notes.push("Solo se oye la canción. Se usa la referencia sin la voz del clip.");
      }
    }
    const [owner] = await getDb()
      .select({
        productId: schema.videos.productId,
        userId: schema.videos.createdBy,
        note: schema.videos.note,
        adaptation: schema.videos.adaptation,
        batchId: schema.videos.batchId,
        editOverride: schema.videos.editOverride,
      })
      .from(schema.videos)
      .where(eq(schema.videos.id, spec.videoId));
    const [batchProduct] =
      owner?.batchId != null
        ? await getDb()
            .select({ notes: schema.batchProducts.notes })
            .from(schema.batchProducts)
            .where(and(eq(schema.batchProducts.batchId, owner.batchId), eq(schema.batchProducts.productId, owner.productId)))
        : [];
    // Dónde pasa el anuncio (regla 6c): la ciudad de las indicaciones del dueño o el país del producto.
    const place = targetPlace(
      [owner?.note, owner?.adaptation, batchProduct?.notes].filter(Boolean).join("\n"),
      spec.product.countries ?? [],
      spec.product.language,
    );
    // La tienda del anuncio (regla 5 de los rótulos): la que nombran las indicaciones del dueño o, si no, la de la
    // escena según la localización del desglose. Nunca el nombre del producto (vídeo 37 del lote 10: «zu EisWerk»).
    const ctaProducto = spec.kind === "adaptar_referencia"
      ? `Traduce los rótulos al idioma del país. CTA en los dos últimos clips: pide comentar «${palabraComentario(spec.product.name)}», salvo cambio explícito de la tarjeta.`
      : "";
    const indications = [ctaProducto, owner?.note, owner?.adaptation, batchProduct?.notes, phaseOrders(spec.cardPlan, "montaje"), phaseOrders(spec.cardPlan, "audio"), phaseOrders(spec.cardPlan, "textos")].filter(Boolean).join("\n");
    const [analysisRow] = await getDb()
      .select({ result: schema.videoAnalyses.result })
      .from(schema.videoAnalyses)
      .where(and(eq(schema.videoAnalyses.videoId, spec.videoId), eq(schema.videoAnalyses.status, "done")))
      .orderBy(desc(schema.videoAnalyses.id))
      .limit(1);
    // La escena real del vídeo: el sitio de su imagen inicial (la tienda que se ve). Manda sobre las indicaciones del
    // lote, que son para todos los vídeos del producto (lote 10: «Aldi» en la escena y «Lidl» en el texto).
    const [sceneRow] = await getDb()
      .select({ scene: schema.videoPinterestRefs.scene })
      .from(schema.videoPinterestRefs)
      .where(and(eq(schema.videoPinterestRefs.videoId, spec.videoId), eq(schema.videoPinterestRefs.tramo, 0), eq(schema.videoPinterestRefs.status, "ready")))
      .orderBy(desc(schema.videoPinterestRefs.id))
      .limit(1);
    const sceneInfo = sceneRow?.scene as { namedPlace?: string | null; place?: string | null } | null | undefined;
    const sceneText = [sceneInfo?.namedPlace, sceneInfo?.place].filter(Boolean).join(": ");
    const cardNotes = [owner?.note, owner?.adaptation].filter(Boolean).join("\n");
    const shop =
      shopOfLocalization([{ kind: "tienda", original: cardNotes, target: cardNotes }]) ??
      shopOfLocalization([{ kind: "tienda", original: sceneInfo?.namedPlace ?? "", target: sceneText }]) ??
      shopOfLocalization([{ kind: "tienda", original: indications, target: indications }]) ??
      shopOfLocalization((analysisRow?.result as { localization?: LocalizationItem[] | null } | null)?.localization);
    const narrativeAnalysis = analysisRow?.result as { conceptLogic?: string; shots?: Array<{ startS: number; endS: number; seen: string; action: string; onScreenText: string }> } | null;
    let edicion: ReferenceEdit | null = null;
    // «Desde cero»: los rótulos copian el ritmo y el estilo de la referencia, pero su texto sale de la idea y de las tomas.
    let fromScratch: { indications: string; scene: string } | null = null;
    if (spec.kind === "desde_cero") {
      const [video] = await getDb().select().from(schema.videos).where(eq(schema.videos.id, spec.videoId));
      const { captionContext } = await import("@/server/videos/desde-cero");
      fromScratch = video ? await captionContext(video) : null;
    }
    if (!spec.editReferenceUrl && spec.replicaReference && !referenceFile) {
      throw new Error("Falta la referencia de edición; no se sustituye por un montaje genérico.");
    }
    if (spec.editReferenceUrl) {
      if (referenceFile && editRef?.linkId && owner) {
        try {
          edicion = await rotulosEdicion(editRef.linkId, {
            file: referenceFile, dir, gateway: deps.gateway, userId: owner.userId,
            product: { ...spec.product, id: owner.productId }, place, shop,
            indications: [spec.clips[0]?.parts?.[0]?.historia ? fromScratch?.indications : null, ctaProducto, cardNotes, batchProduct?.notes, phaseOrders(spec.cardPlan, "textos")].filter(Boolean).join("\n"),
          });
          if (!edicion.cues.length) notes.push("La edición de referencia no trae rótulos. Se usa el titular de la ficha.");
          approveCaptions(spec, edicion);
        } catch (error) {
          console.warn(`[montaje] Vídeo ${spec.videoId}: lectura de rótulos fallida`, messageOf(error));
          edicion = null;
        }
      }
      if (!edicion) notes.push("No se pudo leer la edición de la referencia. Se usan los rótulos de la ficha.");
    } else if (referenceFile) {
      try {
        edicion = await referenceEdit({
          place,
          narrative: !spec.clips[0]?.parts?.[0]?.historia && narrativeAnalysis?.conceptLogic && Array.isArray(narrativeAnalysis.shots) ? { conceptLogic: narrativeAnalysis.conceptLogic, shots: narrativeAnalysis.shots } : null,
          shop,
          indications: fromScratch
            ? `${fromScratch.indications}\n${indications}`
            : personalized
            ? `${indications}
Este producto es una canción personalizada: copia y adapta únicamente el gancho editorial y la llamada final. No incluyas la letra cantada ni sus subtítulos amarillos en los rótulos: la canción nueva lleva su propia capa de letra sincronizada.`
            : indications,
          scene: fromScratch?.scene ?? (sceneText || null),
          song: spec.song?.title ?? null,
          file: referenceFile,
          product: { id: owner?.productId ?? 0, name: spec.product.name, language: spec.product.language, description: spec.product.description },
          userId: owner?.userId ?? run.requestedBy,
          dir,
          store,
          videoId: spec.videoId,
          gateway: deps.gateway,
          learned,
        });
      } catch (error) {
        // Sin Claude por ahora (API sin saldo, Mac apagado o sin sesión): se espera a que lo haya en vez de
        // montar peor. Al tener el Mac listo se adelanta (`wakeRunsWaitingForClaude`).
        if (error instanceof LlmCapReachedError && nowOf(deps).getTime() - run.createdAt.getTime() < CLAUDE_WAIT_MS) {
          console.warn(`[montaje] Vídeo ${spec.videoId}: Claude no está disponible (${error.message}); el montaje espera.`);
          await getDb().update(runs).set({ error: WAITING_CLAUDE }).where(eq(runs.id, run.id));
          await defer(run, CLAUDE_RETRY_MS, nowOf(deps));
          return "deferred";
        }
        throw new Error(`No se pudo leer la edición de la referencia: ${messageOf(error)}`);
      }
    } else if (!spec.editReferenceUrl) {
      notes.push(porTomas(spec.kind) ? "Desde cero sin referencia: rótulos con el estilo fijo por defecto de la app" : "No está el vídeo de referencia de la réplica: se monta con el patrón de siempre");
    }

    // «¿Qué quieres cambiar?» (`cambio-montaje.ts`): los rótulos ya cambiados antes mandan sobre la lectura, y un
    // cambio pedido se aplica ahora con Claude, solo a lo que pide.
    const override = owner?.editOverride ?? null;
    // Rótulos que vienen de un cambio que dictó el dueño: la localización automática no los toca (él manda), tampoco
    // en los montajes siguientes: un cambio ya hecho no se pierde al volver a montar (orden de Emmanuel, 29/11/2026).
    let ownerTexts = (override?.cambios.length ?? 0) > 0 || !!spec.editReferenceUrl;
    // Rótulos fijados con el mapa del montaje (vídeo 172): en segundos del vídeo montado o por plano; el montador los
    // pone tal cual en cualquier tipo de montaje y después se comprueba en el render que están donde se pidió.
    // El CTA en los 2 últimos planos aunque se fijara antes en el último sin pedirlo (vídeos 283, 302 y 303; `ctaInLastTwo`).
    let fixedCues: OwnerCue[] | null = override?.rotulosEnSalida && override.rotulos?.length ? ctaInLastTwo(withoutRepeatedCues(override.rotulos, (r) => r.texto)) : null;
    if (override?.rotulos && edicion && !fixedCues) {
      edicion = { ...edicion, cues: withoutRepeatedCues(override.rotulos, (r) => r.texto).map((r) => ({ startS: r.desde_s, source: "", text: r.texto, es: "", cta: r.cta, phase: r.fase, reason: r.motivo })) };
    }
    // Lo que decía la referencia, antes de que un cambio sustituya sus rótulos: ayuda a entender lo dictado.
    const sourceCaptions = [...new Set([...(edicion?.cues.map((cue) => cue.source) ?? []), ...(Array.isArray(narrativeAnalysis?.shots) ? narrativeAnalysis.shots.map((shot) => shot.onScreenText ?? "") : [])].map((text) => text.trim()).filter(Boolean))].slice(0, 20);
    const doblar = async (args: string[]) => {
      const montadorDir = deps.montadorDir ?? path.join(process.cwd(), "montador");
      const python = process.env.REA_VIDEO_PYTHON || deps.python || process.env.MONTADOR_PYTHON || "python3";
      const out = path.join(dir, `doblar-${args[0]}.json`);
      await fs.rm(out, { force: true });
      const ran = await runProgram(...pinned(python, ["-B", path.join(montadorDir, "doblar.py"), "--resultado", out, ...args]), {
        cwd: montadorDir,
        timeoutMs: DOBLAR_TIMEOUT_MS,
        env: safeEnv(numbaCacheOf(dir)),
      });
      try {
        return JSON.parse(await fs.readFile(out, "utf8")) as import("@/server/videos/doblaje").DoblarResult;
      } catch {
        return { ok: false, error: ran.timedOut ? "tardó demasiado" : (lastLine(ran.stderr) ?? "doblar.py no respondió") };
      }
    };
    if (override?.pendiente) {
      let changed: EditChangeResult;
      // Las frases de la referencia (para «dobla solo esta frase»; vídeo 166): las del doblaje si ya se analizó; si no,
      // Whisper sobre el audio de la referencia.
      const dialogue = await referencePhrasesFor(spec.videoId, referenceFile, dir, doblar);
      // Los planos del último montaje entregado, para que «en los últimos 3 clips» tenga tiempos de verdad.
      const editMap = store ? await latestEditMap(spec.videoId, store, dir, { python: deps.python, montadorDir: deps.montadorDir }) : null;
      try {
        changed = await applyEditChange({
          videoId: spec.videoId,
          runId: run.id,
          userId: override.pendiente.por,
          productId: owner?.productId ?? 0,
          product: spec.product,
          instruction: `${override.pendiente.texto}${phaseOrders(spec.cardPlan, "montaje")}${phaseOrders(spec.cardPlan, "audio")}${phaseOrders(spec.cardPlan, "textos")}`,
          cues: fixedCues ? fixedCues.map((r) => ({ startS: r.desde_s, source: "", text: r.texto, es: "", cta: r.cta, plano: r.plano ?? null, ...(r.posicionPedida ? { posicionPedida: true } : {}) })) : edicion?.cues ?? [],
          cuesInOutput: fixedCues !== null,
          map: editMap,
          texts: spec.texts,
          song: spec.song ? { id: spec.song.id, title: spec.song.title } : null,
          dub: spec.dubDialogue === true,
          previous: override.cambios.map((c) => c.texto),
          clipDone: override.pendiente.clip ?? null,
          dialogue,
          onlyPhrases: override.dobladoSolo?.frases ?? null,
          automatic: override.pendiente.automaticReview === true,
          gateway: deps.gateway,
        });
      } catch (error) {
        if (error instanceof LlmCapReachedError && nowOf(deps).getTime() - run.createdAt.getTime() < CLAUDE_WAIT_MS) {
          console.warn(`[montaje] Vídeo ${spec.videoId}: Claude no está disponible para el cambio pedido (${error.message}); el montaje espera.`);
          await getDb().update(runs).set({ error: WAITING_CLAUDE }).where(eq(runs.id, run.id));
          await defer(run, CLAUDE_RETRY_MS, nowOf(deps));
          return "deferred";
        }
        await finishFailed(run, "No se pudo aplicar el cambio pedido: vuelve a montar para intentarlo otra vez.", messageOf(error), nowOf(deps), notes);
        return "failed";
      }
      // Lo que no se puede aplicar ya no tumba el montaje entero (lote 45 vídeo 26 y HaarZauber 48, 05/12/2026): se monta
      // con todo lo demás y queda anotado para el dueño.
      if (changed.notApplied) {
        notes.push(`No se pudo aplicar parte del cambio pedido: ${changed.notApplied}`);
        console.warn(`[montaje] Vídeo ${spec.videoId}: parte del cambio no aplicable, se monta con el resto: ${changed.notApplied}`);
      }
      // Una reparación automática puede arreglar el doblaje, nunca reescribir los rótulos aprobados ni cambiar la canción.
      const protect = !!spec.editReferenceUrl && override.pendiente.automaticReview;
      if (protect) {
        changed.texts = spec.texts;
        changed.cues = fixedCues?.map(r => ({ startS: r.desde_s, source: "", text: r.texto, es: "", cta: r.cta, plano: r.plano }))
          ?? edicion?.cues ?? [];
        changed.cuesInOutput = fixedCues !== null;
      }
      await saveEditChange(spec.videoId, override, changed, !protect && edicion !== null, nowOf(deps));
      console.log(`[montaje] Vídeo ${spec.videoId}: cambio pedido aplicado (montaje ${run.id}): ${changeSummary(changed)}`);
      if (changed.songId !== undefined || changed.dub !== undefined || changed.voice !== undefined || changed.strongSeparation || changed.onlyPhrases !== undefined) {
        // Otra voz (vídeo 165): el montaje vuelve a empezar y el doblaje rehace la voz con las indicaciones ya guardadas.
        // Otra música u otro doblaje: la ficha se rehace y el montaje vuelve a empezar con ella (el cambio ya está guardado).
        await getDb().update(runs).set({ spec: await currentSpec(spec.videoId) }).where(eq(runs.id, run.id));
        await defer(run, 0, nowOf(deps));
        return "deferred";
      }
      if (changed.cuesInOutput) fixedCues = changed.cues.map((c) => ({ desde_s: c.startS, texto: c.text, cta: c.cta, fase: c.phase, motivo: c.reason, plano: c.plano ?? null, ...(c.posicionPedida ? { posicionPedida: true } : {}) }));
      else if (edicion) edicion = { ...edicion, cues: changed.cues };
      spec.texts = changed.texts;
      ownerTexts = true;
      notes.push(`Cambio pedido aplicado: ${changeSummary(changed)}`);
    }

    // El CTA del rótulo, completo (lote 74 de MuffelGrün, 09/12/2026): si la tarjeta pedía «rótulo «Kommentiere „X“»»
    // y la lectura dejó solo el principio del CTA, se pone el CTA entero del vídeo. Lo que dictó el dueño no se toca.
    if (!ownerTexts && edicion) edicion = { ...edicion, cues: edicion.cues.map((cue) => ({ ...cue, text: completedCta(cue.text, spec.texts.cta) })) };

    // Ningún montaje sale mudo (orden del 24/11/2026): sin canción ni audio de la referencia guardado, el audio del
    // vídeo de referencia (el de la réplica o el de edición); si tampoco, una canción de la biblioteca. Y se avisa.
    if ((!spec.nativeAudio || spec.originalReplica) && !personalized && !spec.song && !referenceAudio && !spec.conceptVersion) {
      let audioSource = referenceFile;
      if (spec.fullMotionMs && spec.editReferenceUrl) {
        // La edición puede terminar antes. Recuperar la fuente, nunca su pista recortada.
        audioSource = null;
        if (spec.replicaReference?.source === "almacen" && store) {
          audioSource = path.join(dir, "fuente-completa.mp4");
          await store.download(spec.replicaReference.key, audioSource);
        }
      }
      if (audioSource) {
        const out = path.join(dir, "referencia-audio-respaldo.m4a");
        try {
          if (await extractAudio(audioSource, out)) {
            referenceAudio = { path: out };
            notes.push("No estaba guardado el audio de la referencia: se usa el del vídeo de referencia");
          }
        } catch (error) {
          if (!(error instanceof MediaError)) throw error;
        }
      }
      if (!referenceAudio && (spec.fullMotionMs || !(spec.editReferenceUrl && !referenceFile)) && (spec.replicaReference || spec.editReferenceUrl || spec.kind === "adaptacion_concepto")) {
        throw new Error("No se pudo recuperar el audio de la referencia. Elige una canción; no se selecciona otra automáticamente.");
      }
      if (!referenceAudio && spec.originalReplica && spec.referenceAudio) throw new Error("No se pudo recuperar el audio original de la réplica.");
      if (!referenceAudio && !spec.nativeAudio) {
        const fallback = await fallbackSong(dir);
        if (fallback) {
          song = fallback;
          notes.push(`El vídeo no tenía audio (ni canción ni audio de la referencia): se pone la canción «${fallback.title}» de la biblioteca`);
        } else notes.push("El vídeo no tiene audio y la biblioteca no tiene canciones con drop: elige una canción");
      }
    }

    // «Traducir el diálogo al alemán»: el «Audio original» con la voz doblada y la música de siempre.
    // Por defecto (regla fija del 24/11/2026); con canción elegida no suena la referencia y no hay nada que doblar.
    // La comprobación final (abajo) escucha el vídeo montado cuando la referencia pone el audio y el diálogo se dobla.
    let finalCheck: { audio: string; origin: string | null } | null = null;
    if (!personalized && spec.dubDialogue && !spec.song && referenceAudio) {
      if (!store) notes.push("Sin almacén de archivos: el diálogo no se traduce");
      else {
        finalCheck = { audio: referenceAudio.path, origin: null };
        const dub = await dubbedAudio({
          videoId: spec.videoId,
          requestedAt: run.createdAt,
          audio: referenceAudio.path,
          language: spec.product.language,
          forced: spec.dubForced === true,
          referenceVideo: audioLink?.file ?? null,
          dir,
          store,
          notes,
          elevenlabs: deps.elevenlabs,
          fetch: deps.fetch,
          now: deps.now,
          pollSeconds: deps.dubPollSeconds,
          gateway: deps.gateway,
          learned,
          doblar,
          // Indicaciones de voz pedidas en «¿Qué quieres cambiar?» (vídeo 165): esas frases se rehacen con ellas.
          voiceDirections: owner?.editOverride?.voz ?? [],
          strongSeparation: owner?.editOverride?.separacionFuerte ?? null,
          // «Solo estas frases» (vídeo 166): las demás voces se callan.
          onlyPhrases: owner?.editOverride?.dobladoSolo?.frases ?? null,
        });
        if (dub.kind === "defer") {
          await defer(run, dub.delayMs, nowOf(deps));
          return "deferred";
        }
        if (dub.kind === "failed") {
          await finishFailed(run, dub.shown, dub.detail, nowOf(deps), notes);
          return "failed";
        }
        if (dub.kind === "ready") {
          referenceAudio = { path: dub.path };
          finalCheck.origin = dub.origin;
        }
      }
    }

    const font = await fontFile(store, deps);
    if (!font) {
      await finishFailed(run, montajeFailure("falta la fuente de los rótulos en el servidor"), "sin fuente", nowOf(deps), notes);
      return "failed";
    }
    const emojiFont = await appleEmojiFile(store, deps);
    if (!emojiFont) notes.push(NO_APPLE_EMOJI);

    // 2b. «Desde cero» con Wan (genera audio): cada clip entra con su voz nativa y sus efectos, sin la música que traiga
    // (vídeo 301: la música y el «Okay, fine.» de la referencia salían en los clips). Ver `voz-nativa.ts`.
    let nativeVoice = soloVozNativa(spec.kind) || !!spec.nativeAudio;
    if (spec.metodoWan && porTomas(spec.kind)) {
      const { cleanNativeClipAudio } = await import("@/server/videos/voz-nativa");
      const kept = await cleanNativeClipAudio({
        clips: clips.map((clip, i) => ({ path: clip.path, speech: spec.clips[i]?.speech ?? null })),
        language: spec.product.language, dir, doblar, notes,
      });
      nativeVoice = nativeVoice || kept.length > 0;
    }

    if (spec.noSong) {
      const { ensureAudioTrack } = await import("@/server/videos/voz-nativa");
      await ensureAudioTrack(clips.map((clip) => clip.path), dir);
    }

    // 3. El montador.
    const work = path.join(dir, "trabajo");
    await fs.mkdir(work);
    // Ningún rótulo sale con las faltas del dictado (lote 226, 02/01/2027): se escriben bien en el idioma del anuncio.
    const dictated = [owner?.note, owner?.adaptation, ...(override?.cambios.map((c) => c.texto) ?? []), override?.pendiente?.texto].filter(Boolean).join("\n");
    try {
      const all = [spec.texts.main, spec.texts.cta, ...(edicion?.cues.map((cue) => cue.text) ?? []), ...(fixedCues?.map((cue) => cue.texto) ?? [])];
      const fixed = await correctSpelling(all, {
        product: { ...spec.product, id: owner?.productId ?? 0 }, userId: owner?.userId ?? run.requestedBy, stepKey: `video:${spec.videoId}:montaje:${run.id}`,
        dictado: dictated, referencia: sourceCaptions, gateway: deps.gateway,
      });
      const fix = (text: string) => { const i = all.indexOf(text); return i < 0 ? text : fixed[i]; };
      const before = spec.texts;
      spec.texts = { ...spec.texts, main: fix(before.main), cta: fix(before.cta) };
      if (edicion) edicion = { ...edicion, cues: edicion.cues.map((cue) => ({ ...cue, text: fix(cue.text) })) };
      if (fixedCues) fixedCues = fixedCues.map((cue) => ({ ...cue, texto: fix(cue.texto) }));
      await saveSpelling(spec.videoId, before, spec.texts, fix);
      if (all.some((text, i) => text !== fixed[i])) notes.push(`Rótulos corregidos: ${[...new Set(all.flatMap((text, i) => text === fixed[i] ? [] : [`«${text}» → «${fixed[i]}»`]))].join("; ")}`);
    } catch (error) {
      if (mustWaitForClaude(error, dictated) && nowOf(deps).getTime() - run.createdAt.getTime() < CLAUDE_WAIT_MS) {
        await getDb().update(runs).set({ error: WAITING_CLAUDE }).where(eq(runs.id, run.id));
        await defer(run, CLAUDE_RETRY_MS, nowOf(deps));
        return "deferred";
      }
      console.warn(`[montaje] Vídeo ${spec.videoId}: no se pudieron corregir los rótulos`, messageOf(error));
      notes.push("No se pudo comprobar la ortografía de los rótulos.");
    }
    await requireAdaptedEditTexts(spec.videoId, [spec.texts.main, spec.texts.cta, ...(edicion?.cues.map((cue) => cue.text) ?? []), ...(fixedCues?.map((cue) => cue.texto) ?? [])]);
    if (spec.editReferenceUrl) {
      const cues = fixedCues?.map(c => ({ text: c.texto, startS: c.desde_s, cta: c.cta })) ??
        edicion?.cues.map(({ text, startS, cta }) => ({ text, startS, cta })) ?? [];
      if (override?.rotulos || (override?.pendiente && !override.pendiente.automaticReview)) {
        spec.textOrigins = { main: "manual", cta: "manual" };
      }
      spec.approvedCues = cues;
      spec.texts.main = cues.find(c => !c.cta)?.text ?? spec.texts.main;
      spec.texts.cta = cues.find(c => c.cta)?.text ?? spec.texts.cta;
      await getDb().update(runs).set({ spec: { ...spec, cardPlan: storedPlan } }).where(eq(runs.id, run.id));
    }
    const partes = spec.clips[0]?.parts;
    if (partes?.[0]?.historia) {
      let ms = 0, golpeS: number | undefined;
      const tramos = partes.map(p => {
        const desdeS = ms / 1000;
        if (p.golpeMs != null) golpeS = desdeS + (p.golpeMs - (p.startMs ?? 0)) / (p.speed ?? 1) / 1000;
        ms += p.durationMs;
        return { desdeS, hastaS: ms / 1000, voz: !!p.speech };
      });
      spec.historia = { tramos, golpeS };
      spec.dialogueRequired = (await import("./dialogue-contract")).dialogueFromShots(partes, spec.product.language);
      await getDb().update(runs).set({ spec: { ...spec, cardPlan: storedPlan } }).where(eq(runs.id, run.id));
    }
    // Lámpara de pared con canción: se monta como los vídeos aprobados, con el golpe en el encendido.
    if (song && !spec.dubDialogue && !spec.originalReplica && owner && (spec.historia || (spec.kind === "replicar" && clips.length === 1)) &&
        (!spec.dialogueRequired?.length || spec.nativeAudio)) {
      const lampara = spec.historia?.golpeS != null
        ? { apagadoMs: 0, encendidoMs: Math.round(spec.historia.golpeS * 1000) }
        : spec.historia ? null : await lampSwitchOn({ file: clips[0].path, productId: owner.productId, userId: owner.userId, videoId: spec.videoId, jobId: spec.clips[0]?.jobId ?? null, gateway: deps.gateway });
      if (lampara && (!spec.historia || await isLampProduct(owner.productId))) {
        spec.lampara = lampara;
        await getDb().update(runs).set({ spec: { ...spec, cardPlan: storedPlan } }).where(eq(runs.id, run.id));
      }
    }
    const specPath = path.join(dir, "ficha.json");
    const fichaRender = {
      ...spec,
      // Regla 6c también en los rótulos del desglose o de la tarjeta: nada de lugares de otro mercado.
      // Y la localización al país (tiendas, moneda): Target → Action, $ → €.
      texts: {
        main: ownerTexts ? spec.texts.main : localizeText(withLocalPlaces(spec.texts.main, [], place), marketOf(spec.product)),
        cta: ownerTexts ? spec.texts.cta : localizeText(withLocalPlaces(spec.texts.cta, [], place), marketOf(spec.product)),
      },
      clips,
      // Con la canción de respaldo si el vídeo se quedaba mudo.
      song,
      referenceAudio,
      referencia: editRef?.breakdown ? { breakdown: editRef.breakdown } : null,
      edicionReferencia: edicion
        ? { duracion_s: edicion.durationS, cortes_s: edicion.cutsS, narrativa: edicion.narrative, rotulos: edicion.cues.map((c) => ({ desde_s: c.startS, texto: c.text, cta: c.cta, fase: c.phase, motivo: c.reason })), ...(edicion.textBands?.length ? { franjas: edicion.textBands.map((b) => ({ desde_s: b.startS, hasta_s: b.endS, top: b.top, bottom: b.bottom })) } : {}) }
        : null,
      // Los rótulos del dueño con tiempos del vídeo montado (`montar_auto.rotulos_fijos`): mandan sobre los demás.
      rotulosFijos: fixedCues,
      avisos: notes,
    };
    await fs.writeFile(specPath, JSON.stringify(fichaRender));
    const montadorDir = deps.montadorDir ?? path.join(process.cwd(), "montador");
    const python = deps.python ?? process.env.MONTADOR_PYTHON ?? "python3";
    const ran = await ejecutarMontador(dir, work, specPath, font, emojiFont, montadorDir, python);
    let result: { ok?: boolean; error?: string; autocomprobacion?: unknown; avisos?: unknown } | null = null;
    try {
      result = JSON.parse(await fs.readFile(path.join(work, "resultado.json"), "utf8"));
    } catch {
      result = null;
    }
    if (!result || result.ok !== true) {
      const detail = ran.timedOut ? "el montador tardó más de 25 minutos" : (result?.error ?? (lastLine(ran.stderr) ?? "el montador no dejó resultado"));
      // Para el registro (no para la persona): cómo terminó y lo último que dijo.
      const exit = ran.signal ? `señal ${ran.signal}` : `código ${ran.code}`;
      const tail = ran.stderr.trim().split("\n").slice(-6).join(" | ").slice(-1200);
      await finishFailed(run, montajeFailure(String(detail).slice(0, 250)), `${detail} [${exit}]${tail ? ` ${tail}` : ""}`, nowOf(deps), notes);
      return "failed";
    }

    requireSuccessfulEditCheck(result.autocomprobacion);

    const output = path.join(work, "salida.mp4");
    // Canción coincidente: sustituir la base antes de añadir los sonidos y voces de otras tomas.
    let only = override?.dobladoSolo?.frases ?? [];
    let syncedSong = false;
    if (song && spec.dubDialogue) {
      const syncRef = path.join(dir, "referencia-sync.m4a");
      const saved = await readReferenceAudio(spec.videoId);
      let available = false;
      if (saved) { await fs.writeFile(syncRef, saved.data); available = true; }
      else if (referenceFile) available = await extractAudio(referenceFile, syncRef);
      if (available) {
        const phrases = await referencePhrasesFor(spec.videoId, syncRef, dir, doblar, { userId: run.requestedBy, gateway: deps.gateway, learned });
        const aligned = path.join(dir, "salida-cancion-sincronizada.mp4");
        const sync = await doblar(["sincronizar-cancion", output, song.path, syncRef,
          path.join(work, "revision", "salida - plan-aplicado.json"), aligned,
          "--excluir", ...phrases.filter((f) => f.tipo === "habla").map((f) => `${f.desde}:${f.hasta}`)]) as unknown as
          { ok: boolean; coincide?: boolean; correlacion?: number; desfase?: number; error?: string };
        if (!sync.ok) {
          await finishFailed(run, montajeFailure(sync.error ?? "no se pudo comprobar la canción elegida"), "sincronización de canción", nowOf(deps), notes);
          return "failed";
        }
        if (sync.coincide) {
          await fs.rename(aligned, output);
          syncedSong = true;
          notes.push(`canción elegida sincronizada con la referencia (correlación ${sync.correlacion}, desfase ${sync.desfase} s)`);
        }
      }
    }

    // 3a. El sonido nativo de los clips en sus tramos (orden de Emmanuel, 30/11/2026: «necesitan el puto audio»):
    // sin canción lo sustituye; con canción va debajo (`audio-propio.ts`). Después se comprueba que esos tramos suenan.
    let ownAudio: OwnAudioResult | null = null;
    let dialogue = spec.dialogueRequired ?? requiredDialogue(spec.cardPlan);
    const ownPlan = spec.nativeAudio || spec.originalReplica ? null : ownAudioPlan(
      spec.clips.map((c, i) => ({ role: c.role, jobId: c.jobId, path: clips[i]?.path ?? "" })),
      await seedanceJobIds(spec.videoId, spec.clips.map((c) => c.jobId ?? "")),
      { song: song !== null, referenceAudio: referenceAudio !== null, kind: spec.kind, dialogueRequired: dialogue.length > 0 },
    );
    if (ownPlan) {
      const withOwn = path.join(work, "salida-audio-propio.mp4");
      const result = path.join(work, "audio-propio.json");
      await runProgram(...pinned(python, ["-B", path.join(montadorDir, "audio_propio.py"), output, path.join(work, "revision", "salida - plan-aplicado.json"), withOwn, "--clips", ...ownPlan.paths, "--modo", ownPlan.mode, "--destino", spec.product.language, "--resultado", result]), {
        cwd: montadorDir,
        timeoutMs: DOBLAR_TIMEOUT_MS,
        env: safeEnv(numbaCacheOf(dir)),
      });
      ownAudio = await fs.readFile(result, "utf8").then((t) => JSON.parse(t) as OwnAudioResult, () => ({ ok: false, error: "audio_propio.py no respondió" }));
      if (!ownAudio.ok) notes.push(`No se pudo poner el sonido nativo de los clips (${(ownAudio.error ?? "").slice(0, 160)}): queda el audio de antes`);
      else if (ownAudio.problemas?.length && !dialogue.length) {
        await finishFailed(run, montajeFailure(`el sonido nativo de los clips no quedó bien (${ownAudio.problemas.join("; ").slice(0, 200)})`), `audio propio: ${ownAudio.problemas.join("; ")}`, nowOf(deps), notes);
        return "failed";
      } else {
        if (ownAudio.cambiado) await fs.rename(withOwn, output);
        notes.push(`Sonido nativo de los clips${ownPlan.mode === "debajo" ? " bajo la canción" : ""}: ${describeOwnAudio(ownAudio, ownPlan.mode)}`);
      }
    }
    // Lo que pidió el dueño tiene que verse en el render: cada rótulo en su plano o su segundo, y la canción elegida. Si
    // no cuadra, se dice y el cambio no queda como aplicado (vídeo 172).
    if (fixedCues || (override?.cambios.length && song)) {
      try {
        const applied = JSON.parse(await fs.readFile(path.join(work, "revision", "salida - plan-aplicado.json"), "utf8")) as AppliedRender;
        const songSha = song ? crypto.createHash("sha256").update(await fs.readFile(song.path)).digest("hex") : null;
        const problems = checkOwnerCues(applied, fixedCues ?? [], songSha);
        const shown = (applied.textos?.cues ?? []).map((c) => `«${Array.from(c.text.replace(/\|/g, " ")).slice(0, 40).join("")}» ${c.start.toFixed(2)}–${c.end.toFixed(2)} s`).join(", ");
        const verdict = problems.length
          ? `En el vídeo montado no quedó como se pidió: ${problems.join("; ")}`
          : `Comprobado en el vídeo montado: ${shown}${song ? `; suena «${song.title}»` : ""}`;
        notes.push(verdict);
        await recordChangeCheck(spec.videoId, verdict);
      } catch (error) {
        notes.push(`No se pudo comprobar en el render que los rótulos pedidos están donde se pidió (${messageOf(error).slice(0, 120)})`);
      }
    }
    // 3b. Comprobación final obligatoria (orden del dueño, 25/11/2026): se escucha el vídeo montado. Si queda diálogo en un
    // idioma que no es el del país, no se entrega: se vuelve a doblar (esos tramos, sí o sí) y a montar; si después de
    // MAX_FINAL_REDUBS veces sigue igual, se para con el motivo. Nunca se entrega con el diálogo sin traducir.
    if (finalCheck) {
      const [owner] = await getDb()
        .select({ createdBy: schema.videos.createdBy, productId: schema.videos.productId })
        .from(schema.videos)
        .where(eq(schema.videos.id, spec.videoId));
      const verdict = await checkFinalDialogue(
        {
          videoId: spec.videoId,
          file: output,
          audio: finalCheck.audio,
          language: spec.product.language,
          origin: finalCheck.origin,
          forced: spec.dubForced === true,
          dir,
          doblar,
          gateway: deps.gateway,
          learned,
          skipWindows: ownAudioWindows(ownAudio),
        },
        owner?.createdBy ?? run.requestedBy,
        owner?.productId ?? null,
      );
      if (verdict.kind === "error") {
        await finishFailed(run, montajeFailure(`no se pudo comprobar que el diálogo esté traducido (${verdict.detail.slice(0, 160)}). Vuelve a montar`), verdict.detail, nowOf(deps), notes);
        return "failed";
      }
      if (verdict.kind === "leak" && verdict.lyrics.length) {
        // Letra traducida: vuelve el audio original en esos tramos, sin doblar otra vez (orden del dueño, 27/11/2026).
        const said = verdict.lyrics.map((l) => `«${l.texto}» (${l.desde}–${l.hasta} s)`).join(", ");
        if (store && (await restoreOriginal({ videoId: spec.videoId, audio: finalCheck.audio, language: spec.product.language, dir, store, doblar }, verdict.lyrics))) {
          console.warn(`[montaje] Vídeo ${spec.videoId}: letra traducida (${said}); vuelve el original en esos tramos y se monta otra vez`);
          await defer(run, 0, nowOf(deps));
          return "deferred";
        }
        await finishFailed(run, montajeFailure(`la letra de la canción sigue traducida (${said.slice(0, 200)}); no se entrega`), `comprobación final: ${said}`, nowOf(deps), notes);
        return "failed";
      }
      if (verdict.kind === "leak") {
        const said = verdict.leaks.map((l) => `«${l.texto}» (${l.desde}–${l.hasta} s)`).join(", ");
        if (!(await requireRedub(spec.videoId, finalCheck.audio, spec.product.language, verdict.leaks, []))) {
          await finishFailed(
            run,
            montajeFailure(
              verdict.leaks.length
                ? `el diálogo sigue sin traducir después de doblarlo otra vez (${said.slice(0, 200)}); no se entrega. Vuelve a montar para intentarlo de nuevo`
                : `la letra de la canción sigue traducida después de doblarlo otra vez (${said.slice(0, 200)}); no se entrega. Vuelve a montar para intentarlo de nuevo`,
            ),
            `comprobación final: ${said}`,
            nowOf(deps),
            notes,
          );
          return "failed";
        }
        console.warn(`[montaje] Vídeo ${spec.videoId}: la comprobación final oyó diálogo sin traducir o letra traducida (${said}); se vuelve a doblar y a montar`);
        await defer(run, 0, nowOf(deps));
        return "deferred";
      }
      notes.push(`Comprobado en el vídeo montado (Whisper): ${verdict.heard || "sin diálogo en otro idioma"}`);
    }

    // 3c. «Desde cero»: las frases de la idea, habladas en el idioma del anuncio y mezcladas sobre la canción.
    const spokenParts = !nativeVoice && porTomas(spec.kind) ? spec.clips[0]?.parts : undefined;
    if (spokenParts?.some((part) => part.speech)) {
      const { buildVoiceTrack, mixVoices } = await import("@/server/videos/voces-desde-cero");
      let offsetMs = 0;
      const parts: import("@/server/videos/voces-desde-cero").SpokenPart[] = [];
      for (const [i, part] of spokenParts.entries()) {
        const file = path.join(dir, part.historia ? "clip-0.mp4" : `clip-0-toma-${i}.mp4`);
        if (part.speech) parts.push({ file, offsetMs, durationMs: part.durationMs, speech: part.speech, sourceStartMs: part.historia ? offsetMs : part.startMs ?? 0 });
        offsetMs += part.durationMs;
      }
      const track = await buildVoiceTrack({ kind: spec.kind, parts, totalMs: offsetMs, language: spec.product.language, dir, doblar, userId: run.requestedBy, notes, elevenlabs: deps.elevenlabs });
      if (track && !(await mixVoices(output, track, dir))) notes.push("Desde cero: no se pudieron mezclar las voces sobre la canción");
    }

    // Las frases de las tomas generadas detrás del tramo replicado (vídeo 143: el diálogo en alemán), a su tiempo.
    // Con el gancho generado (vídeos 286 y 287), su frase («Eins, zwei, drei!») va desde el 0.
    const spokenBodies = !nativeVoice && !porTomas(spec.kind) && spec.hookExact ? spec.clips.map((clip, i) => ({ clip, i })).filter(({ clip }) => clip.role === "body" || (spec.generatedOpening && clip.role === "hook")) : [];
    if (spokenBodies.some(({ clip }) => clip.speech)) {
      const { buildVoiceTrack, mixVoices } = await import("@/server/videos/voces-desde-cero");
      let offsetMs = spec.generatedOpening ? 0 : spec.hookMs ?? 0;
      const parts: import("@/server/videos/voces-desde-cero").SpokenPart[] = [];
      for (const { clip, i } of spokenBodies) {
        // El tramo que de verdad entró (ya llevado a su corte real, si es una escena).
        const used = clip.role === "hook" ? { fromS: 0, toS: (spec.hookMs ?? 0) / 1000 } : clips[i]?.trim ?? clip.trim;
        const durationMs = Math.round(((used?.toS ?? 4) - (used?.fromS ?? 0)) * 1000);
        if (clip.speech) parts.push({ file: path.join(dir, `clip-${i}.mp4`), offsetMs, durationMs, speech: clip.speech, sourceStartMs: Math.round((used?.fromS ?? 0) * 1000) });
        offsetMs += durationMs;
      }
      const track = await buildVoiceTrack({ kind: spec.kind, parts, totalMs: offsetMs, language: spec.product.language, dir, doblar, userId: run.requestedBy, notes, elevenlabs: deps.elevenlabs });
      if (track && !(await mixVoices(output, track, dir))) notes.push("Tomas generadas: no se pudieron mezclar las voces sobre la canción");
    }

    // 3d. Canción coincidente: todo el diálogo; otras canciones: las frases selectivas de siempre.
    // La comprobación de la voz se hace en el MP4 final, con la canción debajo.
    // «Traducción» + una canción elegida que NO es la de la referencia (lo normal): se dobla TODO el diálogo hablado de
    // la referencia y se pone encima de la canción. Antes solo se doblaba si la canción coincidía o había frases
    // elegidas a mano, y el vídeo salía solo con la canción, sin avisar (lote 41, 04/12/2026: HaarZauber 47 y 48,
    // PlusterMaler 9 y 11, ReifenGlanz 23).
    let autoAll = false;
    if (song && spec.dubDialogue && !only.length && !syncedSong && referenceFile) {
      autoAll = true;
      const spoken = (await referencePhrasesFor(spec.videoId, referenceFile, dir, doblar, { userId: run.requestedBy, gateway: deps.gateway, learned, fresh: true }).catch(() => { notes.push("Traducción con canción elegida: no se pudo clasificar el diálogo; queda la canción"); return []; })).filter((f) => f.tipo === "habla");
      only = spoken.map((f) => ({ desde_s: f.desde, hasta_s: f.hasta, texto: f.texto }));
      notes.push(only.length ? `Traducción con canción elegida: se doblan ${only.length} frases habladas de la referencia` : notes.some(n => n.includes("no se pudo clasificar el diálogo")) ? "Traducción con canción elegida: clasificación pendiente de revisión" : "Traducción con canción elegida: la referencia no tiene diálogo hablado que doblar; queda la canción");
    }
    if (song && spec.dubDialogue && (only.length || syncedSong)) {
      if (!store) notes.push(autoAll ? "Traducción con canción elegida: no hay almacén para la voz doblada; queda la canción" : "Sin almacén de archivos: la voz doblada no se pone");
      else {
        const refAudio = path.join(dir, "referencia-para-voz.m4a");
        const saved = await readReferenceAudio(spec.videoId);
        let haveAudio = false;
        if (saved) {
          await fs.writeFile(refAudio, saved.data);
          haveAudio = true;
        } else if (referenceFile) {
          try {
            haveAudio = await extractAudio(referenceFile, refAudio);
          } catch (error) {
            if (!(error instanceof MediaError)) throw error;
          }
        }
        if (!haveAudio && !autoAll) {
          await finishFailed(run, montajeFailure("no está el audio de la referencia para doblar las frases pedidas"), "sin audio de la referencia para la voz", nowOf(deps), notes);
          return "failed";
        }
        const dub = !haveAudio && autoAll ? { kind: "skip" as const } : await dubbedAudio({
          videoId: spec.videoId, requestedAt: run.createdAt, audio: refAudio, language: spec.product.language, forced: spec.dubForced === true || autoAll,
          referenceVideo: referenceFile, dir, store, notes, elevenlabs: deps.elevenlabs, fetch: deps.fetch, now: deps.now,
          pollSeconds: deps.dubPollSeconds, gateway: deps.gateway, learned, doblar,
          voiceDirections: override?.voz ?? [], strongSeparation: override?.separacionFuerte ?? null, onlyPhrases: syncedSong ? null : only, voiceOnly: syncedSong || autoAll, selectedSong: autoAll,
          // Las frases que ya se clasificaron como habla mandan: el filtro de «la voz es una canción» no las descarta
          // (HaarZauber 47, 04/12/2026: «Three, two, one! It's finally here!» con Jingle Bell Rock detrás se dio por canto).
          ...(autoAll ? { forceWindows: only.map((f): [number, number] => [f.desde_s, f.hasta_s]) } : {}),
        });
        if (dub.kind === "defer") {
          await defer(run, dub.delayMs, nowOf(deps));
          return "deferred";
        }
        if (dub.kind === "failed" && !autoAll) {
          await finishFailed(run, dub.shown, dub.detail, nowOf(deps), notes);
          return "failed";
        }
        if (autoAll && (dub.kind === "failed" || dub.kind === "skip" || (dub.kind === "ready" && !dub.voice))) {
          // Traducción con canción elegida y sin voz que doblar: el vídeo sale con la canción y queda anotado; no falla.
          notes.push("Traducción con canción elegida: no se obtuvo voz doblada; queda la canción");
        } else if ((dub.kind === "skip" && !syncedSong) || (dub.kind === "ready" && !dub.voice)) {
          await finishFailed(run, montajeFailure("no hay voz doblada de las frases pedidas (la referencia no tiene diálogo que doblar ahí)"), "sin voz doblada", nowOf(deps), notes);
          return "failed";
        }
        if (dub.kind === "ready" && dub.voice) {
          let applied: AppliedPlan = {};
          try {
            applied = JSON.parse(await fs.readFile(path.join(work, "revision", "salida - plan-aplicado.json"), "utf8")) as AppliedPlan;
          } catch {
            applied = {};
          }
          if (syncedSong) {
            const phrases = await referencePhrasesFor(spec.videoId, referenceFile, dir, doblar, { userId: run.requestedBy, gateway: deps.gateway, learned });
            only = phrases.filter((f) => f.tipo === "habla").map((f) => ({ desde_s: f.desde, hasta_s: f.hasta, texto: f.texto }));
            if (!only.length) {
              // Nunca un vídeo traducido sin su diálogo dado por bueno en silencio.
              await finishFailed(run, montajeFailure("no encuentro las frases del diálogo de la referencia para poner la voz doblada sobre la canción"), "sin frases de diálogo", nowOf(deps), notes);
              return "failed";
            }
          }
          const placed = placeOnEdit(only, applied, syncedSong, autoAll);
          const missing = placed.fuera.map((f) => `«${f.texto}» (${f.desde}–${f.hasta} s)`);
          const withVoice = path.join(dir, "salida-con-voz.mp4");
          const voice = dub.voice;
          const renderOverlay = async () => placed.tramos.length
            ? ((await doblar(["encima", output, voice, withVoice, "--tramos", ...placed.tramos.map((t) => `${t.desde}:${t.hasta}:${t.en}${syncedSong || autoAll ? `:${t.speed ?? 1}` : ""}`), "--destino", spec.product.language, ...(syncedSong ? ["--sincronizada"] : autoAll ? ["--elegida"] : [])])) as unknown as OverSongResult)
            : syncedSong ? { ok: true, bien: true, tramos: [], fuera_igual: 1 } satisfies OverSongResult : { ok: false, error: "Sin ventanas montadas" } satisfies OverSongResult;
          if (autoAll) {
            await selectedSongOverlay(placed, renderOverlay, () => fs.rename(withVoice, output), notes, spec.product.language);
          } else {
            const over = await renderOverlay();
            if (!over?.ok || !over.bien || missing.length) {
              const why = [
                ...(missing.length ? [`${missing.join(", ")} no cae en el gancho replicado`] : []),
                ...(over?.ok ? (over.problemas ?? []) : [over?.error ?? "no se pudo poner la voz"]),
              ].join("; ");
              const shown = `La voz doblada de ${only.map((f) => `«${f.texto}»`).join(", ")} no quedó bien sobre la canción (${why.slice(0, 260)}). ¿La pongo en otro momento del vídeo?`;
              await recordChangeCheck(spec.videoId, `No quedó como se pidió: ${why}`).catch(() => undefined);
              await finishFailed(run, shown, `voz sobre la canción: ${why}`, nowOf(deps), notes);
              return "failed";
            }
            if (placed.tramos.length) await fs.rename(withVoice, output);
            const verdict = `Voz doblada encima de «${song.title}», ${syncedSong ? "en todas las frases de diálogo" : "solo en las frases pedidas"}: ${describeOverSong(over)}`;
            notes.push(verdict);
            await recordChangeCheck(spec.videoId, verdict).catch(() => undefined);
          }
        }
      }
    }

    // 3e. Sin «Traducción»: lo que se dice en la referencia, si ya está en el idioma del anuncio, suena sobre la canción
    // elegida (EisWerk, vídeo 130: se perdía el «Eins, zwei, drei»). Ver `voz-original.ts`.
    if (song && keepsReferenceVoice({ kind: spec.kind, hasSong: true, dub: spec.dubDialogue === true, nativeAudio: spec.nativeAudio === true, personalized, hasConcept: !!spec.conceptVersion, dialogueRequired: dialogue.length > 0, changes: (override?.cambios ?? []).map((c) => c.texto) })) {
      const refAudio = path.join(dir, "referencia-voz-original.m4a");
      const saved = await readReferenceAudio(spec.videoId);
      let haveAudio = saved !== null;
      if (saved) await fs.writeFile(refAudio, saved.data);
      else if (referenceFile) haveAudio = await extractAudio(referenceFile, refAudio).catch((error: unknown) => { if (error instanceof MediaError) return false; throw error; });
      if (haveAudio) {
        const applied = await fs.readFile(path.join(work, "revision", "salida - plan-aplicado.json"), "utf8").then((t) => JSON.parse(t) as AppliedPlan, () => ({}) as AppliedPlan);
        await keepOriginalVoice({
          audio: refAudio, video: output, dir, language: spec.product.language, songTitle: song.title, applied, notes, doblar,
          phrases: () => referencePhrasesFor(spec.videoId, refAudio, dir, doblar, { userId: run.requestedBy, gateway: deps.gateway, learned, fresh: true }),
          publish: (file) => fs.rename(file, output),
        });
      }
    }

    if (spec.originalReplica && referenceAudio && !song && !spec.dubDialogue) {
      const windows = path.join(work, "ventanas.json");
      const result = path.join(work, "original.json");
      const mixed = path.join(work, "original.mp4");
      const source = referenceAudio.path;
      const mix = async (lines: typeof dialogue) => {
        await fs.writeFile(windows, JSON.stringify(lines));
        await fs.rm(result, { force: true });
        const ran = await runProgram(...pinned(python, ["-B", path.join(montadorDir, "audio_propio.py"), output,
          path.join(work, "revision", "salida - plan-aplicado.json"), mixed, "--original", source,
          "--ventanas", windows, "--resultado", result]), {
          cwd: montadorDir, timeoutMs: DOBLAR_TIMEOUT_MS, env: safeEnv(numbaCacheOf(dir)),
        });
        const audio = JSON.parse(await fs.readFile(result, "utf8").catch(() => "{}")) as {
          ok?: boolean; error?: string; cambiado: boolean; huella?: string; dialogo: typeof dialogue; nota: string;
        };
        if (!audio.ok) throw new Error(audio.error ?? lastLine(ran.stderr) ?? "No se pudo comprobar la música original.");
        return audio;
      };
      const audio = await mix(dialogue).catch(async error => {
        if (!dialogue.length) throw error;
        // Si el proceso de BandIt se cerró sin responder, repetir sin cargar el modelo.
        notes.push(`Falló la mezcla (${messageOf(error).slice(0, 120)}). Se recupera la referencia entera.`);
        return { ...await mix([]), dialogo: dialogue };
      });
      if (audio.cambiado) await fs.rename(mixed, output);
      spec.referenceFingerprint = audio.huella;
      dialogue = audio.dialogo;
      spec.dialogueRequired = dialogue;
      notes.push(audio.nota);
    }

    // Se escucha el MP4 FINAL, también cuando lleva canción: una pista con música no prueba diálogo.
    if (dialogue.length) {
      const contract = path.join(work, "dialogue-required.json");
      const checked = path.join(work, "dialogue-verified.json");
      await fs.writeFile(contract, JSON.stringify(dialogue));
      const verify = async () => {
        // Nunca aceptar el informe de un intento anterior.
        await fs.rm(checked, { force: true });
        await runProgram(...pinned(python, ["-B", path.join(montadorDir, "audio_propio.py"), output,
          path.join(work, "revision", "salida - plan-aplicado.json"), output, "--clips", ...clips.map((c) => c.path),
          "--modo", "sustituir", "--destino", spec.product.language, "--verificar-dialogo", contract, "--resultado", checked]), {
          cwd: montadorDir, timeoutMs: DOBLAR_TIMEOUT_MS, env: safeEnv(numbaCacheOf(dir)),
        });
        return fs.readFile(checked, "utf8").then((v) => JSON.parse(v) as unknown, () => null);
      };
      if (nativeVoice) {
        // El clip ya habla (voz nativa de Wan, con la boca sincronizada): nunca se le pega encima otra voz de ElevenLabs
        // (vídeo 301). Si Whisper no la confirma, queda dicho y lo juzga el revisor.
        await verify().then(requireDialogueVerification).then(
          () => notes.push("Diálogo con la voz nativa de los clips, comprobado en el MP4 final (Whisper)."),
          (error: unknown) => notes.push(`Aviso: la voz nativa de los clips no superó la comprobación de diálogo (${(error instanceof Error ? error.message : String(error)).slice(0, 400)}); no se añade ElevenLabs encima, pasa al revisor.`),
        );
      } else {
        const { ensureRequiredDialogue } = await import("@/server/videos/dialogue-fallback");
        await ensureRequiredDialogue({ dialogue, video: output, dir, userId: run.requestedBy, notes, elevenlabs: deps.elevenlabs, verify });
      }
    }

    if (await refreshSelectedSong(run, spec, nowOf(deps))) return "deferred";

    const finalCardRefresh = await refreshCardPlan(run, { ...spec, cardPlan: storedPlan }, nowOf(deps), deps.gateway);
    if (finalCardRefresh !== "same") return finalCardRefresh;

    // Cada orden se comprueba sobre el MP4 final, después de voces y mezclas, antes de publicarlo.
    if (spec.cardPlan?.orders.length) {
      let checked: CardCheck;
      try {
        checked = await checkMountedCardPlan({
          plan: spec.cardPlan, file: output, dir, runId: run.id,
          metadata: { historia: spec.historia, rotulos_aprobados: spec.approvedCues, origen: spec.textOrigins, generationProvenance: await readClipProvenance(spec), measuredRender: await readMountedEvidence(work, song?.path ?? null), song: song ? { id: song.id, title: song.title, startMs: song.startMs, dropMs: song.dropMs } : null, referenceAudio: referenceAudio !== null, texts: spec.texts, cues: edicion?.cues ?? [], clips: spec.clips.map((clip, i) => ({ ...clip, url: undefined, actualTrim: clips[i]?.trim })) },
          ctx: { jobName: "video.tarjeta.comprobacion", userId: owner?.userId ?? run.requestedBy, productId: owner?.productId ?? null }, gateway: deps.gateway,
        });
      } catch (error) {
        if (error instanceof LlmCapReachedError) {
          await defer(run, CLAUDE_RETRY_MS, nowOf(deps));
          return "deferred";
        }
        notes.push(`Plan tarjeta: no se pudo comprobar (${messageOf(error).slice(0, 120)}).`);
        checked = { orders: [] } as unknown as CardCheck;
      }
      await getDb().update(runs).set({ notes: [...notes, ...checked.orders.map((order) => `Plan tarjeta #${order.id}: ${order.fulfilled ? "cumplida" : "incumplida"}: ${order.evidence}`)] }).where(eq(runs.id, run.id));
      // No se regeneran clips automáticamente. Rechazaba
      // montajes buenos por diferencias de milésimas y, al «reparar», dejaba los vídeos parados (lote 17, 29/11/2026).
      // Lo incumplido queda en las notas del montaje para que el dueño lo vea y decida.
    }

    const checkedCardRefresh = await refreshCardPlan(run, { ...spec, cardPlan: storedPlan }, nowOf(deps), deps.gateway);
    if (checkedCardRefresh !== "same") return checkedCardRefresh;

    // 4. Guardar.
    const { size } = await fs.stat(output);
    if (size <= 0 || size > MAX_EDIT_BYTES) {
      await finishFailed(run, montajeFailure("el vídeo montado pesa más de 200 MB"), `tamaño ${size}`, nowOf(deps), notes);
      return "failed";
    }
    // Con canción la pista tiene que llegar al final (vídeo 592). Sin canción manda el sonido del propio clip.
    if (spec.song) try {
      await comprobarAudioFinal(output);
    } catch (error) {
      await finishFailed(run, montajeFailure(messageOf(error)), messageOf(error), nowOf(deps), notes);
      return "failed";
    }
    const { durationMs } = await probeVideo(output);
    const key = store ? `montajes/${spec.videoId}/${run.id}.mp4` : null;
    if (store && key) await store.putFile(key, output, { contentType: "video/mp4" });
    const bytes = key ? null : await fs.readFile(output);
    const avisos = Array.isArray(result.avisos) ? result.avisos.filter((a): a is string => typeof a === "string") : [];
    // Las escenas reales del render: el mapa del próximo «¿Qué quieres cambiar?» (vídeo 172).
    const applied = await fs.readFile(path.join(work, "revision", "salida - plan-aplicado.json"), "utf8")
      .then((text) => JSON.parse(text) as AppliedRender)
      .catch(() => null);
    const renderedMap = applied?.escenas_s?.length && applied.duration_s ? mapFromCuts(applied.escenas_s.slice(1), applied.duration_s) : null;
    const rotulosSalida = applied?.textos?.cues?.map(c => ({
      desde_s: c.start, texto: c.text, cta: "role" in c ? c.role === "cta" : c.text === fichaRender.texts.cta,
    }));
    const check = cleanSelfCheck({ ...(result.autocomprobacion as object), referencia: !!editRef?.breakdown, ...(renderedMap ? { mapa: renderedMap } : {}) });
    // Lo de «Desde cero» que pasa después del montador (de dónde salió cada voz) también queda apuntado.
    const voiceNotes = notes.filter((note) => note.startsWith("Desde cero:"));
    if (check) check.avisos = [...new Set([...avisos, ...check.avisos, ...voiceNotes])].slice(0, 20);
    const finished = await getDb().transaction(async (tx) => {
      const [row] = await tx
        .update(runs)
        .set({ spec: { ...spec, cardPlan: spec.originalReplica ? spec.cardPlan : storedPlan, texts: fichaRender.texts,
          clips: spec.clips.map((c, i) => ({ ...c, trim: clips[i].trim })),
          edicionReferencia: fichaRender.edicionReferencia, enlaceEdicionId: editRef?.linkId,
          rotulosFijos: rotulosSalida?.length ? rotulosSalida : fixedCues }, status: "done", finishedAt: nowOf(deps), error: null, notes: [...new Set([...notes, ...avisos])], learnedCorrections: [...new Set(learned)] })
        .where(and(eq(runs.id, run.id), eq(runs.status, "running")))
        .returning({ id: runs.id });
      if (!row) return false;
      if (spec.editReferenceUrl && edicion && !override?.rotulos && !override?.pendiente) {
        const automatic = {
          ...(spec.textOrigins?.main !== "manual" && spec.texts.main.length <= MAX_EDIT_TEXT ? { main: spec.texts.main } : {}),
          ...(spec.textOrigins?.cta !== "manual" && spec.texts.cta.length <= MAX_EDIT_TEXT ? { cta: spec.texts.cta } : {}),
        };
        await tx.update(schema.videos).set({
          editMainText: automatic.main, editCtaText: automatic.cta, autoEditTexts: automatic,
        }).where(and(eq(schema.videos.id, spec.videoId), eq(schema.videos.editRunId, run.id),
          automatic.main ? sql`${schema.videos.autoEditTexts}->>'main' = ${schema.videos.editMainText}` : undefined,
          automatic.cta ? sql`${schema.videos.autoEditTexts}->>'cta' = ${schema.videos.editCtaText}` : undefined));
      }
      await saveEdit(tx, { videoId: spec.videoId, runId: run.id, size, storageKey: key, bytes, durationMs, selfCheck: check }, nowOf(deps));
      return true;
    });
    if (!finished && store && key) await store.delete(key).catch(() => {});
    // «Traducción» cambiada mientras este montaje ya se ejecutaba (29/11/2026): se vuelve a montar solo con la nueva.
    if (finished) {
      if (soloVozNativa(spec.kind)) {
        await (await import("./publications")).descripcionAdaptada(spec.videoId, run.id, spec.texts, deps.gateway)
          .catch(error => console.error("[montaje] No se pudo guardar la descripción", spec.videoId, error));
      }
      await (await import("./revisor")).enqueueReview(spec.videoId, run.id)
        .catch(error => console.error("[revisor] revisión pendiente de reencolar", error));
      await remountIfTranslationChanged(spec, nowOf(deps));
    }
    // TEMPORAL (hasta el 25/11/2026): para comprobar a mano sonido y rótulos de los montajes reparados del lote 6.
    if (finished && store && key && VERIFY_VIDEOS.has(spec.videoId) && nowOf(deps) < VERIFY_UNTIL) {
      const link = await store.signedUrl(key, { expiresIn: 2 * 3600 }).catch(() => null);
      console.log(`[montaje] Vídeo ${spec.videoId} montado (montaje ${run.id}); comprobación: ${link ?? "sin enlace"}`);
    }
    await settleBatch(await batchOfVideo(spec.videoId));
    return finished ? "done" : "failed";
  } catch (error) {
    console.error(`[montaje] el montaje ${run.id} falló: ${messageOf(error)}`);
    await finishFailed(run, INTERNAL, messageOf(error), nowOf(deps), notes).catch(() => {});
    return "failed";
  } finally {
    clearInterval(beat);
    await fs.rm(dir, { recursive: true, force: true });
  }
}

/** Si la «Traducción» del vídeo ya no es la que usó este montaje, pone en cola otro (solo el montaje). */
async function remountIfTranslationChanged(spec: EditSpec, now: Date): Promise<void> {
  try {
    const fresh = await currentSpec(spec.videoId);
    if ((fresh.dubDialogue === true) === (spec.dubDialogue === true)) return;
    const [video] = await getDb().select().from(schema.videos).where(eq(schema.videos.id, spec.videoId));
    const creator = video ? await getActiveUser(video.createdBy) : null;
    if (!video || !creator) return;
    await queueEdit(video, await getVideoProduct(creator, video), creator.id, now);
    console.log(`[montaje] Vídeo ${spec.videoId}: la «Traducción» cambió durante el montaje; se vuelve a montar con ella.`);
  } catch (error) {
    console.warn(`[montaje] Vídeo ${spec.videoId}: no se pudo volver a montar con la «Traducción» nueva: ${messageOf(error)}`);
  }
}

// ───────────────────────── Bucle del proceso en segundo plano ─────────────────────────

const active = new Map<number, Promise<unknown>>();
let timer: NodeJS.Timeout | null = null;
let stopping = false;

/** Una vuelta: devuelve a la cola lo que se quedó sin latido y llena los huecos libres. */
export async function editLoopTick(deps: MontajeDeps = {}): Promise<void> {
  if (stopping) return;
  const now = nowOf(deps);
  await requeueStaleRuns(now);
  while (!stopping && active.size < MONTAJE_CONCURRENCY) {
    const run = await claimRun(nowOf(deps));
    if (!run) break;
    const job = runEdit(run, deps).finally(() => active.delete(run.id));
    active.set(run.id, job);
  }
}

/** Arranca el bucle de montajes (cada 10 s) en el proceso en segundo plano. */
export function startEditLoop(): void {
  if (timer) return;
  stopping = false;
  const tick = async () => {
    try {
      await editLoopTick();
      if (stopping || active.has(-1) || active.size >= MONTAJE_CONCURRENCY) return;
      const job = import("../pilares/worker").then(m => m.procesar(() => stopping)).finally(() => active.delete(-1));
      active.set(-1, job);
      await job;
    } catch (error) { console.error(`[montaje] ${messageOf(error)}`); }
  };
  timer = setInterval(tick, 10_000);
  void tick();
  console.log(`[montaje] en marcha (${MONTAJE_CONCURRENCY} a la vez)`);
}

/**
 * Para el bucle: no reserva más, mata los programas en marcha y devuelve sus montajes a la cola
 * (sin gastar el intento) para que el proceso nuevo los haga.
 */
export async function stopEditLoop(): Promise<void> {
  stopping = true;
  if (timer) clearInterval(timer);
  timer = null;
  const ids = [...active.keys()];
  if (ids.length > 0) {
    await getDb()
      .update(runs)
      .set({ status: "queued", attempts: sql`greatest(${runs.attempts} - 1, 0)`, availableAt: new Date() })
      .where(and(inArray(runs.id, ids), eq(runs.status, "running")));
  }
  killMontajePrograms();
}

/** Solo para pruebas: espera a que terminen los montajes en marcha. */
export async function waitForActiveEdits(): Promise<void> {
  await Promise.allSettled([...active.values()]);
}

const ctaCore = (text: string) => text.replace(/[„“”"«»‚‘’']/g, '"').replace(/[\s.!?…,\p{Extended_Pictographic}\uFE0F]+$/u, "").trim();

/** Un rótulo que es solo el principio del CTA del vídeo («Kommentiere „Grinch“») pasa a ser el CTA entero; los demás, igual. */
export function completedCta(text: string, cta: string): string {
  const core = ctaCore(text);
  const full = ctaCore(cta);
  return core.length >= 8 && full.length > core.length && full.toLowerCase().startsWith(core.toLowerCase()) ? cta : text;
}

export async function ejecutarMontador(dir: string, work: string, specPath: string, font: string, emojiFont: string | null,
  montadorDir = path.join(process.cwd(), "montador"), python = process.env.MONTADOR_PYTHON ?? "python3") {
  return runProgram(...pinned(python, ["-B", path.join(montadorDir, "montar_auto.py"), specPath, work]), {
      cwd: montadorDir,
      timeoutMs: MONTADOR_TIMEOUT_MS,
      env: safeEnv({ ...numbaCacheOf(dir), MONTADOR_FUENTE: font, MONTADOR_CACHE: path.join(os.tmpdir(), "montador-cache"), ...(emojiFont ? { EMOJI_FONT: emojiFont } : {}) }),
    });
}
