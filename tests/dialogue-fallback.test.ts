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
  // La canción no baja cuando hablan (Emmanuel, 23/12/2026).
  expect(calls[1][1].join(" ")).not.toContain("sidechaincompress");
  expect(calls[1][1].join(" ")).toContain("[base][vo]amix");
  expect(input.notes.at(-1)).toContain("recuperado");
});
it("conserva el montaje con voz nativa válida sin sintetizar ni mezclar", async () => {
  const input = await fixture();
  await ensureRequiredDialogue({ ...input, verify: async () => ({ ok: true, bien: true }) });
  expect(input.speech).not.toHaveBeenCalled();
  expect(runProgram).not.toHaveBeenCalled();
});
it("no da por bueno en silencio cuando Whisper sigue rechazando el respaldo: pasa al revisor", async () => {
  const input = await fixture();
  await expect(ensureRequiredDialogue({ ...input, verify: async () => ({ ok: true, bien: false }) })).resolves.toBe("sin_confirmar");
  expect(input.notes.at(-1)).toContain("sin confirmar");
  expect(input.notes.join(" ")).not.toContain("aceptado");
});
it("un fallo de ElevenLabs tampoco bloquea ni pregunta", async () => {
  const input = await fixture();
  input.speech.mockRejectedValue(new Error("sin servicio"));
  await expect(ensureRequiredDialogue({ ...input, verify: async () => { throw new Error("Whisper"); } })).resolves.toBe("sin_confirmar");
  expect(input.notes.at(-1)).toContain("pasa al revisor");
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

it("233: si en la ventana ya habla alguien en el idioma, no pega una segunda voz encima", async () => {
  const input = await fixture();
  const line = { speaker: "chico", text: "Drei, zwei, eins, mal sehen", language: "de", startS: 0, endS: 3 };
  const verify = vi.fn().mockResolvedValue({ ok: true, bien: false, problemas: ["0/5 palabras"], comprobadas: [{ requisito: line, frases: [{ idioma: "de", texto: "3, 2, 1 mal sehen wie es rauskommt", prob: 0.9 }] }] });
  await expect(ensureRequiredDialogue({ ...input, dialogue: [line], verify })).resolves.toBe("sin_confirmar");
  expect(input.speech).not.toHaveBeenCalled();
  expect(runProgram).not.toHaveBeenCalled();
  expect(input.notes.join(" ")).toContain("no se pega otra voz encima");
});
it("solo sintetiza las ventanas sin voz; la letra de una canción en otro idioma no cuenta como voz", async () => {
  const input = await fixture();
  const hablada = { speaker: "mujer", text: "Schatz", language: "de", startS: 0, endS: 2 };
  const muda = { speaker: "mujer", text: "Bitte, die wünsch ich mir", language: "de", startS: 3, endS: 6 };
  const verify = vi.fn().mockResolvedValueOnce({ ok: true, bien: false, comprobadas: [
    { requisito: hablada, frases: [{ idioma: "de", texto: "Schatz, schau mal", prob: 0.9 }] },
    { requisito: muda, frases: [{ idioma: "en", texto: "jingle bell swing", prob: 0.8 }] },
  ] }).mockResolvedValueOnce({ ok: true, bien: true });
  await ensureRequiredDialogue({ ...input, dialogue: [hablada, muda], verify });
  expect(input.speech).toHaveBeenCalledTimes(1);
  expect(input.speech).toHaveBeenCalledWith(7, { text: "Bitte, die wünsch ich mir", languageCode: "de", gender: "mujer" });
});
it("298/314: nunca lee las acotaciones de una ficha antigua", async () => {
  const input = await fixture();
  const verify = vi.fn().mockResolvedValueOnce({ ok: true, bien: false }).mockResolvedValueOnce({ ok: true, bien: true });
  await ensureRequiredDialogue({ ...input, dialogue: [
    { speaker: "familia", text: "(lachen laut)", language: "de", startS: 4, endS: 6 },
    { speaker: "mujer", text: "(lacht) Frohe Weihnachten!", language: "de", startS: 0, endS: 2 },
  ], verify });
  expect(input.speech).toHaveBeenCalledTimes(1);
  expect(input.speech).toHaveBeenCalledWith(7, { text: "Frohe Weihnachten!", languageCode: "de", gender: "mujer" });
});
it("solo acotaciones: ni comprueba ni sintetiza", async () => {
  const input = await fixture();
  const verify = vi.fn();
  await expect(ensureRequiredDialogue({ ...input, dialogue: [{ speaker: "x", text: "(risas)", language: "de", startS: 0, endS: 2 }], verify })).resolves.toBe("comprobado");
  expect(verify).not.toHaveBeenCalled();
  expect(input.speech).not.toHaveBeenCalled();
});
