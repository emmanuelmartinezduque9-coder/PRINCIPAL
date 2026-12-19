import fs from "node:fs/promises";
import path from "node:path";
import { runProgram, runProgramOutput } from "@/server/media/programs";
import type { DoblarResult } from "@/server/videos/doblaje";

/**
 * La voz nativa de los clips de «Desde cero» con un modelo que genera audio (Wan 3.0 Prime), sin la música que traigan.
 *
 * Caso real: vídeo 77 de EisWerk (id 301, 09/12/2026). Los clips de Wan traían el diálogo alemán pedido en el prompt
 * («Bitte! Die wünsch ich mir zu Weihnachten!»), pero también lo que Wan copió de su tramo de referencia: «Okay, fine.» en
 * inglés en la caja registradora y la música navideña de la referencia en el último plano. El montaje mezclaba el audio
 * entero de cada clip debajo de la canción elegida, así que se oía la música de la referencia, la voz nativa quedaba
 * tapada y el respaldo pegaba encima una voz de ElevenLabs con otra frase.
 *
 * Aquí, antes del montador, el audio de cada clip se separa con `doblar.py separar` (BandIt v2: voz, música, efectos) y se
 * queda SOLO con los efectos y, si la toma habla, con su voz. La música del clip no entra nunca: la música es la canción
 * elegida. La voz se descarta si la toma no tiene diálogo en el desglose o si Whisper la oye con seguridad en otro idioma.
 */

/** Código ISO 639-1 de un idioma («de», «deu», «German» → «de»). */
function languageCode(value: string): string {
  const v = value.trim().toLowerCase();
  return ({ deu: "de", ger: "de", german: "de", deutsch: "de", aleman: "de", alemán: "de", eng: "en", english: "en", spa: "es", spanish: "es", fra: "fr", french: "fr", ita: "it" } as Record<string, string>)[v] ?? v.split(/[-_ ]/)[0];
}

/** Por debajo de esto la pista de voz separada está casi muda (`doblar.UMBRAL_VOZ_DB`). */
const VOICE_FLOOR_DB = -45;
/** Con esta seguridad o más, Whisper sabe que la voz está en otro idioma (como el revisor). */
const FOREIGN_CONFIDENCE = 0.7;

export interface SeparatedClip {
  ok: boolean;
  speech_db?: number;
  voz?: { hay?: boolean; idioma?: string | null; probabilidad?: number | null } | null;
}

/**
 * ¿Se queda la voz separada de este clip? `wantsSpeech`: la toma tiene diálogo en el desglose (`true`), no lo tiene
 * (`false`) o no se sabe (`undefined`, fichas sin las frases por toma). Una palabra corta que Whisper no sabe de qué idioma
 * es («Schatz –» en 0,3 s salió «portugués» al 13 %) se queda: solo se quita lo que está claro que es otro idioma.
 */
export function keepClipVoice(sep: SeparatedClip, language: string, wantsSpeech: boolean | undefined): { keep: boolean; reason: string } {
  if (wantsSpeech === false) return { keep: false, reason: "la toma no tiene diálogo" };
  if (typeof sep.speech_db === "number" && sep.speech_db < VOICE_FLOOR_DB) return { keep: false, reason: "sin voz" };
  const heard = sep.voz;
  if (heard?.hay && heard.idioma && languageCode(heard.idioma) !== languageCode(language) && (heard.probabilidad ?? 0) >= FOREIGN_CONFIDENCE) {
    return { keep: false, reason: `habla en ${heard.idioma}, no en ${language}` };
  }
  return { keep: true, reason: heard?.hay ? `voz en ${heard.idioma ?? "?"}` : "voz sin palabras claras" };
}

const ffmpeg = (args: string[]) => runProgram("ffmpeg", ["-v", "error", "-nostdin", "-y", ...args], { timeoutMs: 5 * 60_000 });

async function hasAudio(file: string): Promise<boolean> {
  const probed = await runProgramOutput("ffprobe", ["-v", "error", "-select_streams", "a:0", "-show_entries", "stream=index", "-of", "csv=p=0", file], { timeoutMs: 30_000 });
  return probed.code === 0 && !!probed.stdout.trim();
}

/** Pista muda en los clips que no traen audio: sin canción, el montador suena con la de cada clip y necesita una en todos. */
export async function ensureAudioTrack(files: string[], dir: string): Promise<void> {
  for (const [i, file] of [...new Set(files)].entries()) {
    if (await hasAudio(file)) continue;
    const out = path.join(dir, `clip-${i}-con-pista.mp4`);
    const ran = await ffmpeg(["-i", file, "-f", "lavfi", "-i", "anullsrc=r=48000:cl=stereo", "-map", "0:v:0", "-map", "1:a:0", "-c:v", "copy", "-c:a", "aac", "-shortest", out]);
    if (ran.code !== 0) throw new Error("No se pudo preparar el sonido de un clip.");
    await fs.rename(out, file);
  }
}

/** Sustituye el audio de `file` por la mezcla de `tracks` (o lo quita si no hay ninguna); la imagen no se toca. */
async function replaceAudio(file: string, tracks: string[], dir: string, i: number): Promise<boolean> {
  const out = path.join(dir, `clip-${i}-voz-nativa.mp4`);
  const args = tracks.length
    ? ["-i", file, ...tracks.flatMap((t) => ["-i", t]), "-filter_complex", `${tracks.map((_, k) => `[${k + 1}:a]`).join("")}amix=inputs=${tracks.length}:normalize=0:duration=longest[a]`, "-map", "0:v:0", "-map", "[a]", "-c:v", "copy", "-c:a", "aac", "-b:a", "192k", "-shortest", out]
    : ["-i", file, "-map", "0:v:0", "-c:v", "copy", "-an", out];
  const ran = await ffmpeg(args);
  if (ran.code !== 0) return false;
  await fs.rename(out, file);
  return true;
}

/**
 * Limpia el audio de los clips (en su sitio) antes del montador: efectos + voz nativa, sin música. Devuelve los índices
 * de los clips que conservan voz nativa. Si un clip no se puede separar: con diálogo se queda como estaba (con aviso,
 * para no perder la voz); sin diálogo se queda mudo (la música de la referencia no puede colarse).
 */
export async function cleanNativeClipAudio(input: {
  clips: Array<{ path: string; speech?: { text: string } | null }>;
  language: string;
  dir: string;
  doblar: (args: string[]) => Promise<DoblarResult>;
  notes: string[];
}): Promise<number[]> {
  const flagged = input.clips.some((clip) => !!clip.speech?.text?.trim());
  const kept: number[] = [];
  for (const [i, clip] of input.clips.entries()) {
    if (!(await hasAudio(clip.path))) continue;
    const wantsSpeech = clip.speech?.text?.trim() ? true : flagged ? false : undefined;
    const audio = path.join(input.dir, `clip-${i}-audio-nativo.wav`);
    const sepDir = path.join(input.dir, `clip-${i}-separar`);
    const cut = await ffmpeg(["-i", clip.path, "-vn", "-ac", "2", "-ar", "48000", audio]);
    const sep = cut.code === 0
      ? ((await input.doblar(["separar", audio, sepDir, "--destino", input.language]).catch(() => ({ ok: false }))) as SeparatedClip)
      : { ok: false };
    if (!sep.ok) {
      if (wantsSpeech === false && (await replaceAudio(clip.path, [], input.dir, i))) {
        input.notes.push(`Voz nativa: no se pudo separar el audio del clip ${i + 1}; como su toma no habla, va sin sonido (nunca con la música de la referencia).`);
      } else {
        input.notes.push(`Aviso: no se pudo separar la voz del clip ${i + 1}; su audio va tal cual y puede llevar música del clip.`);
        if (wantsSpeech !== false) kept.push(i);
      }
      continue;
    }
    const decision = keepClipVoice(sep, input.language, wantsSpeech);
    const tracks = [path.join(sepDir, "sfx.wav"), ...(decision.keep ? [path.join(sepDir, "speech.wav")] : [])];
    if (!(await replaceAudio(clip.path, tracks, input.dir, i))) {
      input.notes.push(`Aviso: no se pudo quitar la música del clip ${i + 1}; su audio va tal cual.`);
      if (decision.keep) kept.push(i);
      continue;
    }
    if (decision.keep) kept.push(i);
    input.notes.push(`Voz nativa: clip ${i + 1} sin su música; ${decision.keep ? `conserva su voz (${decision.reason})` : `sin voz (${decision.reason})`}.`);
  }
  return kept;
}
