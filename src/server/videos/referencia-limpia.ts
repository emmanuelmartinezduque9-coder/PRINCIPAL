import crypto from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { and, desc, eq } from "drizzle-orm";
import { getDb, schema } from "@/db/client";
import { getHiggsfield, type HfSeedanceEditRequest, type HiggsfieldPort } from "@/connectors/higgsfield";
import { resolveVideoClipModel } from "@/lib/clip-models";
import type { ObjectStore } from "@/lib/object-store";
import type { TextBand } from "@/server/media/ffmpeg";
import { HttpError } from "@/server/http";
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

const WAN_MODELS = new Set(["wan3_0_prime", "happy_wan_prime"]);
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

type Saved = { state: "pendiente" | "hecho"; jobId: string; creditos?: number | null } | { state: "sin_rotulos" | "fallo"; motivo?: string };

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
    if (saved?.state === "hecho") return saved.jobId;
    if (saved?.state === "sin_rotulos" || saved?.state === "fallo") return null;
    const port = deps.higgsfield ?? getHiggsfield();
    if (saved?.state === "pendiente") {
      const [job] = await port.jobs(video.createdBy, [saved.jobId], 0);
      if (job?.status === "done") {
        console.log(`[referencia-limpia] Vídeo ${video.id}: referencia sin rótulos ${saved.jobId} (${job.creditsSpent ?? saved.creditos ?? "?"} créditos).`);
        await remember({ state: "hecho", jobId: saved.jobId, creditos: job.creditsSpent ?? saved.creditos ?? null });
        return saved.jobId;
      }
      if (job?.status === "failed") {
        console.warn(`[referencia-limpia] Vídeo ${video.id}: la limpieza falló (${job.failure ?? job.error}); va la referencia tal cual.`);
        await remember({ state: "fallo", motivo: String(job.failure ?? job.error ?? "fallo") });
        return null;
      }
      throw new HttpError(409, `${CLEANING_WAIT}: Seedance está borrando los rótulos del vídeo de referencia.`);
    }
    const hasText = video.referenceStorageKey && deps.bands
      ? (await deps.bands()).length > 0
      : (await (deps.onScreenText ?? (() => analysisOnScreenText(video.id)))()).length > 0;
    if (!hasText) {
      await remember({ state: "sin_rotulos" });
      return null;
    }
    const sent = await port.submitVideo(video.createdBy, cleanRequest(video.referenceMediaId));
    const jobId = sent.jobIds[0];
    if (!jobId) {
      console.warn(`[referencia-limpia] Vídeo ${video.id}: Higgsfield no aceptó la limpieza (${sent.rejected.join("; ")}); va la referencia tal cual.`);
      await remember({ state: "fallo", motivo: sent.rejected.join("; ").slice(0, 300) });
      return null;
    }
    await remember({ state: "pendiente", jobId, creditos: sent.creditsSpent ?? null });
    throw new HttpError(409, `${CLEANING_WAIT}: Seedance está borrando los rótulos del vídeo de referencia.`);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}
