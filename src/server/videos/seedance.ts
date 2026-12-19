import { eq, sql } from "drizzle-orm";
import type { HiggsfieldPort, HfImageRequest, HfVideoRequest, HfSubmitResult } from "@/connectors/higgsfield/port";
import { getDb, schema } from "@/db/client";
import { SEEDANCE, SEEDANCE_QUESTION } from "@/lib/clip-models";

/** Única puerta de envío de vídeo, incluida la limpieza. Nunca confiar en el JSON del trabajo. */
export async function submitForVideo(port: HiggsfieldPort, videoId: number, userId: number, request: HfVideoRequest | HfImageRequest, imageCount?: number): Promise<HfSubmitResult> {
  if (request.model === SEEDANCE) {
    const videos = schema.videos;
    // En una réplica mixta el selector puede conservar Genjutsu para el cuerpo.
    // Solo vale un tramo pedido expresamente en el último desglose, nunca un modelo inferido.
    const [video] = await getDb().select({
      confirmed: videos.seedanceConfirmed,
      model: videos.clipModel,
      requested: sql<boolean>`(
        select result->'cardPlan'->'segments' @> '[{"requestedModel":"seedance_2_5"}]'::jsonb
        from video_analyses where video_id = ${videoId} and status = 'done'
        order by version desc limit 1
      )`,
    }).from(videos).where(eq(videos.id, videoId));
    const segment = video?.requested && "mode" in request && request.mode === "omni_reference";
    if (!video?.confirmed || (video.model !== SEEDANCE && !segment)) return { jobIds: [], rejected: [SEEDANCE_QUESTION] };
  }
  return imageCount === undefined ? port.submitVideo(userId, request as HfVideoRequest) : port.submitImages(userId, request as HfImageRequest, imageCount);
}
