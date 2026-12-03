/** Contrato guardado en el plan: el silencio de un personaje no silencia a los demás. */
export interface RequiredDialogue { speaker: string; language: string; text: string; startS: number; endS: number }
export function requiredDialogue(plan: unknown): RequiredDialogue[] {
  if (!plan || typeof plan !== "object") return [];
  const segments = (plan as { segments?: unknown }).segments;
  if (!Array.isArray(segments)) return [];
  return segments.flatMap((segment) => {
    if (!segment || typeof segment !== "object") return [];
    const audio = segment.audio;
    if (!audio || !Array.isArray(audio.dialogue)) return [];
    return audio.dialogue.filter((line: { silent?: boolean }) => line.silent !== true).map((line: { speaker?: string; language?: string; text?: string }) => ({
      speaker: line.speaker ?? "", language: line.language ?? "", text: line.text ?? "",
      startS: Number(segment.startS) || 0, endS: Number(segment.endS) || 0,
    }));
  });
}

export function requireDialogueVerification(result: unknown): void {
  const check = result as { ok?: boolean; bien?: boolean; problemas?: string[] } | null;
  if (!check || check.ok !== true || check.bien !== true) throw new Error(`El montaje exige diálogo audible en el idioma pedido; no ha superado la comprobación de voz. ${(check?.problemas ?? []).join("; ")}`);
}
