/**
 * La foto que sube la persona manda (Emmanuel, 30/12/2026: «haz que corrija para que deje mi diseño como el bueno y sea
 * el que utilicen los videos. Y haz que también genere la versión apagada»).
 *
 * Caso real: RautenLicht. El alta dibujó mal la lámpara, la persona subió su diseño encendido y la app no hizo nada: lo
 * guardó como si fuera el producto apagado y dejó la caja con el diseño malo. Al subir una foto de artículo se mira una
 * vez y, si hace falta: el dibujo que hizo la app con otro diseño se aparta (no se borra), la caja que hizo la app con
 * ese diseño se rehace, y si la foto es del producto encendido y no hay apagada, se genera la apagada a partir de ella.
 * Solo se apartan cosas que hizo la app; nunca una foto que subió la persona.
 */
import { and, desc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema } from "@/db/client";
import { imagePart, textPart, type LlmContent } from "@/llm/content";
import { getGateway, type LlmGateway } from "@/llm/gateway";
import { getActiveUser } from "@/server/auth";
import { makeThumbnail } from "@/server/media/ffmpeg";
import { listProductPhotos, readProductPhoto } from "@/server/photos";
import { brandAssetsOf, cancelOffPhoto, redoGeneratedBox, requestOffPhoto } from "@/server/product-brand-assets";
import { getProductFor, setProductFacts } from "@/server/products";
import { listVariants } from "@/server/variants";
import { isWallLamp } from "@/server/videos/lampara-pared";
import { tryProductModes } from "@/server/videos/modos-producto";

export const PHOTO_REVIEW_JOB = "producto.foto-subida";
const MAX_OTHERS = 6;

const answerSchema = z.object({
  estado: z.enum(["apagado", "encendido", "no_se_distingue"]),
  otras: z.array(z.object({ numero: z.number().int(), mismoDiseno: z.boolean() })),
  motivo: z.string(),
});

const INSTRUCTIONS = `La persona acaba de subir la FOTO NUEVA de su producto: es el diseño bueno. Dices dos cosas.
1. «estado» de la FOTO NUEVA: «encendido» si el producto está funcionando y se ve su efecto (luz encendida, sombra o dibujo proyectado, vapor, resultado…); «apagado» si es el mismo producto en reposo; «no_se_distingue» si es un producto que no tiene dos estados distintos o la foto no lo deja claro. La luz de la habitación o un reflejo no son su efecto.
2. Para cada foto numerada, «mismoDiseno»: true si el producto que se ve en ella (o el dibujado en la caja) tiene el mismo diseño que el de la FOTO NUEVA: mismo contorno, mismo dibujo, mismas piezas y mismos colores del objeto. Que una esté encendida y la otra apagada, el ángulo o el fondo no cuentan como diferencia. Ante la duda, true.
El motivo, en una frase.`;

/** Mira la foto recién subida y pone orden. No hace nada mientras el alta sigue en marcha ni con variantes. */
export async function reviewUploadedPhoto(userId: number, productId: number, photoId: number, deps: { gateway?: LlmGateway } = {}): Promise<void> {
  const user = await getActiveUser(userId);
  if (!user) return;
  const product = await getProductFor(user, productId);
  if (product.kind === "cancion" || (await listVariants(user, productId)).length > 0) return;
  const [intake] = await getDb().select({ status: schema.productIntakes.status, mockupStatus: schema.productIntakes.mockupStatus, mockupPhotoId: schema.productIntakes.mockupPhotoId })
    .from(schema.productIntakes).where(eq(schema.productIntakes.productId, productId)).orderBy(desc(schema.productIntakes.id)).limit(1);
  // Las fotos que acompañan al alta son su referencia: las usa el propio alta.
  if (intake && (["trayendo", "analizando", "mockup"].includes(intake.status) || intake.mockupStatus === "enviado")) return;

  const photos = await listProductPhotos(user, productId);
  const uploaded = photos.find((photo) => photo.id === photoId);
  if (!uploaded || (uploaded.role !== "articulo" && uploaded.role !== "funcionamiento")) return;
  const assets = await brandAssetsOf(productId);
  const box = assets.find((row) => row.kind === "caja" && row.variantId === null && row.status === "hecho" && !row.packagingReview);
  const boxPhoto = photos.find((photo) => photo.id === box?.photoId && photo.role === "embalaje");
  const drawn = new Set([intake?.mockupPhotoId, assets.find((row) => row.kind === "apagado")?.photoId]);
  // Solo se compara lo que hizo la app: lo que subió la persona no se toca.
  const mockups = photos.filter((photo) => photo.id !== photoId && drawn.has(photo.id) && (photo.role === "articulo" || photo.role === "funcionamiento"));
  const others = [...mockups, ...(boxPhoto ? [boxPhoto] : [])].slice(0, MAX_OTHERS);

  const picture = async (id: number) => imagePart(await makeThumbnail((await readProductPhoto(user, id)).data, "image", 1024), "image/jpeg");
  const content: LlmContent = [textPart(`Producto: ${product.name}. ${product.summary}`), textPart("FOTO NUEVA"), await picture(photoId)];
  for (const [i, photo] of others.entries()) content.push(textPart(`Foto ${i + 1}${photo.id === boxPhoto?.id ? " (la caja)" : ""}`), await picture(photo.id));
  const { data } = await (deps.gateway ?? getGateway()).call({
    tier: "small", stepKey: `producto.foto-subida:${photoId}`, userId, productId, rules: [], instructions: INSTRUCTIONS, content, maxTokens: 2_000, schema: answerSchema,
  });
  const wrong = new Set(data!.otras.filter((other) => !other.mismoDiseno).map((other) => others[other.numero - 1]?.id));

  const wrongMockups = mockups.map((photo) => photo.id).filter((id) => wrong.has(id));
  if (wrongMockups.length) await getDb().update(schema.productPhotos).set({ role: "otro" }).where(and(inArray(schema.productPhotos.id, wrongMockups), eq(schema.productPhotos.productId, productId)));
  if (boxPhoto && wrong.has(boxPhoto.id)) await redoGeneratedBox(productId);

  const articles = photos.filter((photo) => photo.id !== photoId && photo.role === "articulo" && !wrongMockups.includes(photo.id));
  const lit = uploaded.role === "funcionamiento" || data!.estado === "encendido";
  if (lit && articles.length === 0 && product.physicalFacts?.workMode !== "normal") {
    if (!product.physicalFacts?.workMode) {
      const empty = { lengthCm: null, widthCm: null, heightCm: null, comparisonObject: null, mountingPoint: null, source: null };
      await setProductFacts(productId, { physicalFacts: { ...(product.physicalFacts ?? empty), workMode: isWallLamp(product) ? "lampara_pared" : "dos_modos" } });
    }
    await requestOffPhoto(productId);
  } else {
    if (!lit) await cancelOffPhoto(productId);
    await tryProductModes(userId, productId, deps);
  }
  console.log(`[foto] ${product.name}: foto ${photoId} ${data!.estado}; apartadas ${wrongMockups.join(", ") || "ninguna"}. ${data!.motivo}`);
}
