import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import type { LlmGateway } from "@/llm/gateway";
import { MUSE_VIDEO, MOTION_TRANSFER, SEEDANCE, WAN_PRIME } from "@/lib/clip-models";
import { briefOf } from "@/server/videos/brief";
import { modelForPart, resolveSegments, segmentAudioProblem, segmentModel, segmentPrompt, type NarrativeSegment } from "@/server/videos/segment-plan";
vi.mock("@/jobs/steps", () => ({ runStep: async (_ctx: unknown, _key: string, fn: () => Promise<unknown>) => fn() }));
import { ensureCardPlan } from "@/server/videos/card-plan";
const segment = (overrides: Partial<NarrativeSegment> = {}): NarrativeSegment => ({
  id: "encuentro", function: "encuentro", startS: 0, endS: 6, part: "opening", requirementIds: [1],
  requirements: ["Los policías hablan alemán; la mujer no habla"], requestedModel: null,
  references: ["articulo", "mando"], evidence: [], dependencies: [], visibleResult: "Saca el mando del bolsillo, pulsa y después se encienden las ruedas",
  verification: "Diálogo audible en alemán y activación causal", prompt: "Two police officers ask the cyclist about her wheels.",
  audio: { dialogue: [{ speaker: "policías", silent: false, language: "de", text: "Was haben Sie an Ihrem Fahrrad?" }, { speaker: "mujer", silent: true, language: "de", text: "" }], ambience: "calle", music: "canción en montaje por debajo de la voz" }, ...overrides,
});
const base = { kind: "adaptacion_concepto", choice: null, bodySource: "generated" };
describe("adaptación: modelos, requisitos y audio antes de gastar", () => {
  it("1: adaptación descrita sin elección usa Muse en todo el vídeo", () => {
    const plan = resolveSegments([segment(), segment({ id: "cuerpo", part: "body" })], base);
    expect(plan.map(s => s.effectiveModel)).toEqual([MUSE_VIDEO, MUSE_VIDEO]);
    expect(modelForPart(plan, "opening", MOTION_TRANSFER)).toBe(MUSE_VIDEO);
  });
  it("2–3: solo gancho Genjutsu no impone modelo al cuerpo descrito ni al pedido con Seedance", () => {
    const input = { kind: "solo_gancho", choice: MOTION_TRANSFER, bodySource: "generated" };
    expect(segmentModel({ ...input, part: "opening" }).model).toBe(MOTION_TRANSFER);
    expect(segmentModel({ ...input, part: "body" }).model).toBe(MUSE_VIDEO);
    expect(segmentModel({ ...input, part: "body", requestedModel: SEEDANCE }).model).toBe(SEEDANCE);
  });
  it("4: el cuerpo manual se reutiliza incluso si el plan propone generarlo", () => {
    const [body] = resolveSegments([segment({ part: "body" })], { ...base, manualBody: true });
    expect(body.reuse).toBe(true);
    expect(segmentPrompt([body])).toBe("");
  });
  it("5: elección expresa prevalece y contradicción expresa se pregunta", () => {
    expect(segmentModel({ ...base, choice: WAN_PRIME, part: "whole" }).model).toBe(WAN_PRIME);
    expect(() => segmentModel({ ...base, choice: WAN_PRIME, requestedModel: SEEDANCE, part: "whole" })).toThrow("contradicen");
  });
  it("6–8: silencio de ella conserva policía alemán literal y Motion Transfer bloquea", () => {
    const seedance = resolveSegments([segment()], base);
    expect(segmentAudioProblem(seedance)).toBeNull();
    expect(segmentPrompt(seedance)).toContain("policías speaks audibly in de: Was haben Sie an Ihrem Fahrrad?");
    expect(segmentPrompt(seedance)).toContain("mujer remains silent (only this speaker)");
    expect(segmentAudioProblem(resolveSegments([segment()], { ...base, choice: MOTION_TRANSFER }))).toContain("no genera voz");
  });
  it("15: variante de producto en todas las tomas, independiente del color de luz", () => {
    const plan = resolveSegments([segment(), segment({ id: "rojo", function: "demostración roja", part: "body" })], { ...base, variantId: 12 });
    expect(plan.every(s => s.variantId === 12)).toBe(true);
    expect(segmentPrompt(plan).match(/Selected variant 12 throughout this shot/g)).toHaveLength(2);
  });
  it("16–17: fake LLM conserva tarjeta 143 literal, orden causal y tres demostraciones distintas", async () => {
    const fixture = JSON.parse(readFileSync(new URL("../casos-aprobados/reifenglanz-143-plan.json", import.meta.url), "utf8"));
    const text = fixture.video.adaptacion as string;
    const scenes = [segment({ requirements: [text] }), ...["desembalaje", "instalación en válvula", "verde, carretera rural", "rojo, calle urbana", "amarillo, carretera de bosque"].map((name, i) => segment({ id: `s${i}`, function: name, part: "whole", startS: 6+i*2, endS: 8+i*2, requirements: [name], visibleResult: name, audio: { dialogue: [], ambience: "natural", music: "montaje" } }))];
    const call = vi.fn().mockResolvedValue({ data: { version: 1, bodySource: "generated", orders: [{ id: 1, text, phases: ["desglose", "clip", "audio"], verification: "Todas las acciones y voz" }], segments: scenes } });
    const brief = briefOf({ kind: "adaptacion_concepto", clipModel: null, adaptation: text, avatarMode: "automatico", note: null, answers: null, productNotes: null, hookSeconds: null });
    const plan = await ensureCardPlan({ jobName: "video.desglose", userId: 1, productId: 2 }, { id: 143, cutsMs: [8100,10500], segmentDurationMs: 13957, clipModel: null }, brief, { call } as unknown as LlmGateway);
    expect(plan.sourceText).toContain(text);
    expect(plan.orders[0].text).toBe(text);
    expect(plan.segments?.slice(-3).map(s => s.visibleResult)).toEqual(["verde, carretera rural", "rojo, calle urbana", "amarillo, carretera de bosque"]);
    expect(plan.segments?.[0].visibleResult).not.toMatch(/verde|rojo|amarillo/);
    expect(plan.segments?.every(s => s.effectiveModel === MUSE_VIDEO)).toBe(true);
    expect(JSON.stringify(call.mock.calls[0][0])).toContain("desembalaje ANTES de instalación");
  });
  it("no acepta adaptación nueva sin contrato por segmento", async () => {
    const brief = briefOf({ kind: "adaptacion_concepto", adaptation: "idea", avatarMode: "automatico", note: null, answers: null, productNotes: null, hookSeconds: null });
    const call = vi.fn().mockResolvedValue({ data: { version: 1, bodySource: "reference", orders: [{ id: 1, text: "idea", phases: ["clip"], verification: "visible" }] } });
    await expect(ensureCardPlan({jobName:"video.desglose",userId:1,productId:2}, {id:1,cutsMs:[],segmentDurationMs:5000}, brief, {call} as unknown as LlmGateway)).rejects.toThrow("plan por segmento");
  });
});
