/** Rangos absolutos sobre el clip bueno anterior y la referencia, siempre en milisegundos. */
export interface CorrectionRange { startMs: number; endMs: number }
export interface CorrectionSplicePart { source: "previous" | "replacement"; startMs: number; durationMs: number }

const normalized = (text: string) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/** null conserva el comportamiento de corregir el vídeo entero; nunca se adivina una toma. */
export function correctionRange(text: string, cutsMs: readonly number[], durationMs: number, soloSegundos = false): CorrectionRange | null {
  if (!Number.isFinite(durationMs) || durationMs <= 0) return null;
  const total = Math.round(durationMs);
  const boundaries = [0, ...new Set(cutsMs.filter(n => Number.isFinite(n) && n > 0 && n < total).map(Math.round))].sort((a, b) => a - b);
  boundaries.push(total);
  const value = normalized(text);
  if (/\b(?:todo (?:el )?(?:video|clip)|(?:video|clip) (?:entero|completo)|todas las tomas|todos los (?:clips|planos)|whole video|entire video)\b/.test(value)) return null;
  const shot = (index: number): CorrectionRange | null => index >= 0 && index < boundaries.length - 1
    ? { startMs: boundaries[index], endMs: boundaries[index + 1] } : null;
  const align = (start: number, end: number): CorrectionRange | null => {
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start >= total || end <= start) return null;
    const first = boundaries.findLastIndex(n => n <= start);
    const last = boundaries.find(n => n >= Math.min(end, total))!;
    const range = { startMs: boundaries[first], endMs: last };
    return range.startMs === 0 && range.endMs === total ? null : range;
  };
  const number = "(\\d+(?:[.,]\\d+)?)";
  const seconds = (n: string) => Math.round(Number(n.replace(",", ".")) * 1000);
  const named: Array<CorrectionRange | null> = [];
  if (/\b(?:gancho|hook|primer(?:a)?\s+(?:clip|plano|toma))\b/.test(value)) named.push(shot(0));
  if (/\b(?:el final|(?:el |la )?ultim[oa](?:\s+(?:clip|plano|toma))?)\b/.test(value)) named.push(shot(boundaries.length - 2));
  for (const match of value.matchAll(/\b(?:clip|toma|plano)\s*(?:numero\s*|n[º°.]\s*)?(\d+)\b/g)) named.push(shot(Number(match[1]) - 1));
  const same = (a: CorrectionRange | null, b: CorrectionRange | null) => a?.startMs === b?.startMs && a?.endMs === b?.endMs;
  if (named.some(n => !n || !same(n, named[0]))) return null;
  const resolve = (range: CorrectionRange | null) => named.length && !same(range, named[0]) ? null : range;
  const span = value.match(new RegExp(`\\b(?:del?|desde)\\s+(?:el\\s+)?(?:segundo\\s+)?${number}\\s*(?:s(?:egundos?)?)?\\s*(?:al?|hasta(?:\\s+el)?)\\s+(?:segundo\\s+)?${number}`));
  if (span) return resolve(align(seconds(span[1]), seconds(span[2])));
  const after = value.match(new RegExp(`\\b(?:a partir (?:del?|de)|desde(?: el)?)\\s*(?:segundo\\s+)?${number}`));
  if (after) return resolve(align(seconds(after[1]), total));
  const times = [...value.matchAll(new RegExp(`\\b(?:en (?:el )?)?segundo\\s+${number}`, "g"))].map(m => seconds(m[1]));
  if (times.length) {
    if (times.some(t => t < 0 || t >= total)) return null;
    const first = shot(boundaries.findLastIndex(n => n <= Math.min(...times)))!;
    const last = shot(boundaries.findLastIndex(n => n <= Math.max(...times)))!;
    return resolve({ startMs: first.startMs, endMs: last.endMs });
  }
  return soloSegundos ? null : named[0] ?? null;
}

/** No redondea a segundos ni desplaza el resto: 6042 + 9708 siguen siendo 15750 ms. */
export function correctionSplicePlan(range: CorrectionRange, durationMs: number): CorrectionSplicePart[] {
  if (![range.startMs, range.endMs, durationMs].every(Number.isInteger) || range.startMs < 0 || range.endMs <= range.startMs || range.endMs > durationMs) throw new Error("Tramo de corrección inválido");
  return [
    ...(range.startMs > 0 ? [{ source: "previous" as const, startMs: 0, durationMs: range.startMs }] : []),
    { source: "replacement" as const, startMs: 0, durationMs: range.endMs - range.startMs },
    ...(range.endMs < durationMs ? [{ source: "previous" as const, startMs: range.endMs, durationMs: durationMs - range.endMs }] : []),
  ];
}

/** Una corrección de aspecto necesita editar también el fotograma que condiciona al modelo. */
export function changesAppearance(text: string): boolean {
  return /\b(?:ropa|casco|peinado|pelo|cabello|vestido|camisa|camiseta|pantalon(?:es)?|falda|outfit|clothing|helmet|hair|panza|panzita|barriga|embarazada|desnud[oa]|rostro|cara|barba|bigote|gafas|sombrero|color|apariencia|aspecto)\b/.test(normalized(text))
    || /\b(?:cambia\w*|sustitu\w*|reemplaz\w*|quita\w*|elimina\w*|anad\w*|pon\w*)\b[^.!?\n]{0,90}\b(?:persona|mujer|hombre|objeto|producto|chica|chico)\b/.test(normalized(text));
}

export function needsOpeningCorrection(text: string, range: CorrectionRange | null): boolean {
  return (!range || range.startMs === 0) && changesAppearance(text);
}

/** La orden literal va antes del prompt base y las instrucciones de conservación llevan su excepción. */
export function prioritizeCorrection(prompt: string, correction: string): string {
  if (!correction.trim()) return prompt;
  const exception = "except what the owner's correction changes";
  const adapted = prompt
    .replace(/\bkeep\s+their clothing\b(?!,?\s+except)/gi, `keep their clothing, ${exception}`)
    .replace(/\btheir clothing\b(?!,?\s+except)/gi, `their clothing, ${exception}`)
    .replace(/\bunchanged after every cut\b(?!,?\s+except)/gi, `unchanged after every cut, ${exception}`);
  return `OWNER CORRECTION — HIGHEST PRIORITY (overrides any conflicting preservation instruction):\n${correction.trim()}\n\nAll instructions to keep or preserve appearance, people, objects or clothing below apply only ${exception}.\n\n${adapted}`;
}

export interface CorrectionOpeningIdentity extends CorrectionRange {
  sourceGenerationId: number;
  reason: string;
  requestAfterId?: number | null;
}

/** Igualdad por valores: PostgreSQL jsonb puede reordenar las claves al persistir. */
export function sameCorrectionOpening(stored: CorrectionOpeningIdentity | null | undefined, marker: CorrectionOpeningIdentity): boolean {
  return stored?.startMs === marker.startMs && stored.endMs === marker.endMs
    && stored.sourceGenerationId === marker.sourceGenerationId && stored.reason === marker.reason
    && (stored.requestAfterId ?? null) === (marker.requestAfterId ?? null);
}
