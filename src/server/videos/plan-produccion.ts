import { resolveClipModel, SEEDANCE } from "@/lib/clip-models";
import type { AuthUser } from "@/server/auth";
import { HttpError } from "@/server/http";
import { productionPlanOf, type ProductionPlan } from "@/server/videos/tomas";
import { getVideoFor, latestDoneAnalysis, requireVideoOwner } from "@/server/videos/videos";

/**
 * El plan de producción de un vídeo ANTES de gastar (orden de Emmanuel, 29/11/2026, vídeos 143 y 144): qué tramo de la
 * referencia se replica y con qué modelo, qué tomas se generan con Seedance 2.5 sin calcular precios. Solo lee
 * el último desglose; nunca genera nada ni consulta a Higgsfield.
 */
export type ProductionBudget = ProductionPlan;

const NO_ANALYSIS = "Todavía no hay desglose: el plan sale del desglose.";

export async function productionPlan(user: AuthUser, videoId: number): Promise<ProductionBudget> {
  const video = await getVideoFor(user, videoId);
  requireVideoOwner(user, video);
  const done = await latestDoneAnalysis(video);
  if (!done) throw new HttpError(409, NO_ANALYSIS);
  const model = video.kind === "desde_cero" ? SEEDANCE : resolveClipModel(video.clipModel, video.segmentDurationMs);
  const plan = productionPlanOf(video, done.result as Record<string, unknown> | null, model);
  return plan;
}
