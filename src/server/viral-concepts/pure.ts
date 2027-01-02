import { linkOf } from "@/lib/links";
import { HttpError } from "@/server/http";
import { MAX_ADAPTATION } from "@/server/videos/brief";

export function normalizeReferenceUrls(value: unknown): string[] {
  if (!Array.isArray(value) || value.some(url => typeof url !== "string")) throw new HttpError(400, "Pega los enlaces en una lista.");
  const urls = [...new Set((value as string[]).map(url => url.trim()).filter(Boolean).map(url => {
    const link = linkOf(url);
    if (!link) throw new HttpError(400, "Usa enlaces de Instagram, TikTok, YouTube o Facebook.");
    return link;
  }))];
  if (!urls.length || urls.length > 10) throw new HttpError(400, "Cada concepto necesita entre 1 y 10 enlaces distintos.");
  return urls;
}

export function conceptAdaptationText(concept: { name: string; notes: string | null }, product: { name: string }): string {
  const text = `Concepto viral validado: «${concept.name}». Replica la MISMA mecánica, estructura, ritmo, tomas y duración del vídeo de referencia, pero con ${product.name} como protagonista. Aunque el producto del vídeo de referencia no tenga nada que ver con ${product.name}, adapta cada toma para que la acción tenga sentido con ${product.name} y se vea claramente qué es y para qué sirve. Mantén el gancho del concepto.${concept.notes?.trim() ? ` ${concept.notes.trim()}` : ""}`;
  if (text.length > MAX_ADAPTATION) throw new HttpError(400, "Las notas del concepto son demasiado largas para adaptar este producto.");
  return text;
}

export function selectTestConcepts<T extends { id: number; active: boolean; position: number }>(concepts: T[], ids?: unknown): T[] {
  if (ids !== undefined && (!Array.isArray(ids) || ids.some(id => !Number.isSafeInteger(id) || id <= 0))) throw new HttpError(400, "Selección de conceptos no válida.");
  const requested = ids === undefined ? undefined : new Set(ids as number[]);
  if (requested && [...requested].some(id => !concepts.some(concept => concept.id === id))) throw new HttpError(404, "Concepto no encontrado.");
  const chosen = concepts.filter(concept => requested ? requested.has(concept.id) : concept.active).sort((a, b) => a.position - b.position || a.id - b.id);
  if (!chosen.length) throw new HttpError(400, "Añade primero conceptos virales con sus enlaces.");
  return chosen;
}
