import fs from "node:fs/promises";
import path from "node:path";
import { getElevenLabs, type ElevenLabsPort } from "@/connectors/elevenlabs";
import { runProgram, runProgramOutput } from "@/server/media/programs";
import type { DoblarResult } from "@/server/videos/doblaje";
import { spokenText } from "@/server/videos/dialogue-contract";

/**
 * Las frases habladas de «Desde cero» (orden de Emmanuel, 29/11/2026): lo que las personas dicen en la idea va hablado en
 * el idioma del anuncio, sincronizado con su toma y mezclado sobre la canción elegida. Nunca el audio de la referencia
 * y nunca créditos de Higgsfield para voz aparte.
 *
 * 1. Si el clip de Seedance de esa toma trae la frase con su audio nativo (lleva la boca sincronizada), se separa SOLO
 *    la voz (`doblar.py separar`, sin la música ni los ruidos que invente Seedance) y se usa si Whisper oye palabras en
 *    el idioma del anuncio.
 * 2. Si no, la frase se dice con ElevenLabs (texto a voz multilingüe) al principio de su toma.
 */

export interface SpokenPart {
  /** El clip descargado de la toma (con su audio nativo, si Seedance lo generó). */
  file: string;
  /** Dónde empieza la toma en el vídeo montado, en milisegundos. */
  offsetMs: number;
  durationMs: number;
  speech: { text: string; gender: "hombre" | "mujer" };
  /** Desde dónde del clip se usa (una escena del clip de Seedance de varias escenas); 0 si desde el principio. */
  sourceStartMs?: number;
}

const ffmpeg = (args: string[]) => runProgram("ffmpeg", ["-v", "error", "-nostdin", "-y", ...args], { timeoutMs: 5 * 60_000 });

/** La pista con todas las voces a su tiempo (WAV), o `null` si no hay ninguna; apunta en `notes` de dónde salió cada una. */
export async function buildVoiceTrack(input: {
  kind?: string;
  parts: SpokenPart[];
  totalMs: number;
  language: string;
  dir: string;
  doblar: (args: string[]) => Promise<DoblarResult>;
  userId: number;
  notes: string[];
  elevenlabs?: ElevenLabsPort;
}): Promise<string | null> {
  const voices: Array<{ file: string; offsetMs: number }> = [];
  for (const [i, part] of input.parts.entries()) {
    const own = await nativeVoice(part, i, input);
    if (own) {
      voices.push({ file: own, offsetMs: part.offsetMs });
      input.notes.push(`Desde cero: «${part.speech.text}» con la voz del clip`);
      continue;
    }
    // «Adaptar referencia»: la voz va SOLO dentro del clip, nunca ElevenLabs encima (orden del 17/12/2026).
    if (input.kind === "adaptar_referencia") {
      input.notes.push(`Adaptar referencia: «${part.speech.text}» no se oye claro en el clip; no se pega ninguna voz encima`);
      continue;
    }
    // Una acotación o una risa sin palabras («(ríe)», «Hahaha») no se lee en voz alta (vídeos 298 y 314).
    const words = spokenText(part.speech.text);
    if (!words) {
      input.notes.push(`Desde cero: «${part.speech.text}» no tiene palabras que decir; no se sintetiza`);
      continue;
    }
    try {
      const mp3 = path.join(input.dir, `voz-${i}.mp3`);
      await fs.writeFile(mp3, await (input.elevenlabs ?? getElevenLabs()).speech(input.userId, { ...part.speech, text: words, languageCode: input.language }));
      voices.push({ file: mp3, offsetMs: part.offsetMs + 200 });
      input.notes.push(`Desde cero: «${part.speech.text}» con ElevenLabs (la voz del clip no salió clara)`);
    } catch (error) {
      input.notes.push(`Desde cero: no se pudo decir «${part.speech.text}» (${error instanceof Error ? error.message : "ElevenLabs"})`);
    }
  }
  if (voices.length === 0) return null;
  const out = path.join(input.dir, "voces.wav");
  const filters = voices.map((v, i) => `[${i}:a]aresample=48000,aformat=channel_layouts=stereo,adelay=${v.offsetMs}|${v.offsetMs}[v${i}]`);
  const mix = `${filters.join(";")};${voices.map((_, i) => `[v${i}]`).join("")}amix=inputs=${voices.length}:normalize=0,apad,atrim=0:${(input.totalMs / 1000).toFixed(3)}[out]`;
  const ran = await ffmpeg([...voices.flatMap((v) => ["-i", v.file]), "-filter_complex", mix, "-map", "[out]", out]);
  return ran.code === 0 ? out : null;
}

/** La voz nativa de Seedance de una toma, solo la voz y solo si se entiende en el idioma del anuncio; si no, `null`. */
async function nativeVoice(part: SpokenPart, i: number, input: { dir: string; language: string; doblar: (args: string[]) => Promise<DoblarResult> }): Promise<string | null> {
  const audio = path.join(input.dir, `toma-${i}-audio.wav`);
  // Hasta 1,5 s más que la toma: una frase puede acabar justo después del corte.
  const cut = await ffmpeg(["-ss", ((part.sourceStartMs ?? 0) / 1000).toFixed(3), "-i", part.file, "-vn", "-t", ((part.durationMs + 1500) / 1000).toFixed(3), "-ac", "2", "-ar", "48000", audio]);
  if (cut.code !== 0) return null;
  const sep = path.join(input.dir, `toma-${i}-separar`);
  const parts = await input.doblar(["separar", audio, sep, "--destino", input.language]).catch(() => ({ ok: false }) as DoblarResult);
  const voice = (parts as { voz?: { hay?: boolean; idioma?: string | null } | null }).voz;
  if (!parts.ok || !voice?.hay || (voice.idioma && voice.idioma !== input.language)) return null;
  return path.join(sep, "speech.wav");
}

/** Mezcla las voces sobre el vídeo montado: la canción va a volumen fijo de principio a fin y se sube la voz
 * (Emmanuel, 23/12/2026: «la música de fondo no se baja, simplemente se deja normal»). */
export async function mixVoices(video: string, voices: string, dir: string): Promise<boolean> {
  const out = path.join(dir, "salida-con-voces.mp4");
  const audio = await runProgramOutput("ffprobe", ["-v", "error", "-select_streams", "a:0", "-show_entries", "stream=index", "-of", "csv=p=0", video], { timeoutMs: 30_000 });
  if (audio.code !== 0) return false;
  const hasAudio = !!audio.stdout.trim();
  const probed = await runProgramOutput("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "format=duration", "-of", "csv=p=0", video], { timeoutMs: 30_000 });
  const duration = Number(probed.stdout.trim().split("\n")[0]);
  if (probed.code !== 0 || !Number.isFinite(duration) || duration <= 0) return false;
  const ran = await ffmpeg([
    "-i", video, "-i", voices,
    ...(!hasAudio ? ["-f", "lavfi", "-i", "anullsrc=r=48000:cl=stereo"] : []),
    // La pista de voces se alarga con silencio hasta el final del vídeo: con «-shortest» y una pista de voces corta el
    // vídeo entero se cortaba ahí (PlusterMaler vídeo 8, 04/12/2026: 16 s montados se quedaron en 6,5 s).
    "-filter_complex", `[1:a]volume=2.4,alimiter=limit=0.38:level=false,apad=whole_dur=${duration}[vo];[${hasAudio ? "0" : "2"}:a]volume=0.6,apad=whole_dur=${duration}[base];[base][vo]amix=inputs=2:normalize=0:duration=first[a]`,
    "-map", "0:v", "-map", "[a]", "-c:v", "copy", "-c:a", "aac", "-b:a", "192k", "-t", String(duration), "-movflags", "+faststart", out,
  ]);
  if (ran.code !== 0) return false;
  await fs.rename(out, video);
  return true;
}
