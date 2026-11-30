export interface ElevenLabsDubRequest {
  bytes: Uint8Array;
  filename: string;
  contentType: string;
  targetLanguage: string;
}
/** Energía de la voz en texto a voz: «alta» (gritando de alegría), «normal» o «calma». */
export type SpeechEnergy = "alta" | "normal" | "calma";

export interface SpeechRequest {
  text: string;
  gender: "hombre" | "mujer";
  /** Con energía, una voz expresiva y sus ajustes (rehacer la voz de un doblaje, vídeo 165); sin ella, la de siempre. */
  energy?: SpeechEnergy;
  /** Idioma del texto (ISO 639-1). */
  languageCode?: string;
}

export interface ElevenLabsPort {
  submitDubbing(userId: number, request: ElevenLabsDubRequest): Promise<{ dubbingId: string }>;
  status(userId: number, dubbingId: string, pollSeconds?: number): Promise<"dubbed" | "failed" | "processing">;
  audio(userId: number, dubbingId: string, language: string): Promise<Uint8Array>;
  /** Una frase dicha en voz alta (MP3), con una voz de hombre o de mujer (texto a voz multilingüe). */
  speech(userId: number, input: SpeechRequest): Promise<Uint8Array>;
}
export class ElevenLabsUnknownOutcomeError extends Error {
  constructor() { super("No se sabe si ElevenLabs recibió el doblaje"); }
}
