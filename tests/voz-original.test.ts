import { expect, it, vi } from "vitest";
import { keepOriginalVoice, keepsReferenceVoice, silencesVoice, voiceWindows } from "../src/server/videos/voz-original";

// EisWerk, vídeo 130 (16/12/2026): réplica con Genjutsu y «navideña2»; la referencia abre en alemán con una cuenta atrás.
const heard = { desde: 0, hasta: 3.92, texto: "Eins, zwei, drei. Mal sehen, wie es geworden ist.", tipo: "habla" };
const applied = { frames: 480, duration_s: 16, planos: [{ role: "replica", in_frame: 0, out_frame: 480, speed: 1, start_s: 0, end_s: 16 }] };
const base = { kind: "replicar", hasSong: true, dub: false, nativeAudio: false, personalized: false, hasConcept: false, dialogueRequired: false, changes: [] as string[] };

function run(over: { phrases?: typeof heard[]; idioma?: string; bien?: boolean } = {}) {
  const notes: string[] = [];
  const publish = vi.fn(async () => {});
  const doblar = vi.fn(async (args: string[]): Promise<unknown> => args[0] === "voz-original"
    ? { ok: true, ventanas: [{ idioma: over.idioma ?? "de" }] }
    : { ok: true, bien: over.bien ?? true, problemas: over.bien === false ? ["no se oye"] : [], tramos: [] });
  const result = keepOriginalVoice({ audio: "ref.m4a", video: "salida.mp4", dir: "/x", language: "de", songTitle: "navideña2", applied, notes, phrases: async () => over.phrases ?? [heard], doblar, publish });
  return { result, notes, publish, doblar };
}

it("con canción elegida y el clip mudo, la voz en alemán de la referencia suena en su momento", async () => {
  expect(keepsReferenceVoice(base)).toBe(true);
  const r = run();
  expect(await r.result).toBe("puesta");
  expect(r.publish).toHaveBeenCalledOnce();
  const args = r.doblar.mock.calls[1][0];
  expect(args.slice(0, 2)).toEqual(["encima", "salida.mp4"]);
  expect(args).toContain("0:4.22:0:1");
  expect(args).toContain("--elegida");
});

it("lo cantado no entra y otro idioma tampoco; un fallo deja la canción y avisa", async () => {
  expect(await run({ phrases: [{ ...heard, tipo: "canto" }] }).result).toBe("ninguna");
  const foreign = run({ idioma: "en" });
  expect(await foreign.result).toBe("ninguna");
  expect(foreign.publish).not.toHaveBeenCalled();
  const bad = run({ bien: false });
  expect(await bad.result).toBe("fallida");
  expect(bad.publish).not.toHaveBeenCalled();
  expect(bad.notes.join()).toContain("Aviso: la voz de la referencia");
});

it("no toca «Traducción», la voz nativa, «desde cero» ni lo que él pidió sin voz", () => {
  for (const change of [{ dub: true }, { nativeAudio: true }, { kind: "desde_cero" }, { hasSong: false }, { dialogueRequired: true }, { changes: ["quita la voz"] }]) expect(keepsReferenceVoice({ ...base, ...change })).toBe(false);
  expect(silencesVoice("que solo se oiga la canción")).toBe(true);
  expect(silencesVoice("el primer rótulo que diga ALDI y pon la voz")).toBe(false);
});

it("une frases seguidas para no cortar palabras", () => {
  expect(voiceWindows([{ ...heard, hasta: 2.3 }, { ...heard, desde: 2.5 }])).toHaveLength(1);
});
