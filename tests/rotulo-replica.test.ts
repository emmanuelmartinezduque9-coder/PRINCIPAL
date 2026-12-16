import { expect, it, vi } from "vitest";
import { analysisInstructions } from "@/server/videos/analysis";
import { textosManuales } from "@/server/videos/edits";
import { briefOf } from "@/server/videos/brief";
import type { LlmGateway } from "@/llm/gateway";
import { corregirRotulo, traductorRotulo } from "@/server/videos/rotulo-replica";
import { checkMeasurements, expectedReplicaDuration } from "@/server/videos/revisor";

const original = "You didn't know you needed this 👀😍";
const aleman = "Du wusstest nicht, dass du das brauchst 👀😍";
const regalo = "The perfect GIFT for every bag lover! 👜😍";
const cta = 'Comment "BAG" if you want one! 👜😍';
const base = {
  kind: "replicar", main: "LV × TaschenKniff? Du brauchst DAS 👀😍", automatico: true,
  product: { name: "TaschenKniff", angle: "Colaboraciones LOUIS VUITTON x COSTCO", language: "de" },
  shots: [original, cta].map(onScreenText => ({ onScreenText })), tarjeta: "",
};
it.each([
  [521, original, base.main, aleman],
  [523, original, "LV × TaschenKniff – du brauchst DAS 👀😍", aleman],
  [522, regalo, "LOUIS VUITTON × TASCHENKNIFF 😳👜", "Das perfekte Geschenk für alle Taschenfans! 👜😍"],
  [522, regalo, "LOUIS VUITTON 😳👜", "Das perfekte Geschenk für alle Taschenfans! 👜😍"],
] as const)("corrige %i una sola vez", async (id, source, main, esperado) => {
  const traducir = vi.fn(async () => esperado);
  const localization = [{ kind: "rotulo" as const, original: source, target: main }];
  expect(await corregirRotulo({ ...base, main, shots: [{ onScreenText: source }, base.shots[1]], localization }, traducir)).toBe(esperado);
  expect(traducir).toHaveBeenCalledTimes(1);
  expect(traducir.mock.calls[0]).toContain(source);
  expect(localization[0].target).toBe(esperado);
});

it.each([
  { automatico: false }, { tarjeta: "Pon el texto «LV × TaschenKniff»" }, { pideTexto: true },
  { shots: [] }, { shots: [base.shots[1]] }, { shots: [{ onScreenText: "Texto en la camiseta: LIDL" }] }, { shots: [{ onScreenText: "Cartel físico: LIDL" }, base.shots[1]] },
  { kind: "desde_cero" }, { kind: "adaptacion_concepto" }, { concepto: true }, { editReferenceUrl: "propia" },
  { main: "COSTCO 😍", tarjeta: "Rodar en Costco" }, { main: aleman }, { main: "TaschenKniff 😍" },
  { shots: [{ onScreenText: "LIDL X LOUIS VUITTON 😱" }], main: "LIDL × LOUIS VUITTON 😱" },
  { shots: [{ onScreenText: "LIDL X LOUIS VUITTON 😱" }], main: "COSTCO × LOUIS VUITTON 😱",
    localization: [{ kind: "tienda" as const, original: "LIDL", target: "COSTCO" }] },
])("respeta %j", async cambio => {
  const traducir = vi.fn();
  const input = { ...base, ...cambio };
  expect(await corregirRotulo(input, traducir)).toBe(input.main);
  expect(traducir).not.toHaveBeenCalled();
});

it("un fallo queda registrado y permite montar", async () => {
  const aviso = vi.spyOn(console, "warn").mockImplementation(() => {});
  const traducir = vi.fn().mockRejectedValue(new Error("sin respuesta"));
  expect(await corregirRotulo(base, traducir)).toBe(base.main);
  expect(traducir).toHaveBeenCalledTimes(1);
  expect(aviso).toHaveBeenCalled();
  aviso.mockRestore();
});

it("521 sin replicaExacta acaba a los 13,168 s", () => {
  const durationS = expectedReplicaDuration(13168, { replicarHastaS: 11 }, undefined, undefined, 13168);
  expect(durationS).toBe(13.168);
  expect(checkMeasurements({ durationS: 13.2, audio: true, silencio: false, cuts: [], frases: [] },
    { durationS, language: "de", speechRequired: false })).toEqual([]);
});

it("el desglose de réplica pide traducir también en localization", () => {
  const brief = briefOf({ kind: "replicar", avatarMode: "automatico", note: null, adaptation: null,
    productNotes: null, answers: null, hookSeconds: 4 });
  const instrucciones = analysisInstructions(brief);
  expect(instrucciones).toContain("rótulo principal sobrepuesto");
  expect(instrucciones).toContain("target de localization");
  expect(instrucciones).not.toContain("STARBUCKS × EISWERK");
  expect(analysisInstructions({ ...brief, kind: "solo_gancho" })).toContain("STARBUCKS × EISWERK");
});

it("la llamada corta recibe solo el original y las localizaciones válidas", async () => {
  const call = vi.fn().mockResolvedValue({ data: { main: aleman } });
  const traducir = traductorRotulo(base.product, 1, 2, "prueba", { call } as unknown as LlmGateway);
  const localization = [{ kind: "rotulo" as const, original, target: base.main }];
  expect(await corregirRotulo({ ...base, localization }, traducir)).toBe(aleman);
  expect(call).toHaveBeenCalledTimes(1);
  expect(JSON.parse(call.mock.calls[0][0].content)).toEqual({ original, cambios: [] });
});

it("al volver a montar, una edición manual gana incluso si coincide con el desglose", async () => {
  const video = { note: null, editOverride: null, editMainText: base.main, editCtaText: cta };
  const desglose = { editTexts: { main: base.main, cta } };
  const producto = { ...base.product, countries: ["DE"] };
  const traducir = vi.fn(async () => aleman);
  for (const autoEditTexts of [{}, { main: "otra propuesta" }, { main: base.main }, null]) {
    const { manualMain } = textosManuales({ ...video, autoEditTexts }, producto, desglose);
    const texto = await corregirRotulo({ ...base, automatico: !manualMain }, traducir);
    expect(texto).toBe(autoEditTexts === null || autoEditTexts.main === base.main ? aleman : base.main);
  }
  expect(traducir).toHaveBeenCalledTimes(2);
});
