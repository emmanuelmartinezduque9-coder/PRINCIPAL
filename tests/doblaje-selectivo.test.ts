import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { getDb, schema } from "@/db/client";
import type { EditOverride } from "@/db/schema";
import type { LlmCall, LlmGateway, LlmResult } from "@/llm/gateway";
import type { AuthUser } from "@/server/auth";
import { applyEditChange, EDIT_CHANGE_INSTRUCTIONS, saveEditChange } from "@/server/videos/cambio-montaje";
import { onlyPhrasesKey } from "@/server/videos/doblaje";
import { createVideo } from "@/server/videos/videos";
import { placeOnEdit } from "@/server/videos/voz-sobre-cancion";
import { makeProduct, makeUser } from "./helpers/fixtures";
import { truncateAll } from "./helpers/global-setup";

/** Lo que pidió Emmanuel en el vídeo 166 (lote 19), tal cual. */
const PEDIDO_166 =
  "genera la traducción al alemán con Eleven Labs solamente del \"tres, dos, uno, vamos a ver cómo sale\". Pero a partir del segundo clip no se tiene que escuchar ninguna voz. Solamente se tiene que escuchar la voz del hombre cuando está haciendo el \"tres, dos, uno, vamos a ver cómo sale\".";

/** Las frases que el doblaje sacó de su referencia (dub 155). */
const FRASES_166 = [
  { desde: 0, hasta: 1.68, texto: "Three, two, one.", tipo: "habla" },
  { desde: 1.82, hasta: 2.94, texto: "Let's see how this turns out.", tipo: "habla" },
  { desde: 2.94, hasta: 13.16, texto: "Outside is frightful, but the fire is so delightful.", tipo: "canto" },
  { desde: 20.86, hasta: 21.68, texto: "Man, it...", tipo: "habla" },
];

const result = <T,>(data: unknown): LlmResult<T> => ({ text: "", data: data as T, model: "prueba", usage: {} as never, costMicros: 0, spendEntryId: 0, ruleVersions: {}, webSources: [] });
let answer: Record<string, unknown> = {};
const calls: Array<LlmCall<unknown>> = [];
const gateway: LlmGateway = {
  async call<T>(request: LlmCall<T>): Promise<LlmResult<T>> {
    calls.push(request as LlmCall<unknown>);
    return result<T>(answer);
  },
};
const base = { rotulos: [], texto_principal: "Das perfekte Geschenk", cta: "Kommentiere „EisWerk“", cambia_cancion: false, cancion_id: null, doblar: "igual", voz: null, no_aplicable: null, resumen: "Solo se dobla la cuenta atrás." };

let dueno: AuthUser;
beforeEach(async () => {
  await truncateAll();
  calls.length = 0;
  dueno = await makeUser("dueno");
});

async function change(dub: boolean, dialogue = FRASES_166) {
  const product = await makeProduct(dueno, { name: "EisWerk" });
  return applyEditChange({
    videoId: 166, runId: 1, userId: dueno.id, productId: product.id, product: { name: "EisWerk", language: "de" },
    instruction: PEDIDO_166, cues: [], texts: { main: base.texto_principal, cta: base.cta }, song: { id: 3, title: "navideña2" }, dub, dialogue, gateway,
  });
}

describe("«¿Qué quieres cambiar?» dice qué frases se doblan (vídeo 166, 30/11/2026)", () => {
  it("Claude recibe las frases de la referencia y la regla; «solo la cuenta atrás» queda como esas dos frases", async () => {
    answer = { ...base, doblar_solo: [1, 2] };
    const changed = await change(true);
    expect(changed.onlyPhrases).toEqual([
      { desde_s: 0, hasta_s: 1.68, texto: "Three, two, one." },
      { desde_s: 1.82, hasta_s: 2.94, texto: "Let's see how this turns out." },
    ]);
    expect(changed.dub).toBeUndefined();
    const texts = (calls[0].content as Array<{ text?: string }>).map((c) => c.text ?? "").join("\n");
    expect(texts).toContain("1: 0–1.68 s, habla, «Three, two, one.»");
    expect(texts).toContain("3: 2.94–13.16 s, canto");
    expect(EDIT_CHANGE_INSTRUCTIONS).toContain("doblar_solo");
    expect(EDIT_CHANGE_INSTRUCTIONS).toContain("Funciona también con una canción elegida");
  });

  it("elegir frases en un vídeo que no se doblaba lo pasa a doblar; lista vacía vuelve a doblar todo; null no cambia nada", async () => {
    answer = { ...base, doblar_solo: [1] };
    expect((await change(false)).dub).toBe(true);
    answer = { ...base, doblar_solo: [] };
    expect((await change(true)).onlyPhrases).toBeNull();
    answer = { ...base, doblar_solo: null };
    expect((await change(true)).onlyPhrases).toBeUndefined();
    answer = { ...base, doblar_solo: [9] }; // un n que no existe: no se inventa nada
    expect((await change(true)).onlyPhrases).toBeUndefined();
  });

  it("se guarda en la ficha del vídeo (`dobladoSolo`) y se conserva lo demás", async () => {
    const product = await makeProduct(dueno, { name: "EisWerk" });
    const video = await createVideo(dueno, product.id);
    const override: EditOverride = { rotulos: null, cambios: [], pendiente: { texto: PEDIDO_166, por: dueno.id, reportId: null, at: new Date().toISOString() }, voz: [{ hablante: "hombre", genero: "hombre", energia: null, notas: "", at: "x" }] };
    answer = { ...base, doblar_solo: [1, 2] };
    const changed = await change(true);
    await saveEditChange(video.id, override, changed, false, new Date("2026-11-30T16:00:00Z"));
    const [row] = await getDb().select({ o: schema.videos.editOverride }).from(schema.videos).where(eq(schema.videos.id, video.id));
    expect(row.o?.dobladoSolo).toEqual({ frases: changed.onlyPhrases, at: "2026-11-30T16:00:00.000Z" });
    expect(row.o?.voz).toHaveLength(1);
    expect(row.o?.pendiente).toBeNull();
  });

  it("la clave de la mezcla cambia con las frases elegidas (así se vuelve a mezclar con la voz guardada)", () => {
    expect(onlyPhrasesKey(null)).toBe("");
    expect(onlyPhrasesKey([{ desde_s: 0, hasta_s: 1.68, texto: "x" }])).toBe(":solo:0-1.68");
  });
});

describe("la voz de las frases elegidas encima de la canción, en su sitio del gancho", () => {
  const plan = { frames: 300, duration_s: 10, planos: [
    { role: "hook", in_frame: 0, out_frame: 195, speed: 1, start_s: 0, end_s: 6.5 },
    { role: "body", in_frame: 301, out_frame: 481, speed: 1, start_s: 6.5, end_s: 10 },
  ] };

  it("con el gancho desde el principio de la referencia, cada frase suena en su mismo segundo", () => {
    const placed = placeOnEdit([{ desde_s: 0, hasta_s: 1.68, texto: "Three, two, one." }, { desde_s: 1.82, hasta_s: 2.94, texto: "Let's see" }], plan);
    expect(placed.tramos.map((t) => t.en)).toEqual([0, 1.82]);
    expect(placed.fuera).toEqual([]);
  });

  it("con el gancho recortado o acelerado se corrige; una frase fuera del gancho no se coloca", () => {
    const fast = { ...plan, planos: [{ role: "hook", in_frame: 30, out_frame: 195, speed: 1.1, start_s: 0, end_s: 5 }] };
    const placed = placeOnEdit([{ desde_s: 2.1, hasta_s: 3, texto: "a" }, { desde_s: 20.86, hasta_s: 21.68, texto: "Man, it..." }], fast);
    expect(placed.tramos[0].en).toBeCloseTo((2.1 - 1) / 1.1, 3);
    expect(placed.fuera).toEqual([{ desde: 20.86, hasta: 21.68, texto: "Man, it..." }]);
  });
});
