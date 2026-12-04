import fs from "node:fs/promises";
import path from "node:path";
import { getElevenLabs, type ElevenLabsPort } from "@/connectors/elevenlabs";
import { runProgram, runProgramOutput } from "@/server/media/programs";
import { requireDialogueVerification, type RequiredDialogue } from "./dialogue-contract";
import { mixVoices } from "./voces-desde-cero";

/** Respaldo local: jamás genera ni dobla voz mediante Higgsfield. */
export async function ensureRequiredDialogue(input: {
  dialogue: RequiredDialogue[]; video: string; dir: string; userId: number;
  notes: string[]; verify: () => Promise<unknown>; elevenlabs?: ElevenLabsPort;
}): Promise<void> {
  const check = async () => requireDialogueVerification(await input.verify());
  try {
    await check();
    input.notes.push("Diálogo obligatorio comprobado en el MP4 final (Whisper).");
    return;
  } catch (error) {
    input.notes.push(`Diálogo: se intenta respaldo ElevenLabs (${message(error)}).`);
  }
  try {
    const voices: { file: string; start: number; duration: number }[] = [];
    for (const [i, line] of input.dialogue.entries()) {
      try {
        if (!line.text.trim() || !Number.isFinite(line.startS) || !Number.isFinite(line.endS) || line.startS < 0 || line.endS <= line.startS) throw new Error("ventana o frase inválida");
        const file = path.join(input.dir, `dialogo-respaldo-${i}.mp3`);
        await fs.writeFile(file, await (input.elevenlabs ?? getElevenLabs()).speech(input.userId, {
          text: line.text, languageCode: line.language,
          gender: /mujer|chica|señora|trabajadora|female|woman/i.test(line.speaker) ? "mujer" : "hombre",
        }));
        voices.push({ file, start: line.startS, duration: line.endS - line.startS });
      } catch (error) {
        input.notes.push(`Aviso interno: respaldo de ${line.speaker} no generado (${message(error)}).`);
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
    input.notes.push("Diálogo recuperado con ElevenLabs y comprobado en el MP4 final (Whisper).");
  } catch (error) {
    input.notes.push(`Aviso interno: diálogo sin confirmar tras el respaldo ElevenLabs; montaje aceptado (${message(error)}).`);
  }
}
function message(error: unknown): string { return (error instanceof Error ? error.message : String(error)).slice(0, 700); }
