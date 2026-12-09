import { analysisStaleness, ownerAnalysisAnswers, type BriefSource } from "./brief";

type Input = BriefSource & { referenceMediaId: string | null; autoAvatarId?: number | null };
/** Las reparaciones del motor no constituyen un encargo nuevo ni reinician sus intentos. */
function ownerInput(input: Input): Input {
  const answers = ownerAnalysisAnswers(input.answers);
  return { ...input, answers };
}
export function sameDesdeCeroCard(a: Input, b: Input): boolean {
  return analysisStaleness(ownerInput(a), ownerInput(b)) === null;
}
export const DESDE_CERO_ANALYSIS_ATTEMPTS = 3;
export const DESDE_CERO_ANALYSIS_STOP = "El desglose no ha terminado tras tres intentos; ¿quieres volver a intentarlo?";
