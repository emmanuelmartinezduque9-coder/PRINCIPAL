/**
 * Productos que se ven de dos maneras: apagados o en reposo, y encendidos o funcionando (orden de Emmanuel, 30/12/2026:
 * «corrígelo para que la aplicación sepa diferenciar cuando un producto está como en dos modos»).
 *
 * Caso real: WappenSchatten (producto 98). El alta guardó como «Artículo» la foto de la lámpara encendida, con su
 * sombra, junto a la de la lámpara apagada: la app creía que eran dos vistas de lo mismo. Aquí Claude mira las fotos de
 * artículo una vez y la encendida pasa a «Encendido / funcionando», que es el papel que ya usan la imagen, el clip y
 * «Desde cero». Nunca deja el producto sin foto de artículo ni toca un producto que ya tiene su foto encendida, y lo
 * que la persona cambie después a mano se queda como lo deje.
 */
import { and, asc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { getDb, getSetting, schema, setSetting } from "@/db/client";
import type { WorkMode } from "@/lib/product-physical-facts";
import { imagePart, textPart, type LlmContent } from "@/llm/content";
import { getGateway, type LlmGateway } from "@/llm/gateway";
import { getActiveUser } from "@/server/auth";
import { makeThumbnail } from "@/server/media/ffmpeg";
import { activeProducts, getProductFor, setProductFacts } from "@/server/products";
import { isWallLamp } from "@/server/videos/lampara-pared";

const MAX_PHOTOS = 8;

const answerSchema = z.object({
  fotos: z.array(z.object({
    numero: z.number().int(),
    estado: z.enum(["apagado", "encendido", "no_se_distingue"]),
  })),
  motivo: z.string(),
});

const INSTRUCTIONS = `Miras las fotos de UN producto y dices en qué estado sale en cada una.
- «encendido»: está funcionando y se ve su efecto (luz encendida, sombra o dibujo proyectado, vapor, espuma, resultado…).
- «apagado»: el mismo producto en reposo, sin su efecto.
- «no_se_distingue»: el producto no tiene dos estados que se vean distintos, o la foto no lo deja claro.
Un reflejo, el fondo del estudio o la luz de la habitación no son el efecto del producto. Otra vista, otro color o una persona usándolo sin efecto visible no es «encendido». Devuelve una entrada por foto, con su número, y el motivo en una frase.`;

/** Qué fotos pasan a «encendido»: solo si hay al menos una apagada, para no dejar el producto sin artículo. */
export function litPhotos(ids: number[], answer: z.infer<typeof answerSchema>): number[] {
  const state = new Map(answer.fotos.map((photo) => [ids[photo.numero - 1], photo.estado]));
  return ids.some((id) => state.get(id) === "apagado") ? ids.filter((id) => state.get(id) === "encendido") : [];
}

/** Separa la foto encendida de la apagada. `true` si cambió algo. Se mira una vez por cada juego de fotos. */
export async function ensureProductModes(userId: number, productId: number, deps: { gateway?: LlmGateway } = {}): Promise<boolean> {
  const { productPhotos, productVariants } = schema;
  const db = getDb();
  const user = await getActiveUser(userId);
  if (!user) return false;
  const product = await getProductFor(user, productId);
  if (product.kind === "cancion" || product.physicalFacts?.workMode === "normal") return false;
  const photos = await db.select({ id: productPhotos.id, role: productPhotos.role }).from(productPhotos)
    .where(and(eq(productPhotos.productId, productId), inArray(productPhotos.role, ["articulo", "funcionamiento"]))).orderBy(asc(productPhotos.id));
  if (photos.some((photo) => photo.role === "funcionamiento")) return false;
  const variants = await db.select({ ids: productVariants.articlePhotoIds }).from(productVariants).where(eq(productVariants.productId, productId));
  const taken = new Set(variants.flatMap((variant) => variant.ids.map(Number)));
  const ids = photos.map((photo) => photo.id).filter((id) => !taken.has(id)).slice(0, MAX_PHOTOS);
  if (ids.length < 2) return false;
  const key = `modos-producto:${productId}`;
  const seen = ids.join(",");
  if ((await getSetting<string>(key)) === seen) return false;

  const rows = await db.select({ id: productPhotos.id, data: productPhotos.data }).from(productPhotos).where(inArray(productPhotos.id, ids));
  const data = new Map(rows.map((row) => [row.id, Buffer.from(row.data)]));
  const content: LlmContent = [textPart(`Producto: ${product.name}. ${product.summary}`)];
  for (const [i, id] of ids.entries()) content.push(textPart(`Foto ${i + 1}`), imagePart(await makeThumbnail(data.get(id)!, "image", 768), "image/jpeg"));
  const result = await (deps.gateway ?? getGateway()).call({
    tier: "small", stepKey: `producto.modos:${productId}:${seen}`, userId, productId, rules: [], instructions: INSTRUCTIONS, content, maxTokens: 2_000, schema: answerSchema,
  });
  const lit = litPhotos(ids, result.data!);
  if (lit.length) {
    // Solo las que siguen como artículo: si la persona las cambió entretanto, manda lo suyo.
    await db.update(productPhotos).set({ role: "funcionamiento" }).where(and(inArray(productPhotos.id, lit), eq(productPhotos.role, "articulo")));
    if (!product.physicalFacts?.workMode) {
      const workMode: WorkMode = isWallLamp(product) ? "lampara_pared" : "dos_modos";
      const empty = { lengthCm: null, widthCm: null, heightCm: null, comparisonObject: null, mountingPoint: null, source: null };
      await setProductFacts(productId, { physicalFacts: { ...(product.physicalFacts ?? empty), workMode } });
    }
    console.log(`[modos] ${product.name}: foto(s) ${lit.join(", ")} = encendido. ${result.data!.motivo}`);
  }
  await setSetting(key, seen);
  return lit.length > 0;
}

/** Igual, sin parar nunca lo que lo llama: si Claude no contesta se vuelve a mirar en el siguiente desglose. */
export async function tryProductModes(userId: number, productId: number, deps: { gateway?: LlmGateway } = {}): Promise<void> {
  try {
    await ensureProductModes(userId, productId, deps);
  } catch (error) {
    console.warn(`[modos] El producto ${productId} se mirará más tarde:`, error instanceof Error ? error.message : error);
  }
}

/** Al arrancar: las lámparas de pared ya creadas (WappenSchatten y SegensSchein tenían la encendida como artículo). */
export async function reviewExistingLamps(): Promise<void> {
  for (const product of await activeProducts()) {
    if (product.kind !== "cancion" && isWallLamp(product)) await tryProductModes(product.createdBy, product.id);
  }
}
