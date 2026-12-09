import { execFileSync } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { cleanNativeClipAudio, keepClipVoice } from "@/server/videos/voz-nativa";
import type { DoblarResult } from "@/server/videos/doblaje";

/**
 * Vídeo 77 de EisWerk (id 301): los clips de Wan traían la voz alemana pedida, pero también el «Okay, fine.» en inglés y la
 * música navideña que Wan copió de la referencia. Antes de montar, cada clip se queda con sus efectos y su voz (si la toma
 * habla y no es otro idioma), nunca con la música.
 */
describe("qué voz se queda de cada clip", () => {
  it("la frase alemana del clip se queda", () => {
    expect(keepClipVoice({ ok: true, speech_db: -20, voz: { hay: true, idioma: "de", probabilidad: 0.98 } }, "de", true).keep).toBe(true);
  });
  it("el «Okay, fine.» en inglés que Wan copió de la referencia se quita", () => {
    expect(keepClipVoice({ ok: true, speech_db: -18, voz: { hay: true, idioma: "en", probabilidad: 0.95 } }, "de", undefined)).toEqual({ keep: false, reason: "habla en en, no en de" });
  });
  it("una palabra corta de idioma dudoso («Schatz –» oída como portugués al 13 %) se queda", () => {
    expect(keepClipVoice({ ok: true, speech_db: -30, voz: { hay: false, idioma: "pt", probabilidad: 0.13 } }, "de", true).keep).toBe(true);
  });
  it("una toma sin diálogo en el desglose no lleva voz; una pista muda tampoco", () => {
    expect(keepClipVoice({ ok: true, speech_db: -10, voz: { hay: true, idioma: "de", probabilidad: 0.9 } }, "de", false).keep).toBe(false);
    expect(keepClipVoice({ ok: true, speech_db: -60, voz: { hay: false } }, "de", undefined).keep).toBe(false);
  });
});

const dirs: string[] = [];
afterEach(async () => { for (const d of dirs.splice(0)) await fs.rm(d, { recursive: true, force: true }); });

const ff = (...args: string[]) => execFileSync("ffmpeg", ["-v", "error", "-nostdin", "-y", ...args]);
function meanDb(file: string): number {
  const err = execFileSync("sh", ["-c", 'ffmpeg -nostdin -i "$0" -vn -af volumedetect -f null - 2>&1', file]).toString();
  const m = /mean_volume: (-?[\d.]+) dB/.exec(err);
  return m ? Number(m[1]) : -Infinity;
}
function hasAudio(file: string): boolean {
  return execFileSync("ffprobe", ["-v", "error", "-select_streams", "a", "-show_entries", "stream=index", "-of", "csv=p=0", file]).toString().trim().length > 0;
}

describe("limpieza del audio de los clips antes de montar (ffmpeg de verdad)", () => {
  it("quita la música de todos los clips, conserva la voz alemana y descarta la inglesa; nunca llama a nadie de pago", async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "voz-nativa-"));
    dirs.push(dir);
    // Tres clips de 2 s con audio (lo que sería voz + música mezcladas) y uno sin audio.
    const clips = [0, 1, 2].map((i) => path.join(dir, `clip-${i}.mp4`));
    for (const clip of clips) ff("-f", "lavfi", "-i", "color=c=black:s=64x112:r=30:d=2", "-f", "lavfi", "-i", "sine=f=440:d=2", "-shortest", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", clip);
    const mute = path.join(dir, "clip-3.mp4");
    ff("-f", "lavfi", "-i", "color=c=black:s=64x112:r=30:d=2", "-c:v", "libx264", "-pix_fmt", "yuv420p", mute);
    // Separación simulada: voz fuerte, efectos casi mudos y la «música» que nunca debe volver.
    const heard: Record<number, SeparatedLike> = {
      0: { ok: true, speech_db: -20, voz: { hay: true, idioma: "de", probabilidad: 0.98 } },
      1: { ok: true, speech_db: -18, voz: { hay: true, idioma: "en", probabilidad: 0.95 } },
      2: { ok: false },
    };
    const calls: string[][] = [];
    const doblar = async (args: string[]): Promise<DoblarResult> => {
      calls.push(args);
      const i = Number(/clip-(\d+)-audio/.exec(args[1])![1]);
      const out = args[2];
      await fs.mkdir(out, { recursive: true });
      if (heard[i].ok) {
        ff("-f", "lavfi", "-i", "sine=f=300:d=2", "-af", "volume=0.9", "-ar", "48000", "-ac", "2", path.join(out, "speech.wav"));
        ff("-f", "lavfi", "-i", "anullsrc=r=48000:cl=stereo", "-t", "2", path.join(out, "sfx.wav"));
        ff("-f", "lavfi", "-i", "sine=f=900:d=2", "-ar", "48000", "-ac", "2", path.join(out, "music.wav"));
      }
      return heard[i] as DoblarResult;
    };
    const notes: string[] = [];
    const kept = await cleanNativeClipAudio({
      clips: [{ path: clips[0], speech: { text: "Bitte! Die wünsch ich mir zu Weihnachten!" } }, { path: clips[1] }, { path: clips[2] }, { path: mute }],
      language: "de", dir, doblar, notes,
    });
    expect(kept).toEqual([0]);
    expect(calls.every((c) => c[0] === "separar" && c.includes("--destino") && c.includes("de"))).toBe(true);
    expect(calls).toHaveLength(3); // el clip sin audio no se toca
    // Clip 1: voz alemana (la «voz» simulada), con sonido.
    expect(meanDb(clips[0])).toBeGreaterThan(-35);
    // Clip 2: inglés fuera y música fuera → solo los efectos (silencio).
    expect(hasAudio(clips[1]) ? meanDb(clips[1]) : -Infinity).toBeLessThan(-60);
    // Clip 3: no se pudo separar y su toma no habla (hay frases marcadas en otras tomas) → sin sonido.
    expect(hasAudio(clips[2])).toBe(false);
    expect(notes.join("\n")).toMatch(/clip 2 sin su música; sin voz \(la toma no tiene diálogo\)/);
    expect(notes.join("\n")).toMatch(/clip 3; como su toma no habla, va sin sonido/);
  }, 60_000);
});

type SeparatedLike = { ok: boolean; speech_db?: number; voz?: { hay?: boolean; idioma?: string | null; probabilidad?: number | null } };
