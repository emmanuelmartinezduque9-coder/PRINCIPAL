import { and, eq, sql } from "drizzle-orm";
import { getDb, schema } from "@/db/client";
import type { AuthUser } from "@/server/auth";
import { HttpError } from "@/server/http";
import { listProductPhotos } from "@/server/photos";
import { getProductFor, listProductsFor, type Product } from "@/server/products";
import { getVariantFor, listVariants, assignVariantPackaging, variantsSharingPackaging } from "@/server/variants";
import { packagingPhotosChanged } from "@/server/videos/packaging";
export { packagingPhotosChanged, sceneShowsPackaging, videoMissingPackaging } from "@/server/videos/packaging";

const assets = schema.productBrandAssets;

export async function missingPackaging(user: AuthUser) {
  const missing: Array<{ productId: number; productName: string; variantId: number | null; variantName: string | null }> = [];
  for (const product of await listProductsFor(user)) {
    if (product.kind === "cancion") continue;
    const variants = await listVariants(user, product.id);
    for (const variant of variants) {
      if (variant.packagingPhotoId === null) missing.push({ productId: product.id, productName: product.name, variantId: variant.id, variantName: variant.name });
    }
    if (!(await listProductPhotos(user, product.id)).some((p) => p.role === "embalaje")) {
      missing.push({ productId: product.id, productName: product.name, variantId: null, variantName: null });
    }
  }
  return missing;
}

/** Imagen 1 = artículo; imagen 2 = marca. Las vistas extra van después del diseño opcional. */
export async function packagingRequest(user: AuthUser, product: Product, variantId: number | null, correction = "") {
  const photos = await listProductPhotos(user, product.id);
  const variant = variantId === null ? null : await getVariantFor(user, product.id, variantId);
  const articles = variant ? variant.articlePhotoIds : photos.filter((p) => p.role === "articulo").map((p) => p.id);
  if (!articles.length) throw new HttpError(409, "Falta la foto del artículo de esta variante.");
  // Sin foto de marca ni logo web (EisWerk, 04/12/2026), el emblema sale de una caja de la marca que ya existe.
  // El logo generado por la app (recursos de marca) no manda sobre una caja real de la marca: en EisWerk inventó otro
  // emblema y la caja nueva salió con él (05/12/2026). Una foto de marca subida por el dueño sí va primero.
  const generated = new Set((await getDb().select({ photoId: assets.photoId }).from(assets)
    .where(and(eq(assets.productId, product.id), sql`${assets.kind} in ('marca', 'logo_web')`))).map((row) => row.photoId));
  const box = photos.find((p) => p.role === "embalaje" && p.id !== variant?.packagingPhotoId);
  const own = (role: string) => photos.find((p) => p.role === role && !generated.has(p.id));
  const brand = own("marca") ?? own("logo_web") ?? box ?? photos.find((p) => p.role === "marca") ?? photos.find((p) => p.role === "logo_web");
  if (!brand) throw new HttpError(409, "Falta la foto de marca o logo web del producto.");
  // El diseño de referencia: la caja más reciente de la marca (la línea vigente), nunca la de esta variante ni la del logo.
  const design = [...photos].reverse().find((p) => p.role === "embalaje" && p.id !== variant?.packagingPhotoId && p.id !== brand.id);
  const language = ({ de: "German", it: "Italian", en: "English", fr: "French" } as Record<string, string>)[product.language];
  if (!language) throw new HttpError(409, "Idioma del producto no disponible.");
  const refs = [articles[0], brand.id, ...(design ? [design.id] : []), ...articles.slice(1)];
  const ownerDesign = boxDesignClause(await latestDesignOf(product.id));
  const prompt = `Create ONE realistic closed retail carton for ${product.name}, standing in three-quarter view on pure white with a soft contact shadow. Image 1 defines the EXACT article${variant ? `, variant «${variant.name}»` : ""}: preserve its geometry, pieces, proportions, materials and exact colours in the product illustration printed directly into the package design. Image 2 defines the exact brand emblem, lettering and brand palette. Use that emblem prominently near the top and a coherent premium layout with integrated product artwork; no rectangular photo pasted onto a blank box. ${design ? "Image 3 is ONLY a reference for this brand's package DESIGN and layout, NEVER for article or box colour. Do not recolour or copy another variant's box: construct an original carton for the exact article in image 1. " : ""}${articles.length > 1 ? `Images ${design ? "4" : "3"} onwards are additional views of the SAME article, not packaging. ` : ""}All printed words must be in ${language}, the product's target market language, except the exact brand name. Use only the brand name and a simple generic article descriptor based on what is visible in image 1. Do not invent specifications, temperature, battery life, voltage, dimensions, warranty, certifications, origin or medical claims. Plausible slim rectangular proportions fitting the article, clean folded carton edges and consistent perspective. No product outside the box, people, props or extra package. Square image.${ownerDesign}${correction ? ` Owner's correction (keep every constraint above): ${correction}` : ""}`;
  return { refs, prompt };
}

/** Las especificaciones de diseño del último alta del producto y lo que Claude sacó de ellas para la caja. */
async function latestDesignOf(productId: number): Promise<{ notes: string | null; boxStyle: string | null }> {
  const [row] = await getDb()
    .select({ notes: schema.productIntakes.designNotes, result: schema.productIntakes.result })
    .from(schema.productIntakes)
    .where(eq(schema.productIntakes.productId, productId))
    .orderBy(sql`${schema.productIntakes.id} desc`)
    .limit(1);
  const result = (row?.result ?? null) as { cajaEstilo?: string } | null;
  return { notes: row?.notes?.trim() || null, boxStyle: result?.cajaEstilo?.trim() || null };
}

/**
 * Con especificaciones de diseño del dueño (p. ej. «diseño de Gucci en vez de Louis Vuitton, caja a juego»), la caja
 * sigue esa estética. Sin ellas, nada cambia.
 */
export function boxDesignClause(design: { notes: string | null; boxStyle: string | null }): string {
  if (!design.notes && !design.boxStyle) return "";
  const parts = [design.boxStyle ? `Box look: ${design.boxStyle}.` : null, design.notes ? `Owner's design specification, in his words: «${design.notes}».` : null].filter(Boolean);
  return ` The owner's design specification is mandatory for the box style, colours and finish (keep the exact brand name and every constraint above): ${parts.join(" ")}`;
}

/** Un intento explícito, una imagen. Lo recoge la tarea existente producto.recursos. */
export async function generateVariantPackaging(user: AuthUser, productId: number, variantId: number | null, correction = "") {
  const product = await getProductFor(user, productId);
  if (product.kind === "cancion") throw new HttpError(400, "Una canción no tiene embalaje.");
  if (typeof correction !== "string" || correction.length > 2000) throw new HttpError(400, "Corrección no válida (máximo 2000 caracteres).");
  await packagingRequest(user, product, variantId, correction);
  return getDb().transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(${product.id})`);
    const [current] = await tx.select().from(assets).where(and(eq(assets.productId, product.id), eq(assets.kind, "caja"), sql`coalesce(${assets.variantId}, 0) = ${variantId ?? 0}`)).for("update");
    if (current?.error?.startsWith("Envío incierto:")) throw new HttpError(409, current.error);
    if (current?.packagingReview && ["pendiente", "enviado"].includes(current.status)) return current;
    // La caja que se está generando sola no se pisa (se pagaría dos veces): al terminar, él puede corregirla.
    if (current && !current.packagingReview && current.status === "enviado") return current;
    if (current?.packagingReview && current.status === "hecho" && current.photoId !== null && !current.packagingReview.approved && !correction.trim()) throw new HttpError(409, "Aprueba la caja o indica qué corrijo.");
    const values = { status: "pendiente", jobId: null, photoId: null, error: null, packagingReview: { userId: user.id, correction: correction.trim(), approved: false }, updatedAt: new Date() };
    const [row] = current
      ? await tx.update(assets).set(values).where(eq(assets.id, current.id)).returning()
      : await tx.insert(assets).values({ productId, variantId, kind: "caja", ...values }).returning();
    // La misma corrección vale para las variantes que comparten esa caja vieja: cada una necesita la suya
    // (EisWerk: «Azul» y «Variante azul» compartían la de cartón y solo se rehizo una).
    if (correction.trim() && variantId !== null) {
      for (const siblingId of await variantsSharingPackaging(product.id, variantId, tx)) {
        const [theirs] = await tx.select().from(assets).where(and(eq(assets.productId, product.id), eq(assets.kind, "caja"), eq(assets.variantId, siblingId))).for("update");
        if (theirs?.packagingReview && ["pendiente", "enviado"].includes(theirs.status)) continue;
        if (theirs) await tx.update(assets).set(values).where(eq(assets.id, theirs.id));
        else await tx.insert(assets).values({ productId, variantId: siblingId, kind: "caja", ...values });
      }
    }
    return row;
  });
}

export async function packagingOf(user: AuthUser, productId: number) {
  await getProductFor(user, productId);
  return getDb().select().from(assets).where(and(eq(assets.productId, productId), eq(assets.kind, "caja")));
}

export async function approveVariantPackaging(user: AuthUser, productId: number, variantId: number | null, attemptId: number, photoId: number) {
  await getProductFor(user, productId);
  if (variantId !== null) await getVariantFor(user, productId, variantId);
  return getDb().transaction(async (tx) => {
    const [row] = await tx.select().from(assets).where(and(eq(assets.id, attemptId), eq(assets.productId, productId), sql`coalesce(${assets.variantId}, 0) = ${variantId ?? 0}`)).for("update");
    if (!row || row.kind !== "caja" || row.status !== "hecho" || !row.photoId || row.photoId !== photoId || !row.packagingReview) throw new HttpError(409, "No hay una caja para aprobar.");
    const [photo] = await tx.update(schema.productPhotos).set({ role: "embalaje" }).where(and(eq(schema.productPhotos.id, row.photoId), eq(schema.productPhotos.productId, productId))).returning({ id: schema.productPhotos.id });
    if (!photo) throw new HttpError(409, "La foto ya no existe.");
    if (variantId !== null) await assignVariantPackaging(productId, variantId, photo.id, tx);
    await packagingPhotosChanged(productId, variantId, photo.id, tx);
    await tx.update(assets).set({ packagingReview: { ...row.packagingReview, approved: true }, updatedAt: new Date() }).where(eq(assets.id, row.id));
    return photo;
  });
}

/**
 * La caja que le falta a un vídeo del lote se genera sola (Emmanuel, 08/12/2026, BecherWacht: el lote preguntaba
 * «Falta la caja del producto» en cada vídeo mientras la caja seguía «pendiente» en los recursos). Si se está
 * generando o se puede generar, el lote espera y sigue solo (`wait`). Solo pregunta si generarla no puede salir:
 * sin foto del artículo ni marca, una caja que falló o la que él pidió y revisa en la ficha (`text` o la de siempre).
 */
export async function autoPackaging(user: AuthUser, productId: number, variantId: number | null): Promise<{ wait: true } | { wait: false; text?: string }> {
  const product = await getProductFor(user, productId);
  const label = variantId === null ? "del producto" : `de la variante ${(await getVariantFor(user, productId, variantId)).name}`;
  const [own] = await getDb().select().from(assets).where(and(eq(assets.productId, productId), eq(assets.kind, "caja"), sql`coalesce(${assets.variantId}, 0) = ${variantId ?? 0}`));
  if (own?.status === "enviado" || (own?.status === "pendiente" && own.packagingReview)) return { wait: true };
  // Hecha (la revisa él o la quitó) o fallida de verdad: pregunta.
  if (own && own.status !== "pendiente") return { wait: false };
  try {
    await packagingRequest(user, product, variantId);
  } catch (error) {
    if (!(error instanceof HttpError)) throw error;
    const brand = /marca o logo/.test(error.message);
    // La marca que se está generando sola llega antes que la caja: se espera.
    const [marca] = brand ? await getDb().select({ status: assets.status }).from(assets).where(and(eq(assets.productId, productId), eq(assets.kind, "marca"))) : [];
    if (!marca || !["pendiente", "enviado"].includes(marca.status)) {
      return { wait: false, text: `Falta la caja ${label}: no hay ${brand ? "logo de la marca" : "foto del artículo"} para hacerla. Súbelo en el producto (o una foto de la caja) y la caja se hace sola.` };
    }
  }
  if (!own) await getDb().insert(assets).values({ productId, variantId, kind: "caja" }).onConflictDoNothing();
  return { wait: true };
}

/** «Generar caja» desde el lote: la caja que falló se repite sola y queda como embalaje al terminar. */
export async function retryAutoPackaging(user: AuthUser, productId: number, variantId: number | null) {
  const product = await getProductFor(user, productId);
  if (product.kind === "cancion") throw new HttpError(400, "Una canción no tiene embalaje.");
  await packagingRequest(user, product, variantId);
  const [own] = await getDb().select().from(assets).where(and(eq(assets.productId, productId), eq(assets.kind, "caja"), sql`coalesce(${assets.variantId}, 0) = ${variantId ?? 0}`));
  if (own?.error?.startsWith("Envío incierto:")) throw new HttpError(409, own.error);
  if (own && ["pendiente", "enviado"].includes(own.status)) return;
  const values = { status: "pendiente", jobId: null, photoId: null, error: null, attempts: 0, packagingReview: null, updatedAt: new Date() };
  if (own) await getDb().update(assets).set(values).where(eq(assets.id, own.id));
  else await getDb().insert(assets).values({ productId, variantId, kind: "caja", ...values }).onConflictDoNothing();
}
