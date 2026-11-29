import { beforeEach, describe, expect, it, vi } from "vitest";
import type { LlmGateway } from "@/llm/gateway";
import { briefOf } from "@/server/videos/brief";
const saved = vi.hoisted(() => new Map<string, unknown>());
vi.mock("@/jobs/steps", () => ({ runStep: async (_ctx: unknown, key: string, fn: () => Promise<unknown>) => {
  if (!saved.has(key)) saved.set(key, await fn());
  return saved.get(key);
} }));
import { allowsLibraryBody, bodyRangeFromPlan, CARD_PHASES, ensureCardPlan, phaseOrders, sameCardPlan, type CardPlan } from "@/server/videos/card-plan";
const ctx = { jobName: "video.desglose", userId: 1, productId: 2 };
const source = { kind: "solo_gancho", avatarMode: "automatico", note: null, adaptation: null, productNotes: null, answers: null, hookSeconds: 4 };
beforeEach(() => saved.clear());
describe("plan de la tarjeta", () => {
  it("125: una sola llamada cacheada, conserva cuerpo Seedance y colores y prohíbe rellenar biblioteca", async () => {
    const note = "replica solo el gancho, coche Mercedes; el resto con Seedance 2.5 sacando el producto de la caja, poniéndolo en la bici y 3 clips en paisajes distintos: amarillo, azul, rojo";
    const plan: CardPlan = { version: 1, bodySource: "generated", orders: [
      { id: 1, text: "Gancho en coche Mercedes", phases: ["desglose", "imagen", "clip"], verification: "Mercedes visible en gancho" },
      { id: 2, text: "Cuerpo Seedance 2.5: caja, bici y 3 paisajes amarillo, azul, rojo", phases: ["desglose", "clip", "montaje"], verification: "Modelo y tres planos con sus colores en ese orden" },
    ] };
    const call = vi.fn(async (_request: unknown) => ({ data: plan }));
    const video = { id: 125, cutsMs: [2000, 4000, 6000], segmentDurationMs: 8000 };
    const brief = briefOf({ ...source, note, productNotes: "No perder caja", answers: "Conservar Mercedes" });
    const first = await ensureCardPlan(ctx, video, brief, { call } as unknown as LlmGateway);
    expect(await ensureCardPlan(ctx, video, brief, { call } as unknown as LlmGateway)).toEqual(first);
    expect(call).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(call.mock.calls[0][0])).toContain("No perder caja");
    expect(JSON.stringify(call.mock.calls[0][0])).toContain("Conservar Mercedes");
    expect(allowsLibraryBody(first)).toBe(false);
    expect(phaseOrders(first, "clip")).toContain("amarillo, azul, rojo");
  });
  it("KreuzKapuze 16: calcula exactamente los dos últimos clips con los cortes", () => {
    const plan: CardPlan = { version: 1, bodySource: "library", orders: [
      { id: 1, text: "Replica solo hasta que saca el buzo de la caja", phases: ["desglose", "clip"], verification: "Final de la acción al corte detectado" },
      { id: 2, text: "Del cuerpo usa solo los dos últimos clips", phases: ["montaje"], verification: "Cortes reales del cuerpo" },
    ] };
    expect(bodyRangeFromPlan(plan, [0, 2.917, 4.5, 6, 6.708, 8.042, 10.375, 13.042])).toEqual({ fromS: 8.042, toS: 13.042 });
  });
  it("solo un plan de cuerpo generado bloquea la biblioteca: los cuerpos elegidos en la tarjeta siguen valiendo", () => {
    const plan = (bodySource: CardPlan["bodySource"]): CardPlan => ({ version: 1, bodySource, orders: [] });
    expect(allowsLibraryBody(undefined)).toBe(true);
    expect(allowsLibraryBody(plan("library"))).toBe(true);
    expect(allowsLibraryBody(plan("reference"))).toBe(true);
    expect(allowsLibraryBody(plan("generated"))).toBe(false);
  });
  it.each(CARD_PHASES)("cada fase recibe sus órdenes, numeradas y con comprobación: %s", (phase) => {
    const plan: CardPlan = { version: 1, bodySource: "reference", orders: CARD_PHASES.map((p, i) => ({ id: i + 1, text: `orden-${p}`, phases: [p], verification: `verificar-${p}` })) };
    const prompt = phaseOrders(plan, phase);
    expect(prompt).toContain(`orden-${phase}`);
    expect(prompt).toContain(`verificar-${phase}`);
    for (const other of CARD_PHASES.filter((p) => p !== phase)) expect(prompt).not.toContain(`orden-${other}`);
  });
  it("lote 17 (vídeos 143–145): el plan de la ficha leído de jsonb (otro orden de claves) es el mismo plan", () => {
    const fromZod: CardPlan = { version: 1, orders: [{ id: 1, text: "Dos policías alemanes preguntan a una ciclista", phases: ["desglose", "imagen", "clip"], verification: "Se ven dos policías" }], bodySource: "generated" };
    // Así vuelve de Postgres la ficha de montaje (edit_runs 319–321): orders, version, bodySource.
    const fromJsonb = JSON.parse('{"orders":[{"id":1,"text":"Dos policías alemanes preguntan a una ciclista","phases":["desglose","imagen","clip"],"verification":"Se ven dos policías"}],"version":1,"bodySource":"generated"}');
    expect(JSON.stringify(fromJsonb)).not.toBe(JSON.stringify(fromZod));
    expect(sameCardPlan(fromJsonb, fromZod)).toBe(true);
    expect(sameCardPlan(undefined, undefined)).toBe(true);
    expect(sameCardPlan(fromJsonb, { ...fromZod, bodySource: "library" })).toBe(false);
    expect(sameCardPlan(fromJsonb, { ...fromZod, orders: [{ ...fromZod.orders[0], text: "Tres policías" }] })).toBe(false);
  });
});
