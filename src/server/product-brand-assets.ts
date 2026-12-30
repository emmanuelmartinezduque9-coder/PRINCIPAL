import { LOOKING_FOR_CREDITS } from "@/server/videos/credit-rejection";
import { switchAccountForCredits } from "@/server/videos/higgsfield-failover";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { getHiggsfield } from "@/connectors/higgsfield";
import { HiggsfieldNotConnectedError, HiggsfieldUnknownOutcomeError, type HfImageRequest, type HiggsfieldPort } from "@/connectors/higgsfield/port";
import { getDb, schema } from "@/db/client";
import { getActiveUser, type AuthUser } from "@/server/auth";
import { ensureMedia } from "@/server/higgsfield";
import { makeThumbnail } from "@/server/media/ffmpeg";
import { HttpError } from "@/server/http";
import { addProductPhoto, listProductPhotos, readProductPhoto, type PhotoRole } from "@/server/photos";
import { getProductFor, productOwnerId, type Product } from "@/server/products";
import { listVariants, updateVariant } from "@/server/variants";
import { getImageModel } from "@/server/videos/frame";

/**
 * Recursos de marca que se generan solos al crear un producto, copiados de Codex
 * (`nuevo-producto`, PASO 2; prompts del alta de KreuzKapuze del 24/11/2026):
 *
 * - **marca**: el logo de la cuenta, un emblema circular ilustrado con el nombre y nada más.
 * - **logo_web**: el mismo logo en vertical (símbolo arriba, nombre debajo) para cuando se cree la web.
 * - **caja**: una caja por variante (o una del producto), sobre blanco, con el emblema, una ilustración
 *   del artículo y el texto en el idioma del país. Se genera sola en cuanto hay foto del artículo y marca o
 *   logo (orden de Emmanuel, 08/12/2026, BecherWacht: «si los assets tiene que generar la caja de producto…
 *   que no vuelva a pasar») y queda directamente como «Embalaje» del producto y de su variante, sin paso de
 *   aprobación. Él puede corregirla después desde la ficha (packaging.ts: esas cajas siguen su flujo).
 *   Si el producto ya tiene una caja real, no se genera otra: la variante usa esa (orden del 03/12/2026).
 *
 * La marca va primero; el logo vertical y las cajas la usan como referencia. Lo avanza la tarea
 * `producto.recursos`.
 */

export const BRAND_SWEEP = "producto.recursos";
/** Más de esto por imagen no se envía solo (lo normal son ~2 créditos). */
export const BRAND_NORMAL_CREDITS = 6;
const MAX_ATTEMPTS = 2;
const MAX_RESULT_BYTES = 40 * 1024 * 1024;
const LANGUAGE_NAME: Record<string, string> = { de: "German", it: "Italian", en: "American English", fr: "French" };

const assets = schema.productBrandAssets;
type Row = typeof assets.$inferSelect;
export type BrandKind = "marca" | "logo_web" | "caja" | "apagado";

/** Lo que el alta sabe para escribir los prompts. */
export interface BrandBrief {
  /** Ilustración y paleta del emblema, en inglés. */
  idea?: string | null;
  /** Qué es el producto, corto y en el idioma del país, para la caja. */
  descriptor?: string | null;
}

// ───────────────────────── Prompts (los de Codex) ─────────────────────────

export function marcaPrompt(product: Pick<Product, "name" | "summary" | "niche" | "language">, brief: BrandBrief): string {
  const idea = brief.idea?.trim() || `A filled, colorful illustration of the product (${product.summary}) or its world, in a rich palette that fits it`;
  const language = LANGUAGE_NAME[product.language] ?? "German";
  return `Create an original illustrated circular brand emblem for ${product.name}, a ${language} brand${product.niche ? ` (${product.niche})` : ""}. ${idea}, within a substantial circular border. Integrate the single word ${product.name} in highly legible custom lettering with personality across the lower part of the badge. Rich solid shapes and carefully drawn illustration, a confident brand label, balanced at small size. Exactly one text: ${product.name}. No slogan, no descriptor, no borrowed logos, no mockup merchandise. Square composition on plain white.`;
}

export function logoWebPrompt(product: Pick<Product, "name">): string {
  return `Adapt the exact ${product.name} emblem in reference 1 into a clean vertical (stacked) website logo. Preserve its exact colors, the distinctive illustration and the lettering style. The illustrated symbol on top and the clearly legible word ${product.name} centered below it, in one line, dark enough to read on white. Recompose without stretching the circular artwork. Plain pure white background, tight but even margins, no shadow, no tagline or additional text. Tall vertical layout.`;
}

export function cajaPrompt(product: Pick<Product, "name" | "language">, brief: BrandBrief, variantName: string | null): string {
  const language = LANGUAGE_NAME[product.language] ?? "German";
  const descriptor = brief.descriptor?.trim();
  const color = variantName
    ? `The box colors match the ${variantName} version of the product in reference 1 (a box in that same color family, with the brand's accent color)`
    : "Box colors taken from the brand emblem";
  return `Design an original premium product box proposal for ${product.name}, shown closed in three-quarter perspective on a medium neutral grey seamless studio background (roughly #929396). Use the exact brand emblem from reference 2 prominently on the top. ${color}, with tasteful accent details and a small illustration of the exact product from reference 1 on the side, keeping its real colors and details. Only printed text: ${product.name}${descriptor ? ` and the small ${language} descriptor «${descriptor}»` : ""}, spelled exactly. Natural folded cardboard edges and believable proportions for the product, soft contact shadow. No certification, dimensions, origin or material claims, no extra contents. Integrate the artwork in the whole package rather than placing a photo inside a rectangle. Only the box: no people, no faces, no ghost figures, no other objects in the background.`;
}

/** La misma pieza de la foto encendida, en reposo: sin luz, sin sombra y sin la habitación. */
export const OFF_PROMPT = "Photorealistic commercial product photograph of the exact object in image 1, now SWITCHED OFF. Image 1 shows it working: take from it only the physical object itself, never its light, its glow, the enlarged shadow or drawing it projects, the room, the wall or the furniture. Keep the exact same design as the physical object in image 1: same outline, openings, lettering, drawing, proportions, thickness, materials and real colours as they look without its own light. Do not redesign, simplify, add or recolour anything. One single complete unit seen from the front, filling most of the picture, on a neutral medium-gray seamless backdrop (roughly #929396), soft even studio light, everything in sharp focus. No glow, no light, no projected shadow, no cables unless visible in image 1, no hands, no people, no props, no added text.";

// ───────────────────────── Pedir ─────────────────────────

/**
 * Apunta los recursos que faltan del producto: marca, logo web y una caja por variante (o una sin
 * variante). Repetirlo no duplica nada. `brief` va en la fila de la marca para las siguientes.
 */
export async function requestBrandAssets(productId: number, ownerId: number): Promise<void> {
  const owner = await getActiveUser(ownerId);
  if (!owner) return;
  const product = await getProductFor(owner, productId);
  const variants = await listVariants(owner, product.id);
  const wanted: Array<{ kind: BrandKind; variantId: number | null }> = [
    { kind: "marca", variantId: null },
    { kind: "logo_web", variantId: null },
    ...(variants.length > 0 ? variants.map((v) => ({ kind: "caja" as const, variantId: v.id })) : [{ kind: "caja" as const, variantId: null }]),
  ];
  for (const item of wanted) {
    await getDb()
      .insert(assets)
      .values({ productId: product.id, kind: item.kind, variantId: item.variantId })
      .onConflictDoNothing();
  }
  // Con variantes, la caja general sobra si aún no se hizo.
  if (variants.length > 0) {
    await getDb().delete(assets).where(and(eq(assets.productId, product.id), eq(assets.kind, "caja"), sql`${assets.variantId} is null`, eq(assets.status, "pendiente")));
  }
}

/** Pide la versión apagada a partir de la foto encendida que subió la persona. Si ya se está haciendo, no paga otra. */
export async function requestOffPhoto(productId: number): Promise<void> {
  await getDb().insert(assets).values({ productId, kind: "apagado" }).onConflictDoNothing();
  // La que se hizo para un diseño anterior ya no vale: quien llama comprobó que no queda ninguna apagada.
  await getDb().update(assets).set({ status: "pendiente", jobId: null, photoId: null, attempts: 0, error: null, updatedAt: new Date() })
    .where(and(eq(assets.productId, productId), eq(assets.kind, "apagado"), inArray(assets.status, ["hecho", "fallido"])));
}

/** La persona subió su propia foto apagada: la que aún no se envió ya no hace falta. */
export async function cancelOffPhoto(productId: number): Promise<void> {
  await getDb().delete(assets).where(and(eq(assets.productId, productId), eq(assets.kind, "apagado"), eq(assets.status, "pendiente")));
}

/** La caja que hizo la app con un diseño que ya no vale se rehace con el bueno. Una caja suya o corregida no se toca. */
export async function redoGeneratedBox(productId: number): Promise<void> {
  const [box] = await getDb().select().from(assets).where(and(eq(assets.productId, productId), eq(assets.kind, "caja"), sql`${assets.variantId} is null`));
  const photoId = box?.photoId;
  if (!box || box.packagingReview || box.status !== "hecho" || !photoId) return;
  await getDb().transaction(async (tx) => {
    await tx.update(schema.productPhotos).set({ role: "otro" }).where(and(eq(schema.productPhotos.id, photoId), eq(schema.productPhotos.role, "embalaje")));
    await tx.update(assets).set({ status: "pendiente", jobId: null, photoId: null, attempts: 0, error: null, updatedAt: new Date() }).where(eq(assets.id, box.id));
  });
}

export async function brandAssetsOf(productId: number): Promise<Row[]> {
  return getDb().select().from(assets).where(eq(assets.productId, productId)).orderBy(asc(assets.id));
}

// ───────────────────────── Avanzar ─────────────────────────

export interface BrandDeps {
  higgsfield?: HiggsfieldPort;
  download?: (url: string) => Promise<Buffer | null>;
  brief?: (productId: number) => Promise<BrandBrief>;
}

async function download(url: string): Promise<Buffer | null> {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(60_000) });
    if (!response.ok) return null;
    const bytes = Buffer.from(await response.arrayBuffer());
    return bytes.length > MAX_RESULT_BYTES ? null : bytes;
  } catch {
    return null;
  }
}

/** La idea del emblema y el texto de la caja que dejó el alta (o nada). */
async function briefFromIntake(productId: number): Promise<BrandBrief> {
  const [row] = await getDb()
    .select({ result: schema.productIntakes.result })
    .from(schema.productIntakes)
    .where(eq(schema.productIntakes.productId, productId))
    .orderBy(sql`${schema.productIntakes.id} desc`)
    .limit(1);
  const result = (row?.result ?? null) as { ideaMarca?: string; descriptorCaja?: string } | null;
  return { idea: result?.ideaMarca ?? null, descriptor: result?.descriptorCaja ?? null };
}

const save = (id: number, changes: Partial<typeof assets.$inferInsert>) => getDb().update(assets).set({ ...changes, updatedAt: new Date() }).where(eq(assets.id, id));

/** Avanza los recursos de un producto todo lo que se pueda ahora. */
export async function advanceBrandAssets(productId: number, deps: BrandDeps = {}): Promise<void> {
  const rows = await brandAssetsOf(productId);
  if (rows.length === 0) return;
  const ownerId = await productOwnerId(productId);
  const owner = ownerId === null ? null : await getActiveUser(ownerId);
  if (!owner) return;
  const hf = deps.higgsfield ?? getHiggsfield();
  const product = await getProductFor(owner, productId);
  const brief = await (deps.brief ?? briefFromIntake)(productId);

  for (const row of rows.filter((r) => r.status === "enviado")) {
    const actor = row.packagingReview ? await getActiveUser(row.packagingReview.userId) : owner;
    if (actor) await poll(row, actor, product, hf, deps);
  }

  const fresh = await brandAssetsOf(productId);
  const marca = fresh.find((r) => r.kind === "marca");
  // Con una caja real ya guardada, las variantes sin la suya usan esa (orden del 03/12/2026): no se genera otra sola.
  const hasBox = (await listProductPhotos(owner, productId)).some((p) => p.role === "embalaje");
  for (const row of fresh.filter((r) => r.status === "pendiente")) {
    if (row.kind === "caja" && !row.packagingReview && hasBox) continue;
    // La caja se dibuja con el producto apagado: espera a esa foto si se está haciendo.
    if (row.kind === "caja" && !row.packagingReview && fresh.some((r) => r.kind === "apagado" && ["pendiente", "enviado"].includes(r.status))) continue;
    if (row.kind === "logo_web" && marca?.status !== "hecho") continue;
    const actor = row.packagingReview ? await getActiveUser(row.packagingReview.userId) : owner;
    if (actor) await submit(row, actor, product, brief, marca?.photoId ?? null, hf);
  }
}

async function submit(row: Row, owner: AuthUser, product: Product, brief: BrandBrief, marcaPhotoId: number | null, hf: HiggsfieldPort): Promise<void> {
  const refs: number[] = [];
  let prompt: string;
  if (row.kind === "marca") {
    prompt = marcaPrompt(product, brief);
  } else if (row.kind === "logo_web") {
    if (!marcaPhotoId) return;
    refs.push(marcaPhotoId);
    prompt = logoWebPrompt(product);
  } else if (row.kind === "apagado") {
    const lit = await litSource(product.id);
    if (!lit) return void (await save(row.id, { status: "fallido", error: "Falta la foto del producto encendido." }));
    refs.push(lit);
    prompt = OFF_PROMPT;
  } else {
    const { packagingRequest } = await import("@/server/packaging");
    let packaging;
    try {
      packaging = await packagingRequest(owner, product, row.variantId, row.packagingReview?.correction);
    } catch (error) {
      // Sin foto del artículo o sin marca todavía: la caja espera aquí y sale en la pasada en que estén.
      if (error instanceof HttpError) return void (row.error !== error.message && (await save(row.id, { error: error.message })));
      throw error;
    }
    refs.push(...packaging.refs);
    prompt = packaging.prompt;
  }
  try {
    const medias: HfImageRequest["medias"] = [];
    for (const photoId of refs) {
      const photo = await readProductPhoto(owner, photoId);
      medias.push({ role: "image_references", value: await ensureMedia(owner.id, { bytes: photo.data, filename: `marca-${photoId}.jpg`, contentType: photo.mime, type: "image" }, { higgsfield: hf }) });
    }
    const request: HfImageRequest = {
      model: await getImageModel(),
      prompt,
      // El logo web va en vertical (3:4); la marca y la caja, cuadradas (como en Codex).
      aspectRatio: row.kind === "logo_web" ? "3:4" : "1:1",
      resolution: "2k",
      medias,
    };
    const quote = await hf.quoteImages(owner.id, request, 1);
    if (quote.credits > BRAND_NORMAL_CREDITS) return void (await save(row.id, { status: "fallido", credits: quote.credits, error: `Costaría ${quote.credits} créditos, más de lo normal: no se envía solo.` }));
    const balance = await hf.balance(owner.id);
    // Logos y cajas también siguen con otra cuenta que tenga créditos (16/12/2026); solo si ninguna tiene, se dice.
    if (balance.credits < quote.credits && (await switchAccountForCredits(owner.id)).outcome !== "none") return void (await save(row.id, { status: "pendiente", error: LOOKING_FOR_CREDITS }));
    if (balance.credits < quote.credits) return void (await save(row.id, { status: "fallido", error: "No hay saldo suficiente en Higgsfield." }));
    const [claimed] = await getDb().update(assets).set({ status: "enviado", credits: quote.credits, attempts: row.attempts + 1, updatedAt: new Date() })
      .where(and(eq(assets.id, row.id), eq(assets.status, "pendiente"), eq(assets.attempts, row.attempts))).returning({ id: assets.id });
    if (!claimed) return;
    const sent = await hf.submitImages(owner.id, request, 1);
    if (!sent.jobIds[0]) return void (await save(row.id, { status: "fallido", error: `Higgsfield no lo aceptó${sent.rejected[0] ? `: ${sent.rejected[0]}` : ""}.` }));
    await save(row.id, { jobId: sent.jobIds[0], error: null });
  } catch (error) {
    if (error instanceof HiggsfieldNotConnectedError) return void (await save(row.id, { status: "pendiente", error: "Higgsfield sin conectar." }));
    const message = error instanceof Error ? error.message.slice(0, 300) : "Error al enviar.";
    // Un corte pasajero (subida o Higgsfield que no responde) se repite en la siguiente pasada; si el envío
    // pudo llegar (resultado incierto), no: se marca fallido para no pagar dos veces.
    if (row.packagingReview) return void (await save(row.id, { status: "fallido", error: error instanceof HiggsfieldUnknownOutcomeError ? `Envío incierto: ${message}. Revisa Higgsfield antes de repetir.` : message }));
    const tries = row.attempts + 1;
    if (!(error instanceof HiggsfieldUnknownOutcomeError) && tries < MAX_SUBMIT_TRIES) return void (await save(row.id, { status: "pendiente", attempts: tries, error: `${message} Se reintenta.` }));
    await save(row.id, { status: "fallido", attempts: tries, error: message });
  }
}

/** La foto encendida de la que sale la apagada: la última del producto que subió la persona. */
async function litSource(productId: number, except = 0): Promise<number | null> {
  const rows = await getDb().select({ id: schema.productPhotos.id }).from(schema.productPhotos)
    .where(and(eq(schema.productPhotos.productId, productId), inArray(schema.productPhotos.role, ["articulo", "funcionamiento"]))).orderBy(asc(schema.productPhotos.id));
  return rows.filter((row) => row.id !== except).at(-1)?.id ?? null;
}

/** Un envío que se quedó sin número de trabajo (el proceso se reinició al enviarlo) se repite pasado esto. */
/** Envíos que fallan por un corte pasajero antes de darlo por fallido. */
export const MAX_SUBMIT_TRIES = 4;

export const STUCK_SUBMIT_MS = 10 * 60_000;

async function poll(row: Row, owner: AuthUser, product: Product, hf: HiggsfieldPort, deps: BrandDeps): Promise<void> {
  if (!row.jobId) {
    if (Date.now() - row.updatedAt.getTime() >= STUCK_SUBMIT_MS) await save(row.id, row.packagingReview ? { status: "fallido", error: "Envío incierto: revisa Higgsfield antes de pedir otro intento." } : { status: "pendiente", error: "El envío se cortó; se repite." });
    return;
  }
  const [job] = await hf.jobs(owner.id, [row.jobId], 0);
  if (job?.status === "failed") {
    return void (await save(row.id, !row.packagingReview && row.attempts < MAX_ATTEMPTS ? { status: "pendiente", jobId: null, error: "Higgsfield no pudo; se repite una vez." } : { status: "fallido", error: "Higgsfield no pudo generarlo." }));
  }
  if (job?.status !== "done" || !job.urls[0]) return;
  const bytes = await (deps.download ?? download)(job.urls[0]);
  if (!bytes) return;
  const jpeg = await makeThumbnail(bytes, "image", 2048);
  const role: PhotoRole = row.kind === "apagado" ? "articulo" : row.kind === "caja" ? (row.packagingReview ? "otro" : "embalaje") : row.kind === "logo_web" ? "logo_web" : "marca";
  // Dos barridos que consultaron el mismo trabajo no deben guardar dos candidatas.
  const [claimed] = await getDb().update(assets).set({ status: "hecho", updatedAt: new Date() })
    .where(and(eq(assets.id, row.id), eq(assets.status, "enviado"))).returning({ id: assets.id });
  if (!claimed) return;
  let photo;
  try {
    photo = await addProductPhoto(owner, product.id, jpeg, role);
    await save(row.id, { status: "hecho", photoId: photo.id, error: null });
  } catch (error) {
    await save(row.id, { status: "fallido", error: "No se pudo guardar la candidata. Revisa el límite de fotos del producto." });
    throw error;
  }
  // Ya hay apagada: la foto de la persona, que seguía de artículo para no dejar el producto sin ninguno, pasa a encendido.
  if (row.kind === "apagado") {
    const lit = await litSource(product.id, photo.id);
    if (lit) await getDb().update(schema.productPhotos).set({ role: "funcionamiento" }).where(eq(schema.productPhotos.id, lit));
  }
  // La caja generada sola queda como embalaje del producto y de su variante (la usan las imágenes de unboxing).
  if (row.kind === "caja" && !row.packagingReview && row.variantId !== null) await updateVariant(owner, product.id, row.variantId, { packagingPhotoId: photo.id });
  // Una caja rehecha con una corrección del dueño queda asignada sola (Emmanuel, 05/12/2026: la caja nueva de EisWerk
  // esperaba una aprobación en la ficha y el lote siguiente volvió a usar la de cartón). Puede corregirla otra vez.
  if (row.kind === "caja" && row.packagingReview?.correction.trim()) {
    const actor = await getActiveUser(row.packagingReview.userId) ?? owner;
    const { approveVariantPackaging } = await import("@/server/packaging");
    await approveVariantPackaging(actor, product.id, row.variantId, row.id, photo.id);
  }
}

/**
 * Tarea programada: avanza los recursos pendientes y, en los productos con marca, añade la caja de
 * las variantes nuevas («una caja por variante»).
 */
export async function brandAssetsSweep(deps: BrandDeps = {}): Promise<void> {
  const rows = await getDb()
    .selectDistinct({ productId: assets.productId })
    .from(assets)
    // Sin tope: con más de 50 productos y sin orden, alguno (BecherWacht) podía no barrerse nunca.
    .where(inArray(assets.status, ["pendiente", "enviado", "hecho"]));
  for (const { productId } of rows) {
    try {
      const ownerId = await productOwnerId(productId);
      if (ownerId !== null) await requestBrandAssets(productId, ownerId);
      if ((await brandAssetsOf(productId)).some((r) => r.status === "pendiente" || r.status === "enviado")) await advanceBrandAssets(productId, deps);
    } catch (error) {
      console.error(`[recursos] El producto ${productId} no pudo avanzar:`, error instanceof Error ? error.message : error);
    }
  }
}
