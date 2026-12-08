/**
 * El producto, idéntico y a su tamaño, en la imagen de cada escena (orden de Emmanuel, 08/12/2026: «corrige para que
 * tenga el tamaño y el diseño del producto que estoy vendiendo y que no vuelva a pasar nunca»). Caso real: MuffelGrün
 * vídeo 22 (lote 65), escenas 2 y 6 rechazadas tres veces: salía un trol gordo y enorme en vez de la figura delgada de
 * ~20 cm de sus fotos. Causas: las fotos del producto iban detrás de las personas, el texto del desglose describía la
 * figura con palabras propias («large egg-shaped head», «wide feet») que el modelo exageraba, el tamaño solo se daba
 * contra una mano que no salía en la escena y la corrección del dueño («corrige el tamaño y el diseño») no decía qué
 * hacer.
 *
 * Aquí: las fotos del producto van las primeras, un párrafo al principio manda copiarlo 1:1 de ellas (las fotos
 * ganan a cualquier descripción escrita), el tamaño se traduce a objetos de la escena y una corrección del dueño que
 * habla del producto se convierte en una orden concreta.
 */
import type { ProductPhysicalFacts } from "@/lib/product-physical-facts";

const join = (tags: string[]) => (tags.length <= 1 ? (tags[0] ?? "") : `${tags.slice(0, -1).join(", ")} and ${tags.at(-1)}`);

/** El tamaño con objetos que sí salen en una escena; sin medidas inventadas. */
export function productScaleSentence(facts: ProductPhysicalFacts | null | undefined): string {
  if (!facts) return "";
  const cm = [facts.heightCm, facts.lengthCm, facts.widthCm].filter((n): n is number => typeof n === "number" && n > 0);
  if (cm.length) {
    const big = Math.max(...cm);
    return `SIZE: its real size is about ${big} cm at its largest; keep that scale against hands, mugs, keyboards and furniture, and never enlarge it.`;
  }
  const comparison = facts.comparisonObject?.trim();
  if (!comparison) return "";
  if (/\b(mano|hand|Hand)\b/i.test(comparison)) {
    return `SIZE: it is small: ${comparison}. So it is about as tall as an adult hand from wrist to fingertip; standing on a table it is only about twice as tall as a coffee mug, and its head is about the size of that mug. Never larger, in every shot, also when no hand is visible.`;
  }
  return `SIZE: ${comparison}. Keep exactly that scale against the objects in the scene and never enlarge it.`;
}

/** Párrafo que va al principio de la imagen de una escena con el producto. */
export function productFirstParagraph(articleTags: string[], facts: ProductPhysicalFacts | null | undefined): string {
  if (!articleTags.length) return "";
  const tags = join(articleTags);
  return [
    `THE PRODUCT COMES FIRST. ${tags} ${articleTags.length === 1 ? "is a photo" : "are photos"} of the exact product being sold. Copy it 1:1 from ${articleTags.length === 1 ? "that photo" : "those photos"}, as if the real product were photographed in this scene: the same silhouette, proportions, head-to-body ratio, thickness of body and limbs, surface texture, colours and every sculpted or printed detail.`,
    "Never make it chubbier, rounder, bigger-headed, cuter or more cartoonish, never turn it into a plush toy, a troll or another character, and never stylize it.",
    "If any written description of its shape below disagrees with the photos, the photos win.",
    productScaleSentence(facts),
  ].filter(Boolean).join(" ");
}

/** ¿La corrección del dueño habla del producto (su diseño, forma o tamaño)? */
export const correctionAboutProduct = (reason: string) =>
  /(tama[nñ]|dise[nñ]|producto|figura|mu[nñ]eco|forma|grande|peque[nñ]|gord|enorme|size|design|product|figure|bigger|smaller)/i.test(reason);

/** La corrección del dueño sobre el producto, traducida a una orden concreta. */
export function productCorrectionSentence(reason: string, articleTags: string[], facts: ProductPhysicalFacts | null | undefined): string {
  if (!articleTags.length || !correctionAboutProduct(reason)) return "";
  return `The owner rejected the previous image because the product did not look like the real one or had the wrong size. This time the product must be an exact 1:1 copy of ${join(articleTags)} (same design and proportions) at its real small size. ${productScaleSentence(facts)}`.trim();
}

/** La imagen de continuidad nunca da el producto. */
export const CONTINUITY_NOT_PRODUCT = "Never take the product from it: the product comes only from the product photos.";
