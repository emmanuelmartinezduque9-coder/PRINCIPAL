import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { expect, it, vi } from "vitest";
import type { ElevenLabsPort } from "@/connectors/elevenlabs";
vi.mock("@/server/media/programs", () => ({
  runProgram: vi.fn(async (_cmd: string, args: string[]) => { await fs.writeFile(args.at(-1)!, "media"); return { code: 0 }; }),
  runProgramOutput: vi.fn(async () => ({ code: 0, stdout: "6" })),
}));
import { buildVoiceTrack } from "@/server/videos/voces-desde-cero";

// Vídeo 298: la voz de respaldo de «desde cero» se pedía sin idioma y sonaba con acento inglés.
it("la voz de ElevenLabs de «desde cero» se pide en el idioma del anuncio y nunca lee acotaciones", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "voces-idioma-"));
  const speech = vi.fn(async () => new Uint8Array([1]));
  const notes: string[] = [];
  await buildVoiceTrack({
    parts: [
      { file: "a.mp4", offsetMs: 0, durationMs: 2000, speech: { text: "(lacht) Frohe Weihnachten!", gender: "mujer" } },
      { file: "b.mp4", offsetMs: 2000, durationMs: 2000, speech: { text: "(lachen laut)", gender: "hombre" } },
    ],
    totalMs: 4000, language: "de", dir, userId: 3, notes,
    doblar: async () => ({ ok: false }) as never,
    elevenlabs: { speech } as unknown as ElevenLabsPort,
  });
  expect(speech).toHaveBeenCalledTimes(1);
  expect(speech).toHaveBeenCalledWith(3, { text: "Frohe Weihnachten!", gender: "mujer", languageCode: "de" });
  await fs.rm(dir, { recursive: true, force: true });
});
