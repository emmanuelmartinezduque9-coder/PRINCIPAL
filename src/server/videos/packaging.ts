import { and, desc, eq, isNull, or, sql } from "drizzle-orm";
import { getDb, schema } from "@/db/client";
import type { AuthUser } from "@/server/auth";
import { getProductFor, type ProductTx } from "@/server/products";
import { assignVariantPackaging, firstProductVariant, listVariants } from "@/server/variants";
import { listProductPhotos } from "@/server/photos";
import type { Video } from "@/server/videos/videos";

/** Cambiar las referencias invalida los prompts numerados anteriores, también al subir una foto. */
export async function packagingPhotosChanged(productId: number, variantId: number | null, photoId: number, db: ProductTx | ReturnType<typeof getDb> = getDb()) {
  if (variantId === null) return;
  const first = await firstProductVariant(productId, db);
  if (!first) return;
  const implicit = first?.id === variantId;
  const key = `sys:caja-aprobada:${variantId ?? 0}:${photoId}`;
  const answer = JSON.stringify([{ key, question: "Caja aprobada", answer: "Usa la foto de embalaje asignada a esta variante para sustituir las cajas de la referencia. Conserva el artículo exacto de sus fotos.", inBrief: true }]);
  const candidates = await db.select().from(schema.videos).where(and(
    eq(schema.videos.productId, productId), isNull(schema.videos.approvedFrameResultId),
    or(eq(schema.videos.variantId, variantId), ...(implicit ? [isNull(schema.videos.variantId)] : [])),
    sql`not exists (select 1 from jsonb_array_elements(coalesce(${schema.videos.ownerAnswers}, '[]'::jsonb)) a where a->>'key' = ${key})`,
  ));
  for (const video of candidates) {
    const [analysis] = await db.select({ result: schema.videoAnalyses.result }).from(schema.videoAnalyses)
      .where(and(eq(schema.videoAnalyses.videoId, video.id), eq(schema.videoAnalyses.status, "done")))
      .orderBy(desc(schema.videoAnalyses.version)).limit(1);
    if (!sceneShowsPackaging(analysis?.result)) continue;
    await db.update(schema.videos).set({ ownerAnswers: sql`coalesce(${schema.videos.ownerAnswers}, '[]'::jsonb) || ${answer}::jsonb`, updatedAt: new Date() })
      .where(eq(schema.videos.id, video.id));
  }
}

/** Solo describe lo observado en el desglose, no sus instrucciones genéricas sobre referencias. */
export function sceneShowsPackaging(result: unknown): boolean {
  if (!result || typeof result !== "object") return false;
  const analysis = result as { shots?: Array<{ seen?: string; action?: string }>; generatedBody?: Array<{ packagingVisible?: boolean }> };
  return Boolean(analysis.generatedBody?.some((s) => s.packagingVisible) || analysis.shots?.some((s) => /\b(caja\w*|embalaje\w*|envase\w*|paquete\w*|box(?:es)?|carton\w*|packaging|unboxing)\b/i.test(`${s.seen ?? ""} ${s.action ?? ""}`)));
}

export async function videoMissingPackaging(user: AuthUser, video: Video, result?: unknown) {
  const { latestDoneAnalysis, manifestRefsFor } = await import("@/server/videos/videos");
  if ((await getProductFor(user, video.productId)).kind === "cancion") return null;
  const analysis = result === undefined ? (await latestDoneAnalysis(video))?.result : result;
  if (!sceneShowsPackaging(analysis)) return null;
  const refs = await manifestRefsFor(user, video, { forAnalysis: true });
  if (!refs.variant) {
    // Producto sin variantes (MuffelGrün, 08/12/2026): sin caja guardada, la imagen se inventaba otra caja.
    // Con la escena mostrando cajas y ninguna foto de embalaje, se pregunta como con las variantes.
    if ((await listProductPhotos(user, video.productId)).some((photo) => photo.role === "embalaje")) return null;
    return { variantId: null, name: "del producto", text: "Falta la caja del producto: ¿la genero o subes una foto?" };
  }
  if (refs.variant.packagingPhotoId !== null) return null;
  const variants = await listVariants(user, video.productId);
  const variant = variants.find((v) => v.id === refs.variantId);
  // Orden del dueño (03/12/2026): «solamente tienes que usar las cajas de ensamble que ya existen». Si el
  // producto ya tiene una caja real, la variante sin caja propia usa esa caja: ni pregunta ni caja generada.
  const existing = (await listProductPhotos(user, video.productId)).find((photo) => photo.role === "embalaje");
  if (existing && variant) {
    await getDb().transaction((tx) => assignVariantPackaging(video.productId, variant.id, existing.id, tx));
    return null;
  }
  return { variantId: variant?.id ?? null, name: variant?.name ?? "del producto", text: `Falta la caja de la variante ${variant?.name ?? "del producto"}: ¿la genero o subes una foto?` };
}
