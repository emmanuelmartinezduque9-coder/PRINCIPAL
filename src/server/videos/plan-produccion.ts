import { resolveClipModel, SEEDANCE } from "@/lib/clip-models";
import type { AuthUser } from "@/server/auth";
import { HttpError } from "@/server/http";
import { estimateClipCredits } from "@/server/videos/clip";
import { upscaleEstimate } from "@/server/videos/generations";
import { productionPlanOf, type ProductionPlan } from "@/server/videos/tomas";
import { getVideoFor, latestDoneAnalysis, requireVideoOwner } from "@/server/videos/videos";

/**
 * El plan de producción de un vídeo ANTES de gastar (orden de Emmanuel, 29/11/2026, vídeos 143 y 144): qué tramo de la
 * referencia se replica y con qué modelo, qué tomas se generan con Seedance 2.5 y cuánto se prevé que cueste. Solo lee
 * el último desglose y pide presupuestos (que no gastan); nunca genera nada.
 */
export interface ProductionBudget extends ProductionPlan {
  /** Créditos previstos: el tramo replicado (y su Topaz) y cada toma generada (y su Topaz). */
  credits: { replicated: number; generated: number[]; total: number };
  /** Lo que costaría replicar la referencia entera, para comparar. */
  wholeReplicaCredits: number;
}

const NO_ANALYSIS = "Todavía no hay desglose: el plan sale del desglose.";

export async function productionPlan(user: AuthUser, videoId: number): Promise<ProductionBudget> {
  const video = await getVideoFor(user, videoId);
  requireVideoOwner(user, video);
  const done = await latestDoneAnalysis(video);
  if (!done) throw new HttpError(409, NO_ANALYSIS);
  const model = video.kind === "desde_cero" ? SEEDANCE : resolveClipModel(video.clipModel, video.segmentDurationMs);
  const plan = productionPlanOf(video, done.result as Record<string, unknown> | null, model);
  const segmentMs = video.segmentDurationMs ?? 0;
  const whole = plan.replicated ? await estimateClipCredits(user, video) : 0;
  const replicated = plan.replicated
    ? Math.ceil((whole * plan.replicated.toS * 1000) / Math.max(1, segmentMs)) + upscaleEstimate(Math.round(plan.replicated.toS))
    : 0;
  const generated: number[] = [];
  for (const shot of plan.generated) {
    const clip = await estimateClipCredits(user, { ...video, clipModel: SEEDANCE, segmentDurationMs: shot.clipSeconds * 1000 });
    generated.push(clip + upscaleEstimate(shot.clipSeconds));
  }
  return {
    ...plan,
    credits: { replicated, generated, total: replicated + generated.reduce((a, b) => a + b, 0) },
    wholeReplicaCredits: plan.replicated ? whole + upscaleEstimate(Math.round(segmentMs / 1000)) : 0,
  };
}
