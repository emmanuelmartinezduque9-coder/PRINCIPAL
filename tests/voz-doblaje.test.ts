import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { getDb, schema } from "@/db/client";
import type { EditOverride } from "@/db/schema";
import type { LlmCall, LlmGateway, LlmResult } from "@/llm/gateway";
import type { AuthUser } from "@/server/auth";
import { applyEditChange, changeSummary, EDIT_CHANGE_INSTRUCTIONS, mergeVoiceDirections, saveEditChange } from "@/server/videos/cambio-montaje";
import { createVideo, getVideoFor } from "@/server/videos/videos";
import { directionFor, directionsKey, fixDubbedVoice, mergeWindows } from "@/server/videos/voz-doblaje";
import { createFakeElevenLabs } from "@/connectors/elevenlabs/fake";
import { SPEECH_VOICES, speechSettings, speechVoice } from "@/connectors/elevenlabs/adapter";
import { makeProduct, makeUser } from "./helpers/fixtures";
import { truncateAll } from "./helpers/global-setup";

/** Lo que pidió Emmanuel en el vídeo 165 (lote 18), tal cual. */
const PEDIDO_165 =
  "la voz de la mujer en el video traducido parece la de un hombre y como susurrado, no imita la emocion del video de referencia y no le pone la voz de una mujer";

const result = <T,>(data: unknown): LlmResult<T> => ({ text: "", data: data as T, model: "prueba", usage: {} as never, costMicros: 0, spendEntryId: 0, ruleVersions: {}, webSources: [] });

let answer: Record<string, unknown> = {};
const calls: Array<LlmCall<unknown>> = [];
const gateway: LlmGateway = {
  async call<T>(request: LlmCall<T>): Promise<LlmResult<T>> {
    calls.push(request as LlmCall<unknown>);
    return result<T>(answer);
  },
};
const base = { rotulos: [], texto_principal: "Das wird das BELIEBTESTE Geschenk", cta: "Kommentiere „EisWerk“", cambia_cancion: false, cancion_id: null };

let dueno: AuthUser;
beforeEach(async () => {
  await truncateAll();
  calls.length = 0;
  dueno = await makeUser("dueno");
});

async function change(dub: boolean) {
  const product = await makeProduct(dueno, { name: "EisWerk" });
  return applyEditChange({
    videoId: 165,
    runId: 1,
    userId: dueno.id,
    productId: product.id,
    product: { name: "EisWerk", language: "de" },
    instruction: PEDIDO_165,
    cues: [],
    texts: { main: base.texto_principal, cta: base.cta },
    song: null,
    dub,
    gateway,
  });
}

describe("«¿Qué quieres cambiar?» sobre la voz del doblaje (vídeo 165, 30/11/2026)", () => {
  it("el pedido real se convierte en indicaciones de voz: rehacer la voz de la mujer, de mujer y con energía; no «doblar sí»", async () => {
    answer = {
      ...base,
      doblar: "igual",
      voz: { indicaciones: [{ hablante: "mujer", genero: "mujer", energia: "alta", notas: "que no susurre y que imite la emoción de la referencia" }] },
      no_aplicable: null,
      resumen: "Rehago la voz doblada de la mujer: voz de mujer, con la emoción de la referencia y sin susurrar.",
    };
    const changed = await change(true);
    expect(changed.dub).toBeUndefined();
    expect(changed.voice).toEqual([{ hablante: "mujer", genero: "mujer", energia: "alta", notas: "que no susurre y que imite la emoción de la referencia" }]);
    expect(changed.notApplied).toBeNull();
    // A Claude le llega el pedido tal cual y la regla de que «doblar sí» no rehace la voz.
    expect(String((calls[0].content as Array<{ text?: string }>).at(-1)?.text)).toContain(PEDIDO_165);
    expect(EDIT_CHANGE_INSTRUCTIONS).toContain("no sirve para rehacer la voz");
    expect(EDIT_CHANGE_INSTRUCTIONS).toContain("Nunca des por hecho algo que no está en estos campos");
  });

  it("lo que no se puede aplicar no se da por hecho: se dice en una frase", async () => {
    answer = { ...base, doblar: "si", voz: null, no_aplicable: "Cambiar la cara de la mujer no se hace en el montaje.", resumen: "No cambio nada." };
    const changed = await change(true);
    expect(changed.voice).toBeUndefined();
    expect(changeSummary(changed)).toBe("No cambio nada. — No se pudo aplicar: Cambiar la cara de la mujer no se hace en el montaje.");
  });

  it("sin doblaje no hay voz doblada que rehacer: se dice, no se guarda como hecho", async () => {
    answer = { ...base, doblar: "igual", voz: { indicaciones: [{ hablante: "mujer", genero: "mujer", energia: null, notas: "" }] }, no_aplicable: null, resumen: "Voz de mujer." };
    const changed = await change(false);
    expect(changed.voice).toBeUndefined();
    expect(changed.notApplied).toMatch(/solo se puede cambiar en un vídeo con el diálogo traducido/);
  });

  it("las indicaciones se guardan en el vídeo, se acumulan por hablante y no se pierde lo demás del vídeo", async () => {
    const product = await makeProduct(dueno, { name: "EisWerk" });
    const video = await createVideo(dueno, product.id);
    const override: EditOverride = { pendiente: { texto: PEDIDO_165, por: dueno.id, reportId: null, at: "2026-11-30T08:50:00.000Z" }, rotulos: null, cambios: [], ganchoHastaS: 3.5 };
    const changed = { cues: [], cuesInOutput: false, texts: { main: "a", cta: "b" }, songId: undefined, dub: undefined, notApplied: null, summary: "Voz de mujer.", voice: [{ hablante: "mujer" as const, genero: "mujer" as const, energia: "alta" as const, notas: "sin susurrar" }] };
    await saveEditChange(video.id, override, changed, false, new Date("2026-11-30T08:51:00Z"));
    let saved = (await getVideoFor(dueno, video.id)).editOverride!;
    expect(saved.ganchoHastaS).toBe(3.5);
    expect(saved.voz).toEqual([{ hablante: "mujer", genero: "mujer", energia: "alta", notas: "sin susurrar", at: "2026-11-30T08:51:00.000Z" }]);
    expect(saved.cambios.at(-1)?.resumen).toBe("Voz de mujer.");
    // Otro hablante se suma; el mismo hablante, la última manda.
    await saveEditChange(video.id, { ...saved, pendiente: { texto: "el hombre más calmado", por: dueno.id, reportId: null, at: "x" } }, { ...changed, voice: [{ hablante: "hombre", genero: null, energia: "calma", notas: "" }] }, false, new Date("2026-11-30T09:00:00Z"));
    await saveEditChange(video.id, { ...(await getVideoFor(dueno, video.id)).editOverride!, pendiente: { texto: "la mujer normal", por: dueno.id, reportId: null, at: "y" } }, { ...changed, voice: [{ hablante: "mujer", genero: "mujer", energia: "normal", notas: "" }] }, false, new Date("2026-11-30T09:10:00Z"));
    saved = (await getVideoFor(dueno, video.id)).editOverride!;
    expect(saved.voz?.map((d) => `${d.hablante}:${d.energia}`)).toEqual(["hombre:calma", "mujer:normal"]);
    const [row] = await getDb().select({ id: schema.videos.id }).from(schema.videos).where(eq(schema.videos.id, video.id));
    expect(row.id).toBe(video.id);
  });

  it("«la canción se escucha distorsionada, no separas bien la música del diálogo» rehace la mezcla con el separador fuerte", async () => {
    answer = { ...base, doblar: "igual", voz: null, separacion_fuerte: true, no_aplicable: null, resumen: "Rehago la mezcla del doblaje con el separador fuerte." };
    const changed = await change(true);
    expect(changed.strongSeparation).toBe(true);
    expect(EDIT_CHANGE_INSTRUCTIONS).toContain("separacion_fuerte: true si el cambio dice que la música o la canción suena distorsionada");
    answer = { ...answer, separacion_fuerte: true };
    expect((await change(false)).strongSeparation).toBeUndefined();
  });

  it("«todos» sustituye a todas las indicaciones anteriores", () => {
    const now = new Date("2026-11-30T10:00:00Z");
    const before = mergeVoiceDirections([], [{ hablante: "mujer", genero: "mujer", energia: "alta", notas: "" }, { hablante: "hombre", genero: "hombre", energia: null, notas: "" }], now);
    expect(mergeVoiceDirections(before, [{ hablante: "todos", genero: null, energia: "calma", notas: "" }], now).map((d) => d.hablante)).toEqual(["todos"]);
  });
});

describe("rehacer la voz doblada (voz-doblaje.ts)", () => {
  it("une las ventanas que se solapan (las dos frases del 165: 0–2,7 s y 1,05–4,25 s)", () => {
    expect(mergeWindows([[1.05, 4.25], [0, 2.7], [6, 7], [7, 8]])).toEqual([[0, 4.25], [6, 7], [7, 8]]);
  });

  it("la indicación de cada hablante: la suya, si no la de «todos», y sin saber quién habla solo si hay una", () => {
    const d = (hablante: "mujer" | "hombre" | "todos") => ({ hablante, genero: null, energia: null, notas: hablante, at: "" });
    expect(directionFor([d("hombre"), d("mujer")], "mujer")?.notas).toBe("mujer");
    expect(directionFor([d("todos")], "hombre")?.notas).toBe("todos");
    expect(directionFor([d("mujer")], "hombre")).toBeNull();
    expect(directionFor([d("mujer")], null)?.notas).toBe("mujer");
    expect(directionsKey([])).toBe("");
    expect(directionsKey([d("mujer")])).not.toBe(directionsKey([{ ...d("mujer"), at: "otra" }]));
  });

  function fakeDoblar(bad: boolean, after: "bien" | "mal" = "bien") {
    const seen: string[][] = [];
    return {
      seen,
      doblar: async (args: string[]) => {
        seen.push(args);
        if (args[0] === "voces") {
          const rehecha = args[3].endsWith("voz-rehecha.wav");
          const windows = args.slice(args.indexOf("--ventanas") + 1).map((w) => w.split(":").map(Number));
          const woman = { f0: 275, con_tono: 0.67, db: -19, genero: "mujer", susurro: false };
          const whisper = { f0: null, con_tono: 0, db: -16, genero: null, susurro: true };
          const dubbed = rehecha ? (after === "bien" ? { ...woman, f0: 240 } : { f0: 110, con_tono: 0.7, db: -15, genero: "hombre", susurro: false }) : bad ? whisper : woman;
          return { ok: true, ventanas: windows.map(([a, b]) => ({ desde: a, hasta: b, original: woman, doblada: dubbed, mal: !rehecha && bad ? ["el doblaje sale susurrado (casi sin tono) y la referencia no"] : [] })) };
        }
        return { ok: true };
      },
    };
  }
  const lines: LlmGateway = { call: async <T,>() => result<T>({ lineas: [{ n: 1, texto: "Oh mein Gott, das ist perfekt für mich! Ich hab's!", energia: "alta" }] }) };
  const phrases = [
    { desde: 0, hasta: 2.7, texto: "Oh my god, this is perfect for me.", tipo: "habla" },
    { desde: 1.05, hasta: 4.25, texto: "I got it.", tipo: "habla" },
  ];
  type FixInput = Parameters<typeof fixDubbedVoice>[0];
  const input = (over: Pick<FixInput, "doblar" | "elevenlabs">): FixInput => ({
    videoId: 165, userId: 1, dir: "/tmp", stems: "/tmp/doblaje", dub: "/tmp/dub.mp4", windows: [[0, 2.7], [1.05, 4.25]] as Array<[number, number]>,
    phrases, target: { code: "deu", name: "alemán", iso6391: "de" }, directions: [], gateway: lines, notes: [], ...over,
  });

  it("el caso real del 165: voz susurrada → una sola frase nueva de mujer, con energía alta, en 0–4,25 s", async () => {
    const el = createFakeElevenLabs();
    const { doblar, seen } = fakeDoblar(true);
    const fixed = await fixDubbedVoice(input({ doblar, elevenlabs: el.port }));
    expect(fixed.file).toBe("/tmp/voz-rehecha.wav");
    expect(fixed.failed).toEqual([]);
    expect(el.calls.filter((c) => c.method === "speech").map((c) => c.args.speech)).toEqual([{ text: "Oh mein Gott, das ist perfekt für mich! Ich hab's!", gender: "mujer", energy: "alta", languageCode: "de" }]);
    expect(seen.find((a) => a[0] === "colocar")).toEqual(["colocar", "/tmp/voz-rehecha.wav", "/tmp/voz-nueva-1.mp3=0:4.25", "--base", "/tmp/dub.mp4"]);
    expect(fixed.record[0]).toMatchObject({ desde: 0, hasta: 4.25, genero: "mujer", energia: "alta", despues: { genero: "mujer", susurro: false } });
    expect(fixed.characters).toBeGreaterThan(20);
  });

  it("si la voz ya es la de la referencia y nadie pidió nada, no se gasta nada", async () => {
    const el = createFakeElevenLabs();
    const fixed = await fixDubbedVoice(input({ doblar: fakeDoblar(false).doblar, elevenlabs: el.port }));
    expect(fixed.file).toBeNull();
    expect(el.calls).toEqual([]);
  });

  it("si la voz nueva sigue sin cuadrar, se dice (nunca se da por arreglada)", async () => {
    const el = createFakeElevenLabs();
    const fixed = await fixDubbedVoice(input({ doblar: fakeDoblar(true, "mal").doblar, elevenlabs: el.port }));
    expect(fixed.failed).toEqual([expect.stringMatching(/sigue sin cuadrar \(hombre/)]);
  });

  it("las voces: de mujer con energía alta, una voz expresiva distinta de la de siempre; más rango emocional cuanta más energía", () => {
    expect(speechVoice({ gender: "mujer", energy: "alta" })).toBe(SPEECH_VOICES.mujer.alta);
    expect(speechVoice({ gender: "mujer" })).toBe(SPEECH_VOICES.mujer.siempre);
    expect(speechVoice({ gender: "hombre", energy: "alta" })).not.toBe(speechVoice({ gender: "mujer", energy: "alta" }));
    expect(speechSettings("alta").stability).toBeLessThan(speechSettings("calma").stability);
  });
});
