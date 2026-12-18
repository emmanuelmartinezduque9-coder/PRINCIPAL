/**
 * La voz de la referencia cuando ya está en el idioma del anuncio y se ha elegido una canción (EisWerk, vídeo 130,
 * 16/12/2026: «Eins, zwei, drei. Mal sehen, wie es geworden ist.» salió solo con «Last Christmas»).
 *
 * Genjutsu entrega el clip mudo y, con canción elegida, el montaje no lleva el audio de la referencia: lo que se dice
 * en ella se perdía. Aquí se separa esa voz (`doblar.py voz-original`, sin ElevenLabs ni créditos) y se pone encima de la
 * canción en su momento, con la misma mezcla y comprobación que «Traducción». Lo cantado no entra nunca.
 */
import { porTomas } from "@/lib/video-por-tomas";
import path from "node:path";
import { describeOverSong, placeOnEdit, type AppliedPlan, type OverSongResult } from "@/server/videos/voz-sobre-cancion";

interface Phrase { desde: number; hasta: number; texto: string; tipo?: string }

/** Margen para no cortar la primera ni la última palabra (Whisper cierra las frases antes de tiempo). */
const BEFORE_S = 0.12;
const AFTER_S = 0.3;

/** ¿Toca conservar la voz de la referencia? Solo réplicas con canción elegida, sin «Traducción» y con el clip mudo. */
export function keepsReferenceVoice(input: { kind: string; hasSong: boolean; dub: boolean; nativeAudio: boolean; personalized: boolean; hasConcept: boolean; dialogueRequired: boolean; changes: string[] }): boolean {
  if (!input.hasSong || input.dub || input.nativeAudio || input.personalized || input.hasConcept || input.dialogueRequired) return false;
  if (porTomas(input.kind)) return false;
  return !input.changes.some(silencesVoice);
}

/** Un cambio pedido que quita la voz: «sin voz», «quita el diálogo», «que solo se oiga la canción». */
export function silencesVoice(change: string): boolean {
  const text = change.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
  return /\bsin (?:la |el |ninguna |ningun )?(?:voz|voces|dialogo)\b/.test(text)
    || /\b(?:quita|quitar|quitale|elimina|borra)\b[^.;]{0,20}\b(?:voz|voces|dialogo)\b/.test(text)
    || /\bsolo\b[^.;]{0,25}\b(?:cancion|musica)\b/.test(text) && /\b(?:oiga|oye|suene|escuche|deja)\b/.test(text);
}

/** Las frases habladas con su margen, sin pisarse entre ellas. */
export function voiceWindows(phrases: Phrase[]): Array<{ desde_s: number; hasta_s: number; texto: string }> {
  const spoken = phrases.filter((f) => f.tipo === "habla" && f.hasta > f.desde).sort((a, b) => a.desde - b.desde);
  const out: Array<{ desde_s: number; hasta_s: number; texto: string }> = [];
  for (const f of spoken) {
    const from = Math.max(0, f.desde - BEFORE_S), to = f.hasta + AFTER_S;
    const last = out.at(-1);
    if (last && from <= last.hasta_s) {
      last.hasta_s = Math.max(last.hasta_s, to);
      last.texto += ` ${f.texto}`;
    } else out.push({ desde_s: from, hasta_s: to, texto: f.texto });
  }
  return out.map((f) => ({ ...f, desde_s: Math.round(f.desde_s * 1000) / 1000, hasta_s: Math.round(f.hasta_s * 1000) / 1000 }));
}

export interface OriginalVoiceInput {
  audio: string;
  video: string;
  dir: string;
  language: string;
  songTitle: string;
  applied: AppliedPlan;
  notes: string[];
  phrases: () => Promise<Phrase[]>;
  doblar: (args: string[]) => Promise<unknown>;
  publish: (file: string) => Promise<void>;
}

/** Pone la voz original sobre la canción. Nunca tira el montaje: si no se puede, queda la canción y se dice por qué. */
export async function keepOriginalVoice(input: OriginalVoiceInput): Promise<"ninguna" | "puesta" | "fallida"> {
  const fail = (why: string) => {
    input.notes.push(`Aviso: la voz de la referencia no se pudo poner sobre «${input.songTitle}» (${why.slice(0, 260)}); queda solo la canción`);
    return "fallida" as const;
  };
  try {
    const windows = voiceWindows(await input.phrases());
    if (!windows.length) return "ninguna";
    const voice = path.join(input.dir, "voz-original.wav");
    const args = (f: { desde_s: number; hasta_s: number }) => `${f.desde_s}:${f.hasta_s}`;
    const separated = await input.doblar(["voz-original", input.audio, voice, "--ventanas", ...windows.map(args)]) as { ok: boolean; error?: string; ventanas?: Array<{ idioma: string | null }> };
    if (!separated.ok) return fail(separated.error ?? "no se pudo separar la voz");
    // Una frase en otro idioma no es del anuncio: para esa está «Traducción».
    const mine = windows.filter((_, i) => separated.ventanas?.[i]?.idioma === input.language);
    if (mine.length < windows.length) input.notes.push(`La referencia dice ${windows.filter((w) => !mine.includes(w)).map((w) => `«${w.texto}»`).join(", ")} en otro idioma: no se pone (para doblarlo, «Traducción»)`);
    if (!mine.length) return "ninguna";
    const placed = placeOnEdit(mine, input.applied, false, true);
    if (!placed.tramos.length) return fail("esas frases no caen en ningún plano montado");
    const out = path.join(input.dir, "salida-voz-original.mp4");
    const over = await input.doblar(["encima", input.video, voice, out, "--tramos", ...placed.tramos.map((t) => `${t.desde}:${t.hasta}:${t.en}:${t.speed ?? 1}`), "--destino", input.language, "--elegida"]) as OverSongResult;
    if (!over?.ok || !over.bien) return fail(over?.error ?? over?.problemas?.join("; ") ?? "no se pudo mezclar");
    await input.publish(out);
    input.notes.push(`Voz original de la referencia sobre «${input.songTitle}»: ${describeOverSong(over)}`);
    return "puesta";
  } catch (error) {
    return fail(error instanceof Error ? error.message : String(error));
  }
}
