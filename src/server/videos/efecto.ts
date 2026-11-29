import { and, asc, desc, eq } from "drizzle-orm";
import type { HfMediaRef } from "@/connectors/higgsfield";
import { getDb, schema } from "@/db/client";
import { getActiveUser, type AuthUser } from "@/server/auth";
import { ensureMedia } from "@/server/higgsfield";
import { readProductPhoto } from "@/server/photos";
import { SYSTEM_REJECT_PREFIX, type GenDeps } from "@/server/videos/generations";

/**
 * Paso del efecto (orden del dueño, 23/11/2026). Con un solo paso, el efecto del producto del vídeo
 * original (p. ej. unas alas proyectadas de plumas) sobrevive aunque el prompt pida el del producto
 * (alas de mariposa): el fotograma original manda. Lo que funcionó, probado a mano en FalterPfote:
 * un segundo paso corto de edición sobre la imagen ya hecha, con la foto del producto funcionando,
 * que cambia solo el efecto.
 *
 * Cuando el producto tiene foto «funcionamiento» y el efecto se ve en la toma (lo decide Claude al
 * escribir el prompt con sala, `effectVisible`, y escribe también `effectPrompt`):
 *  1. Al terminar la imagen principal, la aplicación la rechaza con «Corrección automática: paso
 *     del efecto (1)» (no gasta regeneraciones) y el lote o el flujo del vídeo pide la ronda
 *     siguiente, que el constructor de la imagen convierte en el paso del efecto: image 1 = la
 *     imagen principal, image 2 = la foto de funcionamiento, el prompt corto. Cuesta lo que una
 *     ronda de imagen y cuenta en el presupuesto del lote.
 *  2. El resultado del paso del efecto es la candidata que ve el dueño, tal cual: sin comprobación
 *     con visión ni repeticiones solas (orden de Emmanuel, 29/11/2026: una imagen por intento y
 *     siempre se le enseña). Si no le vale, la rechaza y la vuelve a generar desde su revisión.
 */

export const EFFECT_PROMPT_START = "Edit image 1.";
const EFFECT_REASON = (attempt: number) => `${SYSTEM_REJECT_PREFIX}paso del efecto (${attempt})`;
const EFFECT_REASON_RE = /paso del efecto \((\d)\)$/;

interface EffectInfo {
  prompt: string;
  workingPhotoId: number;
}

/** Si la imagen de este vídeo necesita el paso del efecto, su prompt y la foto de funcionamiento. */
export async function effectPassInfo(videoId: number): Promise<EffectInfo | null> {
  const [video] = await getDb().select({ productId: schema.videos.productId }).from(schema.videos).where(eq(schema.videos.id, videoId));
  if (!video) return null;
  const [analysis] = await getDb()
    .select({ id: schema.videoAnalyses.id })
    .from(schema.videoAnalyses)
    .where(and(eq(schema.videoAnalyses.videoId, videoId), eq(schema.videoAnalyses.status, "done")))
    .orderBy(desc(schema.videoAnalyses.version))
    .limit(1);
  if (!analysis) return null;
  const [run] = await getDb()
    .select({ status: schema.videoPinterestRefs.status, scene: schema.videoPinterestRefs.scene, framePrompt: schema.videoPinterestRefs.framePrompt })
    .from(schema.videoPinterestRefs)
    .where(and(eq(schema.videoPinterestRefs.videoId, videoId), eq(schema.videoPinterestRefs.analysisId, analysis.id), eq(schema.videoPinterestRefs.tramo, 0)));
  const scene = run?.scene as { effectVisible?: boolean; effectPrompt?: string; productHidden?: boolean } | null;
  if (run?.status !== "ready" || !run.framePrompt || !scene?.effectVisible || scene.productHidden || !scene.effectPrompt) return null;
  const [photo] = await getDb()
    .select({ id: schema.productPhotos.id })
    .from(schema.productPhotos)
    .where(and(eq(schema.productPhotos.productId, video.productId), eq(schema.productPhotos.role, "funcionamiento")))
    .orderBy(asc(schema.productPhotos.id))
    .limit(1);
  if (!photo) return null;
  const prompt = scene.effectPrompt.trim().startsWith(EFFECT_PROMPT_START) ? scene.effectPrompt.trim() : `${EFFECT_PROMPT_START} ${scene.effectPrompt.trim()}`;
  return { prompt, workingPhotoId: photo.id };
}

/** ¿Se espera un paso del efecto para la imagen de este vídeo? (Para presupuestar el lote.) */
export async function expectsEffectPass(videoId: number): Promise<boolean> {
  return (await effectPassInfo(videoId)) !== null;
}

type Generation = typeof schema.generations.$inferSelect;

async function frameRounds(videoId: number): Promise<Generation[]> {
  return getDb()
    .select()
    .from(schema.generations)
    .where(and(eq(schema.generations.videoId, videoId), eq(schema.generations.kind, "frame")))
    .orderBy(asc(schema.generations.round));
}

/** El primer resultado bueno de una ronda: su trabajo de Higgsfield (vale como referencia) y su dirección. */
async function firstResult(generationId: number): Promise<{ jobId: string; url: string | null } | null> {
  const [row] = await getDb()
    .select({ jobId: schema.generationResults.jobId, url: schema.generationResults.url })
    .from(schema.generationResults)
    .where(and(eq(schema.generationResults.generationId, generationId), eq(schema.generationResults.ok, true)))
    .orderBy(asc(schema.generationResults.index))
    .limit(1);
  return row ?? null;
}

/**
 * Si la siguiente ronda de imagen del vídeo es un paso del efecto: el intento y la imagen principal
 * de la que parte (la ronda rechazada con «… (1)»). `null` si toca una ronda normal.
 */
export async function pendingEffectPass(videoId: number): Promise<{ attempt: number; baseJobId: string } | null> {
  const rounds = await frameRounds(videoId);
  const last = rounds.at(-1);
  const match = last?.rejectReason ? EFFECT_REASON_RE.exec(last.rejectReason) : null;
  if (!last || !match) return null;
  const base = [...rounds].reverse().find((round) => round.rejectReason === EFFECT_REASON(1));
  const result = base ? await firstResult(base.id) : null;
  return result ? { attempt: Number(match[1]), baseJobId: result.jobId } : null;
}

/** La petición del paso del efecto: la imagen principal y la foto de funcionamiento, con el prompt corto. */
export async function buildEffectRequest(
  user: AuthUser,
  videoId: number,
  pending: { attempt: number; baseJobId: string },
  deps: GenDeps,
): Promise<{ prompt: string; medias: HfMediaRef[] } | null> {
  const info = await effectPassInfo(videoId);
  if (!info) return null;
  const photo = await readProductPhoto(user, info.workingPhotoId);
  const working = await ensureMedia(user.id, { bytes: photo.data, filename: `funcionamiento-${info.workingPhotoId}.jpg`, contentType: photo.mime, type: "image" }, deps);
  const retry =
    pending.attempt > 1
      ? " The previous attempt kept the old shape: the projected effect must now match image 2 unmistakably, in outline, structure and colour."
      : "";
  return {
    prompt: `${info.prompt}${retry}`,
    medias: [
      { role: "image_references", value: pending.baseJobId },
      { role: "image_references", value: working },
    ],
  };
}

/**
 * Tras guardar los resultados de una ronda de imagen (trabajo de finalizar): si era la imagen
 * principal y hace falta el paso del efecto, la pasa a «paso del efecto (1)» (las dos partes son un
 * solo intento). El resultado del paso del efecto se le enseña al dueño tal cual: nada de comprobarlo
 * y repetirlo solo (orden de Emmanuel, 29/11/2026). Nunca lanza: si algo falla, la candidata se queda.
 */
export async function afterFrameDone(generationId: number): Promise<void> {
  try {
    const [generation] = await getDb().select().from(schema.generations).where(eq(schema.generations.id, generationId));
    if (!generation || generation.kind !== "frame" || generation.status !== "done" || generation.rejectReason) return;
    const [video] = await getDb().select().from(schema.videos).where(eq(schema.videos.id, generation.videoId));
    if (!video || video.approvedFrameResultId !== null) return;
    if (!(await effectPassInfo(video.id))) return;
    const owner = await getActiveUser(video.createdBy);
    if (!owner) return;
    const { rejectFrame } = await import("@/server/videos/frame");
    const prompt = String((generation.request as { prompt?: unknown }).prompt ?? "");
    if (!prompt.startsWith(EFFECT_PROMPT_START)) {
      // La imagen principal: ahora el paso del efecto.
      await rejectFrame(owner, video.id, EFFECT_REASON(1));
      console.log(`[imagen] Vídeo ${video.id}: imagen principal hecha; se pide el paso del efecto.`);
    }
  } catch (error) {
    console.error(`[imagen] Paso del efecto tras la generación ${generationId}:`, error);
  }
}
