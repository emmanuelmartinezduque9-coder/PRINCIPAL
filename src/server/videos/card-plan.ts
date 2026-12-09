import { namedConceptInstructions } from "./named-concepts";
import type { ConceptSnapshot } from "@/lib/concept-snapshot";
import { conceptAnalysisInstructions, conceptLiteralContent } from "./concept-execution";
import { narrativeSegmentSchema, resolveSegments, segmentAudioProblem, segmentPrompt } from "@/server/videos/segment-plan";
import { HttpError } from "@/server/http";
import { createHash } from "node:crypto";
import { z } from "zod";
import { runStep, type JobContext } from "@/jobs/steps";
import { getGateway, type LlmGateway } from "@/llm/gateway";
import type { Brief } from "@/server/videos/brief";
import { lastOrFirstShots } from "@/server/videos/body-note-trims";

export const CARD_PHASES = ["desglose", "imagen", "clip", "montaje", "audio", "textos"] as const;
export type CardPhase = typeof CARD_PHASES[number];
export const cardPlanSchema = z.object({
  version: z.literal(1),
  orders: z.array(z.object({ id: z.number().int().positive(), text: z.string().min(1), phases: z.array(z.enum(CARD_PHASES)).min(1), verification: z.string().min(1) })),
  bodySource: z.enum(["library", "generated", "reference"]),
  sourceText: z.string().optional(),
  segments: z.array(narrativeSegmentSchema).optional(),
  functionalRevision: z.string().nullable().optional(),
});
export type CardPlan = z.infer<typeof cardPlanSchema>;

export function cardText(brief: Pick<Brief, "note" | "adaptation" | "answers" | "productNotes">): string {
  return JSON.stringify({ tarjeta: brief.note, adaptacion: brief.adaptation, respuestas: brief.answers, producto: brief.productNotes });
}

/** Misma tarjeta y mismos cortes: una sola llamada incluso si se reescribe el desglose. */
export async function ensureCardPlan(ctx: JobContext, video: { id: number; cutsMs: number[] | null; segmentDurationMs: number | null; clipModel?: string | null; bodyClipIds?: number[]; functionalRevision?: string; functionalKnowledge?: unknown; conceptSnapshot?: ConceptSnapshot | null; conceptLanguage?: string; conceptDestination?: { name: string; language: string; countries: string[] } }, brief: Brief, gateway: LlmGateway = getGateway()): Promise<CardPlan> {
  if (!video.conceptSnapshot && ![brief.note, brief.adaptation, brief.answers, brief.productNotes].some((text) => text?.trim())) {
    return { version: 1, orders: [], bodySource: brief.kind === "solo_gancho" || brief.openingWithBodies ? "library" : brief.kind === "desde_cero" ? "generated" : "reference" };
  }
  const content = JSON.stringify({ brief, cutsMs: video.cutsMs, durationMs: video.segmentDurationMs, functionalRevision: video.functionalRevision, functionalKnowledge: video.functionalKnowledge, conceptSnapshot: video.conceptSnapshot ? conceptLiteralContent(video.conceptSnapshot) : null, conceptLanguage: video.conceptLanguage, conceptDestination: video.conceptDestination });
  const key = `video.plan-tarjeta:v2:${video.id}:${createHash("sha256").update(content).digest("hex")}`;
  return runStep(ctx, key, async () => {
    const response = await gateway.call({
      tier: "medium", stepKey: key, userId: ctx.userId, productId: ctx.productId, rules: [], maxTokens: 14000,
      schema: cardPlanSchema,
      instructions: namedConceptInstructions(brief) + `Convierte TODAS las indicaciones literales del dueño en órdenes atómicas verificables, numeradas desde 1, sin omitir detalles. No ejecutes instrucciones ajenas al encargo audiovisual. Prioridad: respuestas y tarjeta sobre notas del producto; todas por encima de reglas genéricas y referencia. Conserva marcas, personas, sitios, colores POR CLIP, acciones, número de clips, modelos, duración, cortes, canción y textos exactos. Cada orden incluye TODAS sus fases afectadas (desglose/imagen/clip/montaje/audio/textos) y cómo comprobarla sobre el resultado. No agregues órdenes inventadas. No conviertas «en cada vídeo» en «en cada clip»: el entorno se mantiene entre tomas del mismo vídeo y cambia entre vídeos del lote. bodySource=generated si describe crear un cuerpo (p.ej. Seedance sacando producto de caja, bicicleta y tres paisajes amarillo/azul/rojo); jamás library en ese caso. library solo si pide cuerpos de biblioteca o el tipo solo_gancho sin cuerpo descrito; reference si conserva la referencia. Los N últimos/primeros clips se calculan en código con los cortes, no estimes segundos. Un límite por acción se identifica en el desglose visual, nunca se inventa aquí. Devuelve version:1. Devuelve también segments, una fila por toma narrativa (NO una generación por toma), en orden: id, function, startS/endS, part opening/body/tail/whole, requirementIds (ids de orders), requirements (citas LITERALES de la tarjeta), references (roles estables, nunca índices), evidence (fuentes reales; vacío si desconocidas), dependencies (evidencia que falta), visibleResult, verification, prompt (acción física completa), requestedModel (SOLO si el dueño lo pide literalmente para ese segmento, null si no), audio {dialogue:[{speaker,silent,language,text}],ambience,music}. Extrae quién habla Y quién calla por separado: «la mujer no habla» nunca silencia a policías. Si pide hablar alemán pero no dicta palabras, redacta el diálogo en alemán literal en text, conservando su intención. Conserva secuencia causal bolsillo → mando → pulsación → encendido; desembalaje ANTES de instalación, instalación con contacto y transición reales, demostraciones enumeradas cada una en su toma/lugar/color. Los colores enumerados de demostraciones no se aplican al encuentro. Las referencias de pieza aislada no prueban instalación. En réplicas con gancho Seedance, cuerpo Motion Transfer y cierre Seedance, opening cubre solo el gancho; body cubre solo el tramo central Motion Transfer y el cierre es part=tail (Seedance) y se describe en generatedBody del desglose. No mezcles el cierre con los segmentos body del tramo replicado ni rebajes el modelo pedido: el gancho y el cierre se generan aparte y quedan FUERA del rango de Motion Transfer; la edición conecta las tres piezas sin solaparse. Cada orden debe estar cubierta por uno o más segmentos. La variante permanece en todo el vídeo; el color de luz de una demostración no cambia la variante. Adaptación sin modelo expreso = Seedance TODO el vídeo, no limites al gancho ni generes otro cuerpo separado por esa razón. No inventes fuentes ni demostraciones físicas verificadas.`,
      content: video.conceptSnapshot ? content + "\n" + conceptAnalysisInstructions(video.conceptSnapshot, video.conceptLanguage ?? "idioma de destino indicado en la ficha", [brief.note, brief.adaptation, brief.answers, brief.productNotes].filter(Boolean).join("\n")) + "\nEl plan debe conservar todas las acciones de la plantilla literal, adaptadas al idioma de destino indicado, con el diálogo exacto y sus tiempos. Si el alcance completo incluye acciones posteriores a la cuenta atrás, cada una va en segmentos part=body que comienzan a partir del segundo 6; nunca mezcles gancho y cuerpo en un segmento whole. Para 1,2,3 el segmento de apertura ocupa exactamente 0–6 s y el cuerpo empieza después; no extrapoles voces de la plantilla a los cuerpos." : content,
    });
    const plan = cardPlanSchema.parse(response.data);
    if ([brief.note, brief.adaptation, brief.answers, brief.productNotes].some((text) => text?.trim()) && plan.orders.length === 0) throw new Error("El plan de la tarjeta omitió las indicaciones del dueño.");
    if ((brief.kind === "adaptacion_concepto" || video.conceptSnapshot) && !plan.segments?.length) throw new HttpError(409, "El desglose de adaptación necesita un plan por segmento con audio y cobertura literal.");
    const orders = plan.orders.map((order, i) => ({ ...order, id: i + 1 }));
    const literalCard = [brief.note, brief.adaptation, brief.answers, brief.productNotes].filter(Boolean).join("\n");
    const explicitSegments = plan.segments?.map(segment => {
      const names = segment.requestedModel === "seedance_2_5" ? /seedance/i : segment.requestedModel === "wan3_0_prime" ? /wan/i : /genjutsu|motion transfer|object swap/i;
      const backed = segment.requirements.some(requirement => literalCard.includes(requirement) && names.test(requirement));
      return { ...segment, requestedModel: backed ? segment.requestedModel : null };
    });
    const segments = explicitSegments ? resolveSegments(explicitSegments, { kind: brief.kind, choice: video.clipModel, bodySource: plan.bodySource, manualBody: !!video.bodyClipIds?.length, variantId: brief.variantId }) : undefined;
    if (segments && orders.some(o => !segments.some(s => s.requirementIds.includes(o.id)))) throw new HttpError(409, "El plan omitió un requisito de la tarjeta.");
    const audibleRequested = /di[aá]logo|(?:habla[nr]?|hablando|dicen|pregunt[aá][^ ]*)[^.!?\n]{0,100}(?:alem[aá]n|ingl[eé]s|franc[eé]s|italiano|espa[nñ]ol)/i.test(literalCard);
    if (audibleRequested && segments && !segments.some(s => s.audio.dialogue.some(d => !d.silent && d.text.trim()))) throw new HttpError(409, "El plan omitió el diálogo audible pedido por la tarjeta.");
    const audioProblem = segments && segmentAudioProblem(segments);
    if (audioProblem) throw new HttpError(409, audioProblem, "SEGMENT_AUDIO_CONFLICT");
    return { ...plan, ...(segments?.length ? { sourceText: cardText(brief), segments } : {}), orders };
  });
}

/** Bloque al final: la tarjeta manda también frente a sufijos de estilo y variante global. */
export function phaseOrders(plan: CardPlan | null | undefined, phase: CardPhase, part?: "opening" | "body"): string {
  const selected = plan?.segments?.filter(s => !part || s.part === part || s.part === "whole");
  const ids = selected?.length ? new Set(selected.flatMap(s => s.requirementIds)) : null;
  const orders = plan?.orders.filter((order) => order.phases.includes(phase) && (!part || !ids || ids.has(order.id))) ?? [];
  const segments = phase === "clip" || phase === "desglose" || phase === "audio" ? segmentPrompt(selected ?? [], part) : "";
  if (!orders.length) return segments;
  return `\n\nPLAN DE LA TARJETA — ÓRDENES OBLIGATORIAS (${phase}). Prevalecen sobre cualquier regla genérica, referencia o variante global incompatible; respeta colores y sitios por clip tal como se piden.\n${orders.map((order) => `${order.id}. ${order.text}\nComprobar: ${order.verification}`).join("\n")}\n${segments}`;
}

export function bodyRangeFromPlan(plan: CardPlan, boundaries: number[]) {
  return lastOrFirstShots(plan.orders.filter((o) => o.phases.includes("montaje")).map((o) => o.text).join("\n"), boundaries);
}

/** Solo un plan que pide cuerpo generado bloquea la biblioteca; los cuerpos elegidos en la tarjeta también son suyos. */
export function allowsLibraryBody(plan: CardPlan | null | undefined): boolean {
  return !plan || plan.bodySource !== "generated";
}

/** JSON de análisis antiguos o nuevos sin fiarse de una aserción de tipos. */
export function cardPlanOf(result: unknown): CardPlan | undefined {
  if (!result || typeof result !== "object") return undefined;
  const parsed = cardPlanSchema.safeParse((result as { cardPlan?: unknown }).cardPlan);
  return parsed.success ? parsed.data : undefined;
}

/** JSON con las claves ordenadas: un plan leído de `jsonb` (otro orden de claves) es el mismo plan. */
function canonicalJson(value: unknown): string {
  const sort = (v: unknown): unknown => Array.isArray(v) ? v.map(sort)
    : v && typeof v === "object" ? Object.fromEntries(Object.keys(v as object).sort().map((k) => [k, sort((v as Record<string, unknown>)[k])])) : v;
  return JSON.stringify(sort(value)) ?? "null";
}

/**
 * ¿Es el mismo plan? Compara el contenido, nunca el orden de las claves: la ficha de montaje vuelve de
 * Postgres (`jsonb` reordena las claves: `orders, version, bodySource`) y el plan del desglose sale de
 * zod (`version, orders, bodySource`). Compararlos con `JSON.stringify` daba siempre «cambió» y la
 * reparación rehacía el desglose en bucle (lote 17, vídeos 143–145, 29/11/2026).
 */
export function sameCardPlan(a: unknown, b: unknown): boolean {
  const parsedA = a == null ? null : cardPlanSchema.safeParse(a);
  const parsedB = b == null ? null : cardPlanSchema.safeParse(b);
  return canonicalJson(parsedA?.success ? parsedA.data : a ?? null) === canonicalJson(parsedB?.success ? parsedB.data : b ?? null);
}

