import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import type { ElevenLabsPort } from "@/connectors/elevenlabs";
vi.mock("@/server/media/programs", () => ({
  runProgram: vi.fn(async (_cmd: string, args: string[]) => {
    await fs.writeFile(args.at(-1)!, "media");
    return { code: 0 };
  }),
  runProgramOutput: vi.fn(async () => ({ code: 0, stdout: "6" })),
}));
import { ensureRequiredDialogue } from "@/server/videos/dialogue-fallback";
import { runProgram, runProgramOutput } from "@/server/media/programs";
const dirs: string[] = [];
afterEach(async () => { vi.clearAllMocks(); await Promise.all(dirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true }))); });
async function fixture() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "dialogue-test-")); dirs.push(dir);
  const speech = vi.fn(async () => new Uint8Array([1, 2]));
  return { dir, video: path.join(dir, "salida.mp4"), userId: 7, notes: [] as string[],
    elevenlabs: { speech } as unknown as ElevenLabsPort,
    dialogue: [1, 2].map((i) => ({ speaker: `Trabajador de Lidl ${i} (a la vez)`, text: "Was machen Sie denn da?", language: "de", startS: 2, endS: 6 })), speech };
}
it("diálogo ausente: sintetiza ambas frases con ElevenLabs, mezcla en su ventana y vuelve a comprobar", async () => {
  const input = await fixture();
  const verify = vi.fn().mockResolvedValueOnce({ ok: true, bien: false, problemas: ["0/8 palabras"] }).mockResolvedValueOnce({ ok: true, bien: true });
  await ensureRequiredDialogue({ ...input, verify });
  expect(input.speech).toHaveBeenCalledTimes(2);
  expect(input.speech).toHaveBeenCalledWith(7, { text: input.dialogue[0].text, languageCode: "de", gender: "hombre" });
  expect(verify).toHaveBeenCalledTimes(2);
  const calls = vi.mocked(runProgram).mock.calls;
  expect(calls[0][1].join(" ")).toContain("atempo=1.5");
  expect(calls[0][1].join(" ")).toContain("adelay=2000|2000");
  expect(calls[1][1].join(" ")).toContain("sidechaincompress");
  expect(input.notes.at(-1)).toContain("recuperado");
});
it("conserva el montaje con voz nativa válida sin sintetizar ni mezclar", async () => {
  const input = await fixture();
  await ensureRequiredDialogue({ ...input, verify: async () => ({ ok: true, bien: true }) });
  expect(input.speech).not.toHaveBeenCalled();
  expect(runProgram).not.toHaveBeenCalled();
});
it("acepta con aviso interno cuando Whisper sigue rechazando el respaldo", async () => {
  const input = await fixture();
  await expect(ensureRequiredDialogue({ ...input, verify: async () => ({ ok: true, bien: false }) })).resolves.toBeUndefined();
  expect(input.notes.at(-1)).toContain("montaje aceptado");
});
it("un fallo de ElevenLabs tampoco bloquea ni pregunta", async () => {
  const input = await fixture();
  input.speech.mockRejectedValue(new Error("sin servicio"));
  await expect(ensureRequiredDialogue({ ...input, verify: async () => { throw new Error("Whisper"); } })).resolves.toBeUndefined();
  expect(input.notes.at(-1)).toContain("montaje aceptado");
});


it("mezcla también cuando Seedance no dejó ninguna pista de audio", async () => {
  const input = await fixture();
  vi.mocked(runProgramOutput).mockResolvedValueOnce({ code: 0, stdout: "6", stderr: "", timedOut: false })
    .mockResolvedValueOnce({ code: 0, stdout: "6", stderr: "", timedOut: false })
    .mockResolvedValueOnce({ code: 0, stdout: "", stderr: "", timedOut: false });
  const verify = vi.fn().mockResolvedValueOnce(null).mockResolvedValueOnce({ ok: true, bien: true });
  await ensureRequiredDialogue({ ...input, verify });
  expect(vi.mocked(runProgram).mock.calls[1][1]).toContain("anullsrc=r=48000:cl=stereo");
  expect(input.notes.at(-1)).toContain("recuperado");
});
