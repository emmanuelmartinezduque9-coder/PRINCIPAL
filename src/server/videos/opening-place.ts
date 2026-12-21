import type { Analysis } from "./analysis";
import type { Brief } from "./brief";
import { isSeedance } from "@/lib/clip-models";

const types: Array<[string, RegExp]> = [
  ["coche", /\b(coche|car|cars|vehicle|automovil|vehiculo|cabin|cockpit|dashboard|salpicadero|asiento del conductor|driver seat|centre console|center console|consola central|volkswagen|vw|golf|bmw|mercedes|audi|porsche|tesla|volvo|toyota|skoda|seat|opel|ford)\b/],
  ["cafetería", /\b(cafeteria|cafe|coffee shop|starbucks store|starbucks cafe|barra de cafeteria)\b/],
  ["tienda", /\b(tienda|supermercado|supermarket|store|shop|lidl|aldi|action|kaufland|dm)\b/],
  ["cocina", /\b(cocina|kitchen)\b/], ["salón", /\b(salon|living room)\b/],
  ["baño", /\b(bano|bathroom)\b/], ["dormitorio", /\b(dormitorio|bedroom)\b/],
  ["oficina", /\b(oficina|office)\b/], ["calle", /\b(calle|street)\b/],
];
const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
/**
 * El tipo de sitio que aparece PRIMERO en el texto: «Volkswagen Golf cabin… Starbucks cup» es un coche y
 * «Cafetería Starbucks… bolsas de café» es una cafetería (un vaso de Starbucks no convierte un coche en cafetería).
 */
export const placeType = (s: string): string | undefined => {
  const text = fold(s);
  let best: { type: string; at: number } | undefined;
  for (const [type, pattern] of types) {
    const at = text.search(pattern);
    if (at >= 0 && (!best || at < best.at)) best = { type, at };
  }
  return best?.type;
};

/** Solo compara tipos reconocidos del gancho; las tomas posteriores no aportan su entorno. */
export function openingPlaceProblem(result: Pick<Analysis, "shots" | "places" | "generatedBody" | "cardPlan">, brief: Pick<Brief, "kind" | "note" | "adaptation" | "answers">): string | null {
  const opening = result.cardPlan?.segments?.find(s => s.part === "opening" && isSeedance(s.requestedModel));
  if (brief.kind !== "replicar" || !opening) return null;
  // Una sustitución expresa del sitio del gancho en la tarjeta prevalece sobre la referencia.
  const owner = [brief.note, brief.adaptation, brief.answers].filter(Boolean).join("\n");
  const override = owner.match(/(?:gancho|apertura)[^.!?;\n]*?\b(?:en|dentro de)\s+([^.!?;\n]+)/i)?.[1];
  const expected = (override && placeType(override)) || placeType(result.shots[0]?.seen ?? "");
  if (!expected) return null;
  const candidates = [result.places?.[0]?.place, ...(result.generatedBody ?? []).filter(s => /gancho|apertura|opening|1\s*[,\-]\s*2\s*[,\-]\s*3|cuenta atras/i.test(s.description)).map(s => s.place)];
  for (const candidate of candidates) {
    const got = placeType(candidate ?? "");
    if (got && got !== expected) return `Rehaz el desglose: el gancho Seedance está en ${got}, pero la apertura de la referencia exige ${expected}. Conserva ese tipo de sitio localizado, las personas/avatar y lo que sostienen (p. ej. barista con toalla verde); nunca uses el entorno de las tomas posteriores para el gancho.`;
  }
  return null;
}
