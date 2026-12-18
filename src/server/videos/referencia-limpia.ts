import crypto from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { and, desc, eq, sql } from "drizzle-orm";
import { getDb, schema } from "@/db/client";
import { getHiggsfield, type HfSeedanceEditRequest, type HiggsfieldPort } from "@/connectors/higgsfield";
import { resolveVideoClipModel } from "@/lib/clip-models";
import type { ObjectStore } from "@/lib/object-store";
import type { TextBand } from "@/server/media/ffmpeg";
import { HttpError } from "@/server/http";
import { isCreditRejection } from "./credit-rejection";
import type { CleanAccount } from "./medios-cuenta";
import type { Video } from "./videos";

/**
 * La referencia de Wan SIN los rótulos de edición que trae quemados (lotes 121 y 128 de TaschenKniff, 14/12/2026:
 * Wan copiaba el rótulo de la referencia dentro del clip y el nuestro salía encima, doble y con letras fantasma).
 * Desde la orden del 10/12/2026 no se tapan con franjas difuminadas: se borran con Seedance 2.5 en modo `video_edit`,
 * como se limpiaron a mano esos vídeos (revisados fotograma a fotograma y aprobados por Emmanuel).
 *
 * Una vez por referencia y cuenta: el trabajo limpio se guarda en el almacén y lo reutilizan las copias del lote.
 * Solo Wan (genera su propio audio): Genjutsu conserva el audio de la fuente y la referencia limpia sale sin sonido.
 */

/**
 * APAGADO (Emmanuel, 18/12/2026): «por qué mierda hay vídeos generados con Seedance 2.5 cuando yo nunca pedí generar
 * con ese modelo». Cada limpieza costaba 250-400 créditos de Seedance. No se manda ninguna limpieza nueva: solo se
 * reutilizan las ya pagadas; las demás referencias van tal cual. No se vuelve a encender sin su orden expresa.
 */
export const LIMPIEZA_NUEVA_CON_SEEDANCE = false;

const WAN_MODELS = new Set(["wan3_0_prime", "happy_wan_prime", "muse_video_2_0"]);
const CACHE_VERSION = "v1";

export const CLEAN_REFERENCE_PROMPT = "Erase every piece of overlaid edit text from this video: caption lines, titles, subtitles, doubled or ghosted caption letters, call-to-action text and any emojis or text stickers drawn on top of the image, wherever they are in the frame. Where the text was, show the scene that is behind it, continuous with the rest of the frame. Change nothing else: same people, same faces, same hands, same products, same motion, same camera, same timing, same framing, same colours and lighting. Text that is physically part of the scene (store signs, price labels, packaging print, screens, clothing) stays exactly as it is.";

export function cleanRequest(mediaId: string): HfSeedanceEditRequest {
  return { model: "seedance_2_5", mode: "video_edit", prompt: CLEAN_REFERENCE_PROMPT, resolution: "1080p", generateAudio: false,
    medias: [{ role: "video_references", value: mediaId }] };
}

export function cleanCacheKey(userId: number, mediaId: string): string {
  return `referencia-limpia/${CACHE_VERSION}/${crypto.createHash("sha256").update(`${userId}:${mediaId}`).digest("hex")}.json`;
}

type Clean = Pick<Video, "id" | "createdBy" | "kind" | "clipModel" | "segmentDurationMs" | "referenceMediaId" | "referenceStorageKey">;

export interface CleanDeps {
  store: ObjectStore | null;
  higgsfield?: HiggsfieldPort;
  /** Franjas de rótulos de la referencia guardada (visión, en caché). */
  bands?: () => Promise<TextBand[]>;
  /** Sin la referencia guardada (copias de lote): el texto en pantalla del desglose. */
  onScreenText?: () => Promise<string[]>;
  /** La cuenta de Higgsfield en uso: al cambiar de cuenta, la limpieza ya pagada se lleva a la nueva. */
  account?: () => Promise<CleanAccount>;
  /** Solo pruebas: permite mandar una limpieza nueva aunque esté apagada (`LIMPIEZA_NUEVA_CON_SEEDANCE`). */
  limpiezaNueva?: boolean;
}

/** Texto en pantalla que el desglose anotó en las tomas de la referencia. */
export async function analysisOnScreenText(videoId: number): Promise<string[]> {
  const [row] = await getDb().select({ result: schema.videoAnalyses.result }).from(schema.videoAnalyses)
    .where(and(eq(schema.videoAnalyses.videoId, videoId), eq(schema.videoAnalyses.status, "done")))
    .orderBy(desc(schema.videoAnalyses.version)).limit(1);
  const shots = (row?.result as { shots?: Array<{ onScreenText?: string }> } | null)?.shots ?? [];
  return shots.map(s => (s.onScreenText ?? "").trim()).filter(Boolean);
}

/** Mientras Seedance limpia: el lote y el piloto automático lo tratan como espera y lo repiten en la siguiente pasada. */
export const CLEANING_WAIT = "Estamos comprobando la referencia sin rótulos";

type Saved = { state: "pendiente" | "hecho"; jobId: string; creditos?: number | null; cuenta?: string; url?: string } | { state: "sin_rotulos" | "fallo"; motivo?: string };

/**
 * El trabajo de Higgsfield con la referencia entera limpia, para `video_references` de Wan; `null` si no toca (otro
 * modelo, sin rótulos) o si la limpieza falló: entonces va la referencia de siempre y el vídeo no se para. Mientras
 * Seedance trabaja lanza un 409 de espera (`CLEANING_WAIT`): nunca bloquea el envío ni manda otra limpieza.
 */
export async function cleanReferenceForWan(video: Clean, deps: CleanDeps): Promise<string | null> {
  if (!video.referenceMediaId || !WAN_MODELS.has(resolveVideoClipModel(video))) return null;
  const { store } = deps;
  // Sin almacén no hay dónde recordar el trabajo: no se manda nada (no se pagaría dos veces).
  if (!store) return null;
  const key = cleanCacheKey(video.createdBy, video.referenceMediaId);
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "referencia-limpia-"));
  const remember = async (value: Saved) => {
    const out = path.join(dir, "guardar.json");
    await fs.writeFile(out, JSON.stringify(value));
    await store.putFile(key, out, { contentType: "application/json" });
  };
  try {
    let saved: Saved | null = null;
    if ((await store.head(key).catch(() => null)) !== null) {
      const file = path.join(dir, "limpia.json");
      await store.download(key, file);
      saved = JSON.parse(await fs.readFile(file, "utf8")) as Saved;
    }
    if (saved?.state === "sin_rotulos" || saved?.state === "fallo") return null;
    const account = await deps.account?.();
    const cuenta = account?.key;
    // La limpieza se hizo en otra cuenta de Higgsfield: su `job_id` no vale en esta. Se trae el vídeo ya pagado; solo si
    // no hay forma de traerlo se limpia otra vez.
    if (saved && (saved.state === "hecho" || saved.state === "pendiente") && account && (saved.cuenta ? saved.cuenta !== account.key : account.changed)) {
      let url = saved.url;
      if (!url) {
        const job = await account.job(saved.jobId, saved.cuenta);
        if (job?.status === "pending") throw new HttpError(409, `${CLEANING_WAIT}: Seedance está borrando los rótulos del vídeo de referencia.`);
        url = job?.status === "done" ? job.urls[0] : undefined;
        if (url) await remember({ ...saved, state: "hecho", url });
      }
      const moved = url ? await account.bring(saved.jobId, url) : null;
      if (moved) return moved;
      console.warn(`[referencia-limpia] Vídeo ${video.id}: no se pudo traer la limpieza ${saved.jobId} de la otra cuenta; se limpia otra vez.`);
      saved = null;
    }
    if (saved?.state === "hecho") return saved.jobId;
    const port = deps.higgsfield ?? getHiggsfield();
    if (saved?.state === "pendiente") {
      const [job] = await port.jobs(video.createdBy, [saved.jobId], 0);
      if (job?.status === "done") {
        console.log(`[referencia-limpia] Vídeo ${video.id}: referencia sin rótulos ${saved.jobId} (${job.creditsSpent ?? saved.creditos ?? "?"} créditos).`);
        await remember({ state: "hecho", jobId: saved.jobId, creditos: job.creditsSpent ?? saved.creditos ?? null, cuenta: saved.cuenta ?? cuenta, url: job.urls[0] });
        return saved.jobId;
      }
      if (job?.status === "failed") {
        console.warn(`[referencia-limpia] Vídeo ${video.id}: la limpieza falló (${job.failure ?? job.error}); va la referencia tal cual.`);
        await remember({ state: "fallo", motivo: String(job.failure ?? job.error ?? "fallo") });
        return null;
      }
      throw new HttpError(409, `${CLEANING_WAIT}: Seedance está borrando los rótulos del vídeo de referencia.`);
    }
    if (!(deps.limpiezaNueva ?? LIMPIEZA_NUEVA_CON_SEEDANCE)) return null;
    const hasText = video.referenceStorageKey && deps.bands
      ? (await deps.bands()).length > 0
      : (await (deps.onScreenText ?? (() => analysisOnScreenText(video.id)))()).length > 0;
    if (!hasText) {
      await remember({ state: "sin_rotulos" });
      return null;
    }
    const sent = await port.submitVideo(video.createdBy, cleanRequest(account?.changed ? await account.reference() : video.referenceMediaId));
    const jobId = sent.jobIds[0];
    // Sin saldo no es un fallo de la limpieza: no se apunta, y el clip (que se rechazará igual) cambia de cuenta.
    if (!jobId && isCreditRejection(sent.rejected.join(" · "))) return null;
    if (!jobId) {
      console.warn(`[referencia-limpia] Vídeo ${video.id}: Higgsfield no aceptó la limpieza (${sent.rejected.join("; ")}); va la referencia tal cual.`);
      await remember({ state: "fallo", motivo: sent.rejected.join("; ").slice(0, 300) });
      return null;
    }
    await remember({ state: "pendiente", jobId, creditos: sent.creditsSpent ?? null, cuenta });
    throw new HttpError(409, `${CLEANING_WAIT}: Seedance está borrando los rótulos del vídeo de referencia.`);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}

/**
 * De qué vídeo fue cada limpieza ya pagada (para «Gastos Higgsfield»): `job_id` → vídeo y lote. Solo mira los vídeos
 * que movieron algo cerca de esos cobros; si no se encuentra, no se inventa.
 */
export async function videosDeLimpiezas(jobIds: string[], desde: Date, hasta: Date, store: ObjectStore | null): Promise<Map<string, { titulo: string | null; lote: string | null }>> {
  const found = new Map<string, { titulo: string | null; lote: string | null }>();
  if (jobIds.length === 0 || !store) return found;
  const rows = (await getDb().execute(sql`
    select distinct v.created_by, v.reference_media_id, v.title, b.name as lote from videos v
    join generations g on g.video_id = v.id left join batches b on b.id = v.batch_id
    where v.reference_media_id is not null and g.intent_at between ${new Date(desde.getTime() - 6 * 3600_000).toISOString()}::timestamptz and ${new Date(hasta.getTime() + 6 * 3600_000).toISOString()}::timestamptz`)).rows;
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "limpiezas-"));
  try {
    for (let i = 0; i < rows.length && found.size < jobIds.length; i += 10) {
      await Promise.all(rows.slice(i, i + 10).map(async (row, k) => {
        const file = path.join(dir, `${i + k}.json`);
        try {
          await store.download(cleanCacheKey(Number(row.created_by), String(row.reference_media_id)), file);
          const saved = JSON.parse(await fs.readFile(file, "utf8")) as { jobId?: string };
          if (saved.jobId && jobIds.includes(saved.jobId)) found.set(saved.jobId, { titulo: row.title ? String(row.title) : null, lote: row.lote ? String(row.lote) : null });
        } catch {
          // Ese vídeo no tuvo limpieza.
        }
      }));
    }
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
  return found;
}
