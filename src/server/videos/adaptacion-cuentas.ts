import { porTomas } from "@/lib/video-por-tomas";
import { createHash } from "node:crypto";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { getDb, schema } from "@/db/client";
import type { AuthUser } from "@/server/auth";
import { HttpError } from "@/server/http";
import { getProductFor, listProductsFor, productDisplayName, productPhotosWithRoles, type Product } from "@/server/products";
import { listProductPhotos } from "@/server/photos";
import { defaultVariant, implicitVariant } from "@/server/videos/manifest";
import { getVariantFor, listVariants } from "@/server/variants";
import { multiShotsOf } from "@/server/videos/tomas";
import { getVideoFor, type Video } from "@/server/videos/videos";

export const ADAPTATION_OPERATIONS = ["misma_cuenta_otro_mercado", "otra_variante", "otro_producto", "idea_nueva"] as const;
export type AdaptationOperation = typeof ADAPTATION_OPERATIONS[number];
type Request = Record<string, unknown>;
export interface AdaptationResult {
  id: number; generationId: number; jobId: string; url: string | null; request: Request;
}
export interface AdaptationTramo {
  kind: string; index: number; generationId: number; resultId: number;
  prompt: string; promptSha256: string; model: string; params: Request; request: Request;
  frame: AdaptationResult | null; clip: AdaptationResult; topaz: AdaptationResult | null;
  /** El mismo resultado puede ocupar varias posiciones: no se elimina esa reutilización. */
  reused: boolean;
  scene?: Record<string, unknown>;
}
export interface AdaptationSnapshot {
  /** Solo las nuevas selecciones de planos; ausente en instantáneas anteriores. */
  shots?: import("@/lib/adaptation-shots").AdaptationShot[];
  sourceEdit?: { id: number; version: number; durationMs: number; storageKey: string | null };
  sourceVideo: Video;
  sourceVariantId: number | null;
  sourceProduct: Pick<Product, "id" | "name" | "summary" | "instagramAccount" | "facebookAccount" | "language" | "countries">;
  analysis: { id: number; result: Record<string, unknown> };
  frame: AdaptationResult | null; clip: AdaptationResult | null; topaz: AdaptationResult | null;
  editRun: { id: number; spec: unknown } | null;
  songId: number | null; bodyClipIds: number[]; tramos: AdaptationTramo[];
  createdAt: string; snapshotSha256: string;
}
export interface AdaptedFrom {
  shots?: import("@/lib/adaptation-shots").AdaptationShot[];
  sourceVideoId: number; sourceProductId: number; sourceVariantId: number | null;
  operation: AdaptationOperation; tramos: Array<Pick<AdaptationTramo, "kind" | "generationId" | "resultId" | "promptSha256" | "model" | "params">>;
  analysisId: number; frameResultId: number | null; clipResultId: number | null;
  editRunId: number | null; songId: number | null; bodyClipIds: number[];
  snapshotSha256: string; createdAt: string;
  targetPhotos: { articlePhotoIds: number[]; packagingPhotoId: number | null; workingPhotoIds: number[] };
}

/** Orden estable independiente del orden de las claves al leer jsonb. */
export function adaptationSha256(value: unknown): string {
  const canonical = (v: unknown): unknown => Array.isArray(v) ? v.map(canonical) : v && typeof v === "object" && !(v instanceof Date)
    ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b)).map(([k, x]) => [k, canonical(x)])) : v;
  return createHash("sha256").update(typeof value === "string" ? value : JSON.stringify(canonical(value))).digest("hex");
}

export function operacionDeAdaptacion(
  source: { productId: number; variantId?: number | null },
  target: { productId: number; variantId?: number | null; operation?: unknown; ideaNueva?: boolean },
): AdaptationOperation {
  if (target.operation !== undefined && !ADAPTATION_OPERATIONS.includes(target.operation as AdaptationOperation)) throw new HttpError(400, "Operación de adaptación no válida.");
  if (target.operation) return target.operation as AdaptationOperation;
  if (target.ideaNueva === true) return "idea_nueva";
  return source.productId !== target.productId ? "otro_producto" : (source.variantId ?? null) !== (target.variantId ?? null) ? "otra_variante" : "misma_cuenta_otro_mercado";
}

/** Comparte la misma resolución entre el selector y la captura de procedencia. */
async function adaptationClips(video: Video) {
  const db = getDb();
  const rows = await db.select({ result: schema.generationResults, generation: schema.generations }).from(schema.generationResults)
    .innerJoin(schema.generations, eq(schema.generations.id, schema.generationResults.generationId))
    .where(and(eq(schema.generations.videoId, video.id), eq(schema.generations.status, "done"), eq(schema.generationResults.ok, true)))
    .orderBy(desc(schema.generations.id), desc(schema.generationResults.id));
  const usable = rows.filter((r) => r.generation.rejectReason === null);
  type Row = typeof rows[number];
  const resultOf = (row: Row): AdaptationResult => ({ id: row.result.id, generationId: row.generation.id, jobId: row.result.jobId, url: row.result.url, request: row.generation.request as Request });
  const approved = (id: number | null | undefined) => {
    const row = usable.find((r) => r.result.id === id);
    return row ? resultOf(row) : null;
  };
  const resolve = (row: Row | undefined) => {
    let current = row;
    const seen = new Set<number>();
    const topaz = current && /^upscale(?::\d+)?$/.test(current.generation.kind) ? resultOf(current) : null;
    while (current && /^upscale(?::\d+)?$/.test(current.generation.kind)) {
      if (seen.has(current.result.id)) return null;
      seen.add(current.result.id);
      const jobId = (current.generation.request as { medias?: Array<{ value?: string }> })?.medias?.[0]?.value;
      current = usable.find((r) => r.result.jobId === jobId);
    }
    return current && /^clip(?::[1-9]\d*)?$/.test(current.generation.kind) ? { clip: resultOf(current), topaz } : null;
  };
  const [editRun] = await db.select({ id: schema.editRuns.id, spec: schema.editRuns.spec }).from(schema.editRuns)
    .where(and(eq(schema.editRuns.videoId, video.id), eq(schema.editRuns.status, "done"))).orderBy(desc(schema.editRuns.id)).limit(1);
  const chosen = new Map<string, NonNullable<ReturnType<typeof resolve>>>();
  const add = (kind: string, row: Row | undefined) => {
    const resolved = resolve(row);
    if (!chosen.has(kind) && resolved) {
      // Conserva también el Topaz asociado cuando la aprobación señala al clip original.
      const upscale = usable.find((r) => /^upscale(?::\d+)?$/.test(r.generation.kind)
        && (r.generation.request as { medias?: Array<{ value?: string }> })?.medias?.[0]?.value === resolved.clip.jobId);
      chosen.set(kind, { ...resolved, topaz: resolved.topaz ?? (upscale ? resultOf(upscale) : null) });
    }
  };
  for (const [kind, id] of [["clip", video.approvedClipResultId], ...Object.entries(video.tramoApprovals)] as Array<[string, number | null]>) {
    if (/^clip(?::[1-9]\d*)?$/.test(kind)) add(kind, usable.find((r) => r.result.id === id));
  }
  const spec = editRun?.spec as { clips?: Array<{ role?: string; bodyId?: number; jobId?: string; parts?: Array<{ jobId?: string }> }> } | undefined;
  for (const item of spec?.clips ?? []) {
    if (item.bodyId != null) continue;
    for (const [index, part] of (item.parts?.length ? item.parts : [item]).entries()) {
      const row = usable.find((r) => r.result.jobId === part.jobId);
      const resolved = resolve(row);
      if (!resolved) continue;
      const kind = item.parts?.length ? (index === 0 ? "clip" : `clip:${index}`)
        : item.role === "hook" ? "clip" : usable.find((r) => r.result.id === resolved.clip.id)!.generation.kind;
      add(kind, row);
    }
  }
  for (const row of usable) if (/^clip(?::[1-9]\d*)?$/.test(row.generation.kind)) add(row.generation.kind, row);
  return { approved, chosen, editRun };
}

export async function adaptationSource(user: AuthUser, sourceVideoId: number, selected?: unknown): Promise<AdaptationSnapshot> {
  const sourceVideo = await getVideoFor(user, sourceVideoId);
  const sourceProduct = await getProductFor(user, sourceVideo.productId);
  if (sourceVideo.referenceStatus !== "ready" || !sourceVideo.referenceMediaId) throw new HttpError(409, "La referencia del origen aún no está preparada.");
  const db = getDb();
  const [analysis] = await db.select().from(schema.videoAnalyses).where(and(eq(schema.videoAnalyses.videoId, sourceVideo.id), eq(schema.videoAnalyses.status, "done"))).orderBy(desc(schema.videoAnalyses.version)).limit(1);
  if (!analysis?.result) throw new HttpError(409, "El origen necesita un desglose terminado.");
  const { approved, chosen, editRun } = await adaptationClips(sourceVideo);
  const frame = approved(sourceVideo.approvedFrameResultId);
  const clip = chosen.get("clip")?.clip ?? chosen.values().next().value?.clip ?? null;
  if (!frame || !clip) throw new HttpError(409, "Elige un origen con imagen aprobada y clip disponible.");
  const approvals: Array<[string, number]> = [...chosen].map(([kind, value]) => [kind, value.clip.id]);
  // El mismo plan que usa el ejecutor y splicePlan: normaliza cortes/duración y no confunde
  // cada sitio crudo con una toma generada. El prompt sigue siendo el request enviado.
  const plan = multiShotsOf(sourceVideo.kind, analysis.result as Record<string, unknown>, sourceVideo.segmentDurationMs, sourceVideo);
  const narrative = porTomas(sourceVideo.kind) && chosen.has("clip") && approvals.length === 1 ? plan : null;
  if (narrative && !narrative[0]?.historia && narrative.length > 1) for (let index = 1; index < narrative.length; index += 1) {
    chosen.set(`clip:${index}`, chosen.get("clip")!);
    approvals.push([`clip:${index}`, clip.id]);
  }
  approvals.sort(([a], [b]) => Number(a.split(":")[1] ?? 0) - Number(b.split(":")[1] ?? 0));
  if (selected !== undefined && (!Array.isArray(selected) || !selected.length || !selected.every((x) => typeof x === "string" && approvals.some(([kind]) => kind === x)) || new Set(selected).size !== selected.length)) throw new HttpError(400, "Elige tramos existentes del origen.");
  const tramos = approvals.filter(([kind]) => selected === undefined || (selected as string[]).includes(kind)).map(([kind, id]): AdaptationTramo => {
    const resolved = chosen.get(kind);
    const chosenClip = resolved?.clip;
    if (!chosenClip) throw new HttpError(409, `No se encuentra el resultado aprobado de ${kind}.`);
    const prompt = chosenClip.request.prompt;
    if (typeof prompt !== "string" || !prompt.trim()) throw new HttpError(409, `Falta el prompt real enviado de ${kind}; no se adapta a ciegas.`);
    const { prompt: _prompt, model, ...params } = chosenClip.request;
    void _prompt;
    const index = Number(kind.split(":")[1] ?? 0);
    const escena = plan?.[index]?.historia ? plan[index].sceneIndex ?? 0 : index;
    return { kind, index, generationId: chosenClip.generationId, resultId: id, prompt, promptSha256: adaptationSha256(prompt), model: String(model ?? sourceVideo.clipModel), params, request: chosenClip.request,
      frame: escena === 0 ? frame : approved(sourceVideo.tramoApprovals[`frame:${escena}`]) ?? frame,
      clip: chosenClip, topaz: resolved!.topaz, reused: approvals.some(([other, result]) => other !== kind && result === id), ...((plan?.[index] ?? (analysis.result as { places?: Record<string, unknown>[] }).places?.[index]) ? { scene: { ...(plan?.[index] ?? (analysis.result as { places?: Record<string, unknown>[] }).places![index]) } } : {}) };
  });
  const sourceVariantId = sourceVideo.variantId ?? implicitVariant(await listVariants(user, sourceVideo.productId), typeof frame.request.variantId === "number" ? frame.request.variantId : null)?.id ?? null;
  const snapshot = JSON.parse(JSON.stringify({ sourceVideo, sourceVariantId, sourceProduct: { id: sourceProduct.id, name: sourceProduct.name, summary: sourceProduct.summary, instagramAccount: sourceProduct.instagramAccount, facebookAccount: sourceProduct.facebookAccount, language: sourceProduct.language, countries: sourceProduct.countries }, analysis: { id: analysis.id, result: analysis.result }, frame: tramos[0]?.frame ?? frame, clip: tramos[0]?.clip ?? clip, topaz: tramos[0]?.topaz ?? null, editRun: editRun ?? null, songId: sourceVideo.songId, bodyClipIds: sourceVideo.bodyClipIds, tramos, createdAt: new Date().toISOString() })) as Omit<AdaptationSnapshot, "snapshotSha256">;
  const { createdAt: _createdAt, ...version } = snapshot;
  void _createdAt;
  return { ...snapshot, snapshotSha256: adaptationSha256(version) };
}

export async function getAdaptationSnapshot(videoId: number): Promise<AdaptationSnapshot | null> {
  const [row] = await getDb().select({ snapshot: schema.videoAdaptationSources.snapshot }).from(schema.videoAdaptationSources).where(eq(schema.videoAdaptationSources.videoId, videoId));
  return row?.snapshot ?? null;
}

/** Resuelve archivos concretos antes de preparar prompts; una variante nunca cae a fotos genéricas. */
export async function resolveAdaptationProductPhotos(user: AuthUser, productId: number, variantId: number | null) {
  const photos = await listProductPhotos(user, productId);
  const variant = variantId === null ? defaultVariant(await listVariants(user, productId), photos, null) : await getVariantFor(user, productId, variantId);
  const rolePhotos = variant ? [] : await productPhotosWithRoles(productId, ["articulo", "embalaje", "funcionamiento"], 80);
  const articlePhotoIds = variant ? variant.articlePhotoIds : rolePhotos.filter((p) => p.role === "articulo").slice(0, 4).map((p) => p.id);
  const packagingPhotoId = variant ? variant.packagingPhotoId : rolePhotos.find((p) => p.role === "embalaje")?.id ?? null;
  if (!articlePhotoIds.length) throw new HttpError(409, "Falta la foto del artículo exacto de destino.");
  // El esquema vigente no vincula las fotos de funcionamiento a una variante. No se infiere que
  // una demostración de otro color/artículo sea de la variante seleccionada.
  const workingPhotoIds = variant ? [] : rolePhotos.filter((p) => p.role === "funcionamiento").map((p) => p.id);
  return { variantId: variant?.id ?? null, articlePhotoIds, packagingPhotoId, workingPhotoIds, photos: photos.filter((p) => articlePhotoIds.includes(p.id) || p.id === packagingPhotoId || workingPhotoIds.includes(p.id)) };
}

export function adaptationProvenance(source: AdaptationSnapshot, operation: AdaptationOperation, targetPhotos: AdaptedFrom["targetPhotos"]): AdaptedFrom {
  return { ...(source.shots ? { shots: source.shots } : {}), sourceVideoId: source.sourceVideo.id, sourceProductId: source.sourceVideo.productId, sourceVariantId: source.sourceVariantId, operation,
    tramos: source.tramos.map(({ kind, generationId, resultId, promptSha256, model, params }) => ({ kind, generationId, resultId, promptSha256, model, params })),
    analysisId: source.analysis.id, frameResultId: source.frame?.id ?? null, clipResultId: source.clip?.id ?? null, editRunId: source.editRun?.id ?? null,
    songId: source.songId, bodyClipIds: source.bodyClipIds, snapshotSha256: source.snapshotSha256, createdAt: source.createdAt, targetPhotos };
}

export async function listAdaptationVideos(user: AuthUser) {
  const products = await listProductsFor(user, "todos");
  if (!products.length) return [];
  const names = new Map(products.map((p) => [p.id, p.instagramAccount ?? p.facebookAccount ?? productDisplayName(p)]));
  const rows = await getDb().select().from(schema.videos).where(and(inArray(schema.videos.productId, products.map((p) => p.id)), eq(schema.videos.referenceStatus, "ready"), eq(schema.videos.editStatus, "hecho"),
    sql`exists (select 1 from video_analyses where video_analyses.video_id = ${schema.videos.id} and video_analyses.status = 'done')`)).orderBy(desc(schema.videos.updatedAt));
  const available = await Promise.all(rows.map(async (v) => {
    if (!v.approvedFrameResultId) return null;
    const resolved = await adaptationClips(v);
    return resolved.approved(v.approvedFrameResultId) && resolved.chosen.size ? v : null;
  }));
  return available.filter((v): v is Video => v !== null).map((v) => ({ id: v.id, productId: v.productId, account: names.get(v.productId)!, title: v.title, thumbnail: `/api/resultados/${v.approvedFrameResultId}/miniatura`, updatedAt: v.updatedAt, kind: v.kind, hookSeconds: v.hookSeconds, clipModel: v.clipModel, variantId: v.variantId }));
}

/** Entrada pública; reutiliza exactamente la validación y el ejecutor de los lotes existentes. */
export async function createAdaptationVideo(user: AuthUser, batchId: number, input: Omit<Parameters<typeof import("@/server/videos/batches").addVideoToBatch>[2], "adaptFrom"> & { sourceVideoId: number; tramos?: string[]; shots?: string[]; operation?: AdaptationOperation }) {
  const { addVideoToBatch } = await import("@/server/videos/batches");
  const { sourceVideoId, tramos, shots, operation, ...rest } = input;
  return addVideoToBatch(user, batchId, { ...rest, adaptFrom: sourceVideoId, adaptationTramos: tramos, adaptationShots: shots, adaptationOperation: operation });
}
