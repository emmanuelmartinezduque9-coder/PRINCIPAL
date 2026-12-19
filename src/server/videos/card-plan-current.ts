import { and, desc, eq, sql } from "drizzle-orm";
import { getDb, schema } from "@/db/client";
import type { LlmGateway } from "@/llm/gateway";
import { analysisStaleness, briefOf, type Brief } from "@/server/videos/brief";
import { cardPlanOf, cardText, ensureCardPlan, type CardPlan } from "@/server/videos/card-plan";
import { withProductNotes, type Video } from "@/server/videos/videos";
import { getActiveUser } from "@/server/auth";
import { getProductFor } from "@/server/products";
import { HttpError } from "@/server/http";

/** Lo que decide el plan: el texto de la tarjeta y, sin texto, el tipo (el cuerpo por defecto). */
const planInputs = (brief: Brief) => JSON.stringify({ text: cardText(brief), kind: brief.kind, openingWithBodies: brief.openingWithBodies ?? null });

/**
 * El plan vigente de la tarjeta de `video`, el mismo para la ficha de montaje y para su comprobación:
 *
 * - el del último desglose hecho si sus indicaciones siguen valiendo para el plan (un cambio de avatar,
 *   variante o modelo caduca el desglose pero no cambia el plan);
 * - si ese desglose es anterior al plan (no lo guardó), se calcula una vez (`ensureCardPlan` es un paso
 *   con clave: repetirlo no vuelve a llamar) y se guarda en el desglose; nunca se rehace el desglose;
 * - si cambió el texto de la tarjeta, el plan de las indicaciones actuales (también una sola llamada).
 *
 * `referenceChanged`: la referencia es otra (eso sí exige otro desglose). `null` sin desglose hecho.
 */
export async function currentCardPlan(video: Video, gateway?: LlmGateway): Promise<{ plan: CardPlan; referenceChanged: boolean } | null> {
  const [row] = await getDb().select().from(schema.videoAnalyses)
    .where(and(eq(schema.videoAnalyses.videoId, video.id), eq(schema.videoAnalyses.status, "done")))
    .orderBy(desc(schema.videoAnalyses.version)).limit(1);
  if (!row) return null;
  const withNotes = await withProductNotes(video);
  const stale = analysisStaleness(row, withNotes);
  const stored = cardPlanOf(row.result, video.seedanceConfirmed);
  const used = briefOf(row);
  const now = briefOf(withNotes);
  const sameInputs = planInputs(used) === planInputs(now);
  if (stored && (stale === null || stale === "reference" || sameInputs)) return { plan: stored, referenceChanged: stale === "reference" };
  const ctx = { jobName: "video.plan-tarjeta", userId: video.createdBy, productId: video.productId };
  const owner = video.conceptSnapshot ? await getActiveUser(video.createdBy) : null;
  if (video.conceptSnapshot && !owner) throw new HttpError(403, "La persona que encargó el vídeo ya no tiene acceso.");
  const product = owner ? await getProductFor(owner, video.productId) : null;
  // Mismo brief que el desglose cuando el plan no cambió: la clave coincide y no hay otra llamada.
  const plan = await ensureCardPlan(ctx, { ...video, ...(product ? { conceptLanguage: product.language, conceptDestination: { name: product.name, language: product.language, countries: product.countries } } : {}) }, sameInputs ? used : now, gateway);
  if (!stored && sameInputs && stale !== "reference") {
    // Desglose anterior al plan: se le añade el suyo para que imagen, clip y montaje usen el mismo.
    await getDb().update(schema.videoAnalyses)
      .set({ result: sql`coalesce(${schema.videoAnalyses.result}, '{}'::jsonb) || ${JSON.stringify({ cardPlan: plan })}::jsonb` })
      .where(and(eq(schema.videoAnalyses.id, row.id), sql`not (coalesce(${schema.videoAnalyses.result}, '{}'::jsonb) ? 'cardPlan')`));
  }
  return { plan, referenceChanged: stale === "reference" };
}
