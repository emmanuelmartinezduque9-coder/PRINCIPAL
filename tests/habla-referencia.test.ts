import { beforeEach, describe, expect, it, vi } from "vitest";
import type { LlmGateway } from "@/llm/gateway";
const saved = vi.hoisted(() => new Map<string, unknown>());
vi.mock("@/jobs/steps", () => ({ runStep: async (_ctx: unknown, key: string, fn: () => Promise<unknown>) => {
  if (!saved.has(key)) saved.set(key, await fn());
  return saved.get(key);
} }));
import { hearsReference, referenceDialogue, referenceDialoguePrompt } from "@/server/videos/habla-referencia";
import { phaseOrders, type CardPlan } from "@/server/videos/card-plan";
import { requiredDialogue } from "@/server/videos/dialogue-contract";
import { HAPPY_WAN, MOTION_TRANSFER, SEEDANCE, WAN_PRIME } from "@/lib/clip-models";

const ctx = { jobName: "video.desglose", userId: 1, productId: 2 };
beforeEach(() => saved.clear());

const audio = { data: Buffer.from("audio-de-la-referencia"), mime: "audio/mp4" };
const gatewayReturning = (texts: string[]) => {
  const call = vi.fn(async () => ({ data: { texts } }));
  return { gateway: { call } as unknown as LlmGateway, call };
};

describe("lo que se dice en la referencia (vídeos 444 y 446 de EisGrinch, 14/12/2026)", () => {
  it("el gancho «Eins, zwei, drei…» de la referencia pasa al plan como diálogo obligatorio en alemán", async () => {
    const { gateway, call } = gatewayReturning(["Eins, zwei, drei – mal sehen, wie es geworden ist!"]);
    const lines = await referenceDialogue(ctx, { videoId: 446, language: "de", cardText: "cambia todo lo que diga Eiswerk por EisGrinch", productName: "EisGrinch" }, gateway, {
      audio,
      transcribe: async () => [{ desde: 0, hasta: 4.66, texto: " Eins, zwei, drei, mal sehen wie es geworden ist.", idioma: "de" }],
      classify: async () => [{ kind: "habla" }],
    });
    expect(lines).toEqual([{ speaker: "principal", language: "de", text: "Eins, zwei, drei – mal sehen, wie es geworden ist!", startS: 0, endS: 4.66 }]);
    // Con tarjeta se pasa por el redactor para aplicar sus cambios de lo dicho (Eiswerk → EisGrinch).
    expect(call).toHaveBeenCalledOnce();
  });

  it("una canción no es diálogo: si solo se canta, no se exige ninguna frase", async () => {
    const { gateway, call } = gatewayReturning([]);
    const lines = await referenceDialogue(ctx, { videoId: 443, language: "de", cardText: "", productName: "EisGrinch" }, gateway, {
      audio,
      transcribe: async () => [{ desde: 1, hasta: 6, texto: "You're a mean one, Mr. Grinch", idioma: "en" }],
      classify: async () => [{ kind: "canto" }],
    });
    expect(lines).toEqual([]);
    expect(call).not.toHaveBeenCalled();
  });

  it("una frase en otro idioma se traduce al del anuncio", async () => {
    const { gateway } = gatewayReturning(["Eins, zwei, drei – mal sehen, wie es geworden ist!"]);
    const lines = await referenceDialogue(ctx, { videoId: 9, language: "de", cardText: "", productName: "EisGrinch" }, gateway, {
      audio,
      transcribe: async () => [{ desde: 0.2, hasta: 3.5, texto: "One, two, three, let's see how it turned out", idioma: "en" }],
      classify: async () => [{ kind: "habla" }],
    });
    expect(lines[0]).toMatchObject({ language: "de", text: "Eins, zwei, drei – mal sehen, wie es geworden ist!", startS: 0.2, endS: 3.5 });
  });

  it("si Whisper falla no se adivina: se para con el motivo", async () => {
    const { gateway } = gatewayReturning([]);
    await expect(referenceDialogue(ctx, { videoId: 10, language: "de", cardText: "", productName: "X" }, gateway, { audio, transcribe: async () => null, classify: async () => [] }))
      .rejects.toThrow(/transcribir la referencia/);
  });

  it("sin audio de la referencia no hay nada que exigir", async () => {
    const { gateway } = gatewayReturning([]);
    expect(await referenceDialogue(ctx, { videoId: 11, language: "de", cardText: "", productName: "X" }, gateway, { audio: null })).toEqual([]);
  });

  it("solo se escucha cuando el clip genera su propio audio y nada más pone ya la frase", () => {
    const base = { kind: "replicar", hasConcept: false, planHasDialogue: false, hasReference: true };
    expect(hearsReference({ ...base, model: HAPPY_WAN })).toBe(true);
    expect(hearsReference({ ...base, model: WAN_PRIME })).toBe(true);
    expect(hearsReference({ ...base, model: SEEDANCE })).toBe(true);
    expect(hearsReference({ ...base, model: MOTION_TRANSFER })).toBe(false);
    expect(hearsReference({ ...base, model: HAPPY_WAN, kind: "desde_cero" })).toBe(false);
    expect(hearsReference({ ...base, model: HAPPY_WAN, hasConcept: true })).toBe(false);
    expect(hearsReference({ ...base, model: HAPPY_WAN, planHasDialogue: true })).toBe(false);
    expect(hearsReference({ ...base, model: HAPPY_WAN, hasReference: false })).toBe(false);
  });

  const line = { speaker: "principal", language: "de", text: "Eins, zwei, drei – mal sehen, wie es geworden ist!", startS: 0, endS: 4.66 };

  it("el prompt del clip lleva la frase exacta con sus segundos, también un plan sin órdenes de la tarjeta", () => {
    const plan: CardPlan = { version: 1, orders: [], bodySource: "reference", referenceDialogue: [line] };
    const prompt = phaseOrders(plan, "clip");
    expect(prompt).toContain("SPOKEN DIALOGUE — MANDATORY");
    expect(prompt).toContain('0.0–4.7 s: "Eins, zwei, drei – mal sehen, wie es geworden ist!"');
    expect(phaseOrders(plan, "imagen")).not.toContain("SPOKEN DIALOGUE");
    expect(referenceDialoguePrompt([line], { startS: 6, endS: 16 })).toBe("");
  });

  it("el montaje la exige como diálogo (voz encima de la canción y comprobación de voz)", () => {
    const plan: CardPlan = { version: 1, orders: [], bodySource: "reference", referenceDialogue: [line] };
    expect(requiredDialogue(plan, "de")).toEqual([{ speaker: "principal", language: "de", text: line.text, startS: 0, endS: 4.66 }]);
    expect(requiredDialogue({ version: 1, orders: [], bodySource: "reference" }, "de")).toEqual([]);
  });
});
