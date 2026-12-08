import fs from "node:fs/promises";
import path from "node:path";
import { getElevenLabs, type ElevenLabsPort } from "@/connectors/elevenlabs";
import { runProgram, runProgramOutput } from "@/server/media/programs";
import { languageCode, requireDialogueVerification, spokenText, type RequiredDialogue } from "./dialogue-contract";
import { mixVoices } from "./voces-desde-cero";

/** Lo que oyó Whisper en la ventana de cada frase (`audio_propio.py --verificar-dialogo`). */
type Check = { ok?: boolean; bien?: boolean; problemas?: string[]; comprobadas?: Array<{ requisito?: Partial<RequiredDialogue>; frases?: Array<{ idioma?: string; texto?: string; prob?: number }> }> } | null;

export type DialogueOutcome = "comprobado" | "recuperado" | "sin_confirmar";

/**
 * ¿Ya habla alguien en la ventana de esta frase, en el idioma del anuncio? Entonces no se le pega otra voz encima (vídeo
 * 233: la voz de Seedance estaba y el respaldo metió ElevenLabs diciendo lo mismo a destiempo). La letra de una canción en
 * otro idioma no cuenta como voz.
 */
export function windowHasVoice(check: Check, line: RequiredDialogue): boolean {
  const target = languageCode(line.language);
  const entry = check?.comprobadas?.find((c) => c.requisito?.text === line.text && Number(c.requisito?.startS) === line.startS);
  return !!entry?.frases?.some((f) => f.texto?.trim() && (!target || languageCode(f.idioma) === target));
}

/** Respaldo local: jamás genera ni dobla voz mediante Higgsfield. */
export async function ensureRequiredDialogue(input: {
  dialogue: RequiredDialogue[]; video: string; dir: string; userId: number;
  notes: string[]; verify: () => Promise<unknown>; elevenlabs?: ElevenLabsPort;
}): Promise<DialogueOutcome> {
  // Una ficha antigua puede traer acotaciones («(lachen laut)», vídeos 298 y 314): nunca se leen en voz alta.
  const dialogue = input.dialogue.map((line) => ({ ...line, text: spokenText(line.text) })).filter((line) => line.text);
  if (!dialogue.length) {
    input.notes.push("Diálogo: solo había risas o acotaciones sin palabras; no se exige ni se sintetiza voz.");
    return "comprobado";
  }
  let first: Check = null;
  const check = async () => { const result = await input.verify() as Check; requireDialogueVerification(result); return result; };
  try {
    first = await input.verify() as Check;
    requireDialogueVerification(first);
    input.notes.push("Diálogo obligatorio comprobado en el MP4 final (Whisper).");
    return "comprobado";
  } catch (error) {
    input.notes.push(`Diálogo: se intenta respaldo ElevenLabs solo donde no habla nadie (${message(error)}).`);
  }
  const voiced = dialogue.filter((line) => windowHasVoice(first, line));
  for (const line of voiced) {
    input.notes.push(`Aviso: en ${line.startS.toFixed(1)}–${line.endS.toFixed(1)} s ya habla alguien pero no dice «${line.text}»; no se pega otra voz encima (pasa al revisor).`);
  }
  const missing = dialogue.filter((line) => !voiced.includes(line));
  if (!missing.length) {
    input.notes.push("Aviso: diálogo sin confirmar en el MP4 final; ninguna ventana estaba sin voz, así que no se ha añadido ElevenLabs.");
    return "sin_confirmar";
  }
  try {
    const voices: { file: string; start: number; duration: number }[] = [];
    for (const [i, line] of missing.entries()) {
      try {
        if (!Number.isFinite(line.startS) || !Number.isFinite(line.endS) || line.startS < 0 || line.endS <= line.startS) throw new Error("ventana o frase inválida");
        const file = path.join(input.dir, `dialogo-respaldo-${i}.mp3`);
        await fs.writeFile(file, await (input.elevenlabs ?? getElevenLabs()).speech(input.userId, {
          text: line.text, languageCode: languageCode(line.language) || line.language,
          gender: line.gender ?? (/mujer|chica|señora|trabajadora|female|woman/i.test(line.speaker) ? "mujer" : "hombre"),
        }));
        voices.push({ file, start: line.startS, duration: line.endS - line.startS });
      } catch (error) {
        input.notes.push(`Aviso: respaldo de ${line.speaker} no generado (${message(error)}).`);
      }
    }
    if (!voices.length) throw new Error("sin frases sintetizadas");
    const track = path.join(input.dir, "dialogo-respaldo.wav");
    // Ajusta frases largas a su ventana; las cortas conservan su velocidad. No corta palabras.
    const filters = voices.map((v, i) => `[${i}:a]aresample=48000,aformat=channel_layouts=stereo,apad,atrim=0:${v.duration},adelay=${Math.round(v.start * 1000)}|${Math.round(v.start * 1000)}[v${i}]`);
    // Medir permite comprimir solo cuando la frase excede el tiempo del contrato.
    for (const [i, voice] of voices.entries()) {
      const probe = await runProgramOutput("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "default=noprint_wrappers=1:nokey=1", voice.file], { timeoutMs: 30_000 });
      const duration = Number(probe.stdout.trim());
      if (probe.code !== 0 || !Number.isFinite(duration) || duration <= 0) throw new Error("no se pudo medir la voz sintetizada");
      let ratio = Math.max(1, duration / voice.duration);
      const tempo: string[] = [];
      while (ratio > 2) { tempo.push("atempo=2"); ratio /= 2; }
      tempo.push(`atempo=${ratio}`);
      filters[i] = filters[i].replace("apad,", `${tempo.join(",")},apad,`);
    }
    const ran = await runProgram("ffmpeg", ["-v", "error", "-nostdin", "-y", ...voices.flatMap((v) => ["-i", v.file]),
      "-filter_complex", `${filters.join(";")};${voices.map((_, i) => `[v${i}]`).join("")}amix=inputs=${voices.length}:normalize=0[out]`, "-map", "[out]", track], { timeoutMs: 5 * 60_000 });
    if (ran.code !== 0 || !(await mixVoices(input.video, track, input.dir))) throw new Error("falló la mezcla de voz");
    await check();
    input.notes.push("Diálogo recuperado con ElevenLabs (solo en las ventanas sin voz) y comprobado en el MP4 final (Whisper).");
    return voiced.length ? "sin_confirmar" : "recuperado";
  } catch (error) {
    // Nunca «aceptado» en silencio: queda dicho y el revisor lo juzga con las ventanas del contrato.
    input.notes.push(`Aviso: diálogo sin confirmar en el MP4 final tras el respaldo ElevenLabs; pasa al revisor (${message(error)}).`);
    return "sin_confirmar";
  }
}
function message(error: unknown): string { return (error instanceof Error ? error.message : String(error)).slice(0, 700); }
