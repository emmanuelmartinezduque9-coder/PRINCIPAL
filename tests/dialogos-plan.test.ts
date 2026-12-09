import { beforeEach, describe, expect, it, vi } from "vitest";
import type { LlmGateway } from "@/llm/gateway";
import { briefOf } from "@/server/videos/brief";
const saved = vi.hoisted(() => new Map<string, unknown>());
vi.mock("@/jobs/steps", () => ({ runStep: async (_ctx: unknown, key: string, fn: () => Promise<unknown>) => {
  if (!saved.has(key)) saved.set(key, await fn());
  return saved.get(key);
} }));
import { ensureCardPlan, fixStoreNames, modelsNamedIn, requestedModelOf, SONG_IN_EDIT } from "@/server/videos/card-plan";
import { dialogueFromShots, requiredDialogue, spokenText } from "@/server/videos/dialogue-contract";
import { segmentModel, segmentPrompt, NO_MUSIC_SONG_IN_EDIT, type NarrativeSegment } from "@/server/videos/segment-plan";
import { speechVoice, nativeVoices } from "@/connectors/elevenlabs/adapter";
import { MOTION_TRANSFER, SEEDANCE, WAN_PRIME } from "@/lib/clip-models";

const ctx = { jobName: "video.desglose", userId: 1, productId: 2 };
beforeEach(() => saved.clear());

const segment = (over: Partial<NarrativeSegment> & { dialogue?: NarrativeSegment["audio"]["dialogue"]; music?: string } = {}): NarrativeSegment => ({
  id: "S1", function: "gancho", startS: 0, endS: 3, requirementIds: [1], requirements: ["cita"], requestedModel: null, references: [], evidence: [], dependencies: [],
  visibleResult: "r", verification: "v", prompt: "p", part: "whole",
  audio: { dialogue: over.dialogue ?? [], ambience: "salón", music: over.music ?? "La misma música/canción de la referencia" }, ...over,
});
const plan = (segments: NarrativeSegment[]) => ({ version: 1, orders: [{ id: 1, text: "o", phases: ["clip"], verification: "v" }], bodySource: "generated", segments });

describe("acotaciones: nunca se leen en voz alta (vídeos 298 y 314)", () => {
  it("quita paréntesis y corchetes; una risa sola es no verbal", () => {
    expect(spokenText("(lachen laut)")).toBe("");
    expect(spokenText("(carcajadas, sin palabras)")).toBe("");
    expect(spokenText("Hahaha!")).toBe("");
    expect(spokenText("(lacht schallend) Hahaha… da! Da!")).toBe("Hahaha… da! Da!");
    expect(spokenText("[risas] Frohe Weihnachten! *lacht*")).toBe("Frohe Weihnachten!");
  });
  it("el contrato del montaje no exige las acotaciones", () => {
    const lines = requiredDialogue(plan([segment({ dialogue: [
      { speaker: "mujer", silent: false, language: "de", text: "Frohe Weihnachten! Für dich." },
      { speaker: "familia", silent: false, language: "de", text: "(lachen laut)" },
    ] })]));
    expect(lines.map((l) => l.text)).toEqual(["Frohe Weihnachten! Für dich."]);
  });
  it("el prompt del clip no dicta la acotación como frase", () => {
    const prompt = segmentPrompt([segment({ dialogue: [{ speaker: "familia", silent: false, language: "de", text: "(lachen laut)" }] })]);
    expect(prompt).not.toContain("lachen laut");
    expect(prompt).toContain("without words");
  });
});

describe("idioma del producto (vídeo 123)", () => {
  it("una línea en otro idioma no se exige ni se sintetiza; los nombres de idioma valen como código", () => {
    const p = plan([segment({ dialogue: [
      { speaker: "chica", silent: false, language: "es", text: "1, 2, 3, vamos a ver cómo sale" },
      { speaker: "chico", silent: false, language: "German", text: "Mal sehen!" },
    ] })]);
    expect(requiredDialogue(p, "de")).toEqual([expect.objectContaining({ text: "Mal sehen!", language: "de" })]);
  });
  it("el plan traduce al idioma del anuncio lo que el dueño dicta en otro", async () => {
    const llmPlan = plan([segment({ dialogue: [{ speaker: "chica", silent: false, language: "es", text: "1, 2, 3, vamos a ver cómo sale" }] })]);
    const call = vi.fn(async (request: { stepKey?: string }) => request.stepKey?.endsWith(":idioma") ? { data: { texts: ["Eins, zwei, drei – mal sehen, wie es aussieht!"] } } : { data: llmPlan });
    const brief = briefOf({ kind: "desde_cero", avatarMode: "automatico", note: "Dice 1, 2, 3, vamos a ver cómo sale", adaptation: "idea", productNotes: null, answers: null, hookSeconds: null });
    const out = await ensureCardPlan(ctx, { id: 123, cutsMs: null, segmentDurationMs: 6000, clipModel: SEEDANCE, conceptLanguage: "de", conceptDestination: { name: "KreuzKapuze", language: "de", countries: ["DE"] } }, brief, { call } as unknown as LlmGateway);
    expect(out.segments?.[0].audio.dialogue[0]).toEqual(expect.objectContaining({ language: "de", text: "Eins, zwei, drei – mal sehen, wie es aussieht!" }));
    expect(JSON.stringify(call.mock.calls[0][0])).toContain("SIEMPRE el idioma del anuncio (de)");
  });
});

describe("una sola fuente de la frase en «desde cero» (vídeo 301)", () => {
  it("el montaje exige la frase pedida al clip de cada toma, a su tiempo", () => {
    const lines = dialogueFromShots([
      { durationMs: 2000, speech: { text: "Schatz –", gender: "mujer" } },
      { durationMs: 1500 },
      { durationMs: 2500, speech: { text: "Bitte! Die wünsch ich mir zu Weihnachten!", gender: "mujer" } },
      { durationMs: 1000, speech: { text: "(lacht)", gender: "hombre" } },
    ], "de");
    expect(lines).toEqual([
      { speaker: "mujer", gender: "mujer", language: "de", text: "Schatz –", startS: 0, endS: 2 },
      { speaker: "mujer", gender: "mujer", language: "de", text: "Bitte! Die wünsch ich mir zu Weihnachten!", startS: 3.5, endS: 6 },
    ]);
  });
  it("el prompt del clip de una toma no repite otra redacción del diálogo del plan", () => {
    const prompt = segmentPrompt([segment({ dialogue: [{ speaker: "mujer", silent: false, language: "de", text: "Leute, das müsst ihr unbedingt sehen!" }] })], undefined, { spokenByShot: true, songInEdit: true });
    expect(prompt).not.toContain("Leute");
  });
});

describe("música: la canción se añade en el montaje (vídeo 299)", () => {
  it("con canción en el montaje el prompt del clip pide sin música", () => {
    const prompt = segmentPrompt([segment()], undefined, { songInEdit: true });
    expect(prompt).toContain(`Music: ${NO_MUSIC_SONG_IN_EDIT}`);
    expect(prompt).not.toContain("referencia");
  });
  it("sin canción elegida se respeta lo que diga el plan", () => {
    expect(segmentPrompt([segment()])).toContain("Music: La misma música/canción de la referencia");
  });
  it("el plan de «desde cero» se guarda sin la música de la referencia", async () => {
    const call = vi.fn(async () => ({ data: plan([segment()]) }));
    const brief = briefOf({ kind: "desde_cero", avatarMode: "automatico", note: null, adaptation: "idea con la música de la referencia", productNotes: null, answers: null, hookSeconds: null });
    const out = await ensureCardPlan(ctx, { id: 299, cutsMs: null, segmentDurationMs: 6000, clipModel: SEEDANCE }, brief, { call } as unknown as LlmGateway);
    expect(out.segments?.[0].audio.music).toBe(SONG_IN_EDIT);
  });
  it("con canción elegida en una réplica, también", async () => {
    const call = vi.fn(async () => ({ data: plan([segment()]) }));
    const brief = briefOf({ kind: "replicar", avatarMode: "automatico", note: "cambia la caja", adaptation: null, productNotes: null, answers: null, hookSeconds: null });
    const out = await ensureCardPlan(ctx, { id: 300, cutsMs: null, segmentDurationMs: 6000, clipModel: SEEDANCE, songId: 7 }, brief, { call } as unknown as LlmGateway);
    expect(out.segments?.[0].audio.music).toBe(SONG_IN_EDIT);
  });
});

describe("modelo pedido por tramo en la tarjeta (vídeos 286, 287, 125, 127)", () => {
  it("reconoce los modelos aunque lleven erratas", () => {
    expect([...modelsNamedIn("el gancho con Seedance 2.5 usando el concepto 1,2,3 y el resto con gentjutusu motion trnsfer")].sort()).toEqual([MOTION_TRANSFER, SEEDANCE].sort());
    expect(modelsNamedIn("replica los dos primeros clips con Genjutsu, el resto con 2.5")).toEqual(new Set([MOTION_TRANSFER, SEEDANCE]));
    expect(modelsNamedIn("gancho con gentjutsu")).toEqual(new Set([MOTION_TRANSFER]));
    expect(modelsNamedIn("hazlo con wan")).toEqual(new Set([WAN_PRIME]));
    expect(modelsNamedIn("que dure 2,5 segundos")).toEqual(new Set());
    expect(modelsNamedIn("cambia la caja por la mía")).toEqual(new Set());
  });
  it("traduce el nombre libre del redactor al id del modelo", () => {
    expect(requestedModelOf("Genjutsu Motion Transfer")).toBe(MOTION_TRANSFER);
    expect(requestedModelOf("gentjutusu motion trnsfer")).toBe(MOTION_TRANSFER);
    expect(requestedModelOf("Seedance 2.5")).toBe(SEEDANCE);
    expect(requestedModelOf(SEEDANCE)).toBe(SEEDANCE);
    expect(requestedModelOf("cualquiera")).toBeNull();
  });
  it("286: el modelo del tramo no se anula aunque la cita del redactor no lo contenga", async () => {
    const note = "el gancho con Seedance 2.5 usando el concepto 1,2,3 y el resto con gentjutusu motion trnsfer";
    const llmPlan = { version: 1, bodySource: "reference", orders: [{ id: 1, text: "gancho Seedance", phases: ["clip"], verification: "v" }, { id: 2, text: "resto Genjutsu", phases: ["clip"], verification: "v" }], segments: [
      segment({ id: "S1", requirementIds: [1], requirements: ["gancho 1,2,3"], requestedModel: "Seedance 2.5", part: "opening", music: "ref" }),
      segment({ id: "S2", startS: 3, endS: 8, requirementIds: [2], requirements: ["el resto"], requestedModel: "Genjutsu Motion Transfer", part: "body", music: "ref" }),
    ] };
    const call = vi.fn(async () => ({ data: llmPlan }));
    const brief = briefOf({ kind: "replicar", avatarMode: "automatico", note, adaptation: null, productNotes: null, answers: null, hookSeconds: null });
    const out = await ensureCardPlan(ctx, { id: 286, cutsMs: [3000], segmentDurationMs: 8000, clipModel: "auto" }, brief, { call } as unknown as LlmGateway);
    expect(out.segments?.map((s) => [s.requestedModel, s.effectiveModel])).toEqual([[SEEDANCE, SEEDANCE], [MOTION_TRANSFER, MOTION_TRANSFER]]);
  });
  it("un modelo que la tarjeta no nombra se sigue anulando", async () => {
    const llmPlan = { ...plan([segment({ requestedModel: "wan3_0_prime" })]) };
    const call = vi.fn(async () => ({ data: llmPlan }));
    const brief = briefOf({ kind: "replicar", avatarMode: "automatico", note: "cambia la caja", adaptation: null, productNotes: null, answers: null, hookSeconds: null });
    const out = await ensureCardPlan(ctx, { id: 1, cutsMs: null, segmentDurationMs: 8000, clipModel: "auto" }, brief, { call } as unknown as LlmGateway);
    expect(out.segments?.[0].requestedModel).toBeNull();
  });
  it("«desde cero» respeta el Genjutsu pedido para un tramo, sin preguntar; el resto sigue con el de la tarjeta", () => {
    expect(segmentModel({ kind: "desde_cero", choice: SEEDANCE, requestedModel: MOTION_TRANSFER, part: "body", bodySource: "generated" }).model).toBe(MOTION_TRANSFER);
    expect(segmentModel({ kind: "desde_cero", choice: WAN_PRIME, requestedModel: SEEDANCE, part: "whole", bodySource: "generated" }).model).toBe(WAN_PRIME);
    expect(segmentModel({ kind: "desde_cero", choice: SEEDANCE, requestedModel: null, part: "opening", bodySource: "generated" }).model).toBe(SEEDANCE);
  });
});

describe("tiendas con erratas de la tarjeta (vídeo 195)", () => {
  it("LDIL → Lidl antes de ir al redactor; las palabras corrientes no se tocan", () => {
    expect(fixStoreNames("cambia el supermercado por LDIL")).toBe("cambia el supermercado por Lidl");
    expect(fixStoreNames("una tienda ACCION y otra ALID")).toBe("una tienda Action y otra Aldi");
    expect(fixStoreNames("la acción de abrir, precio neto, en Lidl y dm")).toBe("la acción de abrir, precio neto, en Lidl y dm");
    expect(fixStoreNames(null)).toBeNull();
  });
  it("al redactor le llega Lidl y la clave del plan guardado no cambia", async () => {
    const call = vi.fn(async (_request: unknown) => ({ data: { version: 1, bodySource: "reference", orders: [{ id: 1, text: "Lidl", phases: ["imagen"], verification: "v" }] } }));
    const brief = briefOf({ kind: "replicar", avatarMode: "automatico", note: "cambia el supermercado por LDIL", adaptation: null, productNotes: null, answers: null, hookSeconds: null });
    await ensureCardPlan(ctx, { id: 195, cutsMs: null, segmentDurationMs: 8000 }, brief, { call } as unknown as LlmGateway);
    const sent = JSON.stringify(call.mock.calls[0][0]);
    expect(sent).toContain("por Lidl");
    expect(sent).not.toContain("LDIL");
    expect([...saved.keys()][0]).toMatch(/^video\.plan-tarjeta:v3:195:/);
  });
});

describe("voz de ElevenLabs según el idioma del producto", () => {
  const natives = nativeVoices('{"de":{"mujer":"DeMujerVoz0001","hombre":"DeHombreVoz001"},"xx":"roto"}');
  it("usa la voz nativa configurada para el idioma y género", () => {
    expect(speechVoice({ gender: "mujer", languageCode: "de" }, natives)).toBe("DeMujerVoz0001");
    expect(speechVoice({ gender: "hombre", languageCode: "de-DE" }, natives)).toBe("DeHombreVoz001");
  });
  it("sin voz configurada para ese idioma, la de siempre; un JSON roto no rompe nada", () => {
    expect(speechVoice({ gender: "mujer", languageCode: "fr" }, natives)).toBe("21m00Tcm4TlvDq8ikWAM");
    expect(nativeVoices("{no json")).toEqual({});
  });
});

// Vídeo 6 de BecherWacht (09/12/2026): un plan guardado antes de normalizar tenía «gentjutsu motion transfer» en texto
// y el lote se paraba con «El modelo pedido para la apertura y el cuerpo no admite esta combinación».
describe("plan guardado con el modelo en texto", () => {
  it("se lee con el id del modelo", async () => {
    const { cardPlanOf } = await import("@/server/videos/card-plan");
    const segment = { id: "s2", part: "body", startS: 3.4, endS: 4.4, function: "Cuerpo", requirements: [], requirementIds: [1], references: [], dependencies: [], verification: "", prompt: "", visibleResult: "", evidence: [], audio: { dialogue: [], ambience: "", music: "" }, requestedModel: "gentjutsu motion transfer" };
    const plan = cardPlanOf({ cardPlan: { version: 1, orders: [], bodySource: "reference", segments: [segment, { ...segment, id: "s1", part: "opening", requestedModel: SEEDANCE }] } });
    expect(plan?.segments?.map((s) => s.requestedModel)).toEqual([MOTION_TRANSFER, SEEDANCE]);
  });
});
