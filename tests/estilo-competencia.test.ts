import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { analyzeCompetitor, analyzeInParallel, cacheFresh, competitorSourcesFingerprint, selectTopFive, STYLE_TTL, stylePrompt } from "@/server/videos/estilo-competencia";
import type { LlmGateway } from "@/llm/gateway";
import { textPart, imagePart } from "@/llm/content";

const ctx={jobName:"video.desglose",userId:0,productId:null};
describe("estilo de competencia",()=>{

  it("ordena y deduplica los cinco más vistos, incluido cero",()=>{
    const p=Array.from({length:8},(_,i)=>({url:`https://example.com/${i}`,views:i}));
    expect(selectTopFive([...p,p[7]]).map(p=>p.views)).toEqual([7,6,5,4,3]);
  });
  it("caduca a siete días o al cambiar los cinco",()=>{
    const now=new Date();const r={fingerprint:"a",updatedAt:new Date(+now-STYLE_TTL+1)};
    expect(cacheFresh(r,"a",now)).toBe(true);
    expect(cacheFresh({...r,updatedAt:new Date(+now-STYLE_TTL)},"a",now)).toBe(false);
    expect(cacheFresh(r,"b",now)).toBe(false);expect(cacheFresh(undefined,"a",now)).toBe(false);
  });
  it("el prompt incluye síntesis, verdad física y la prohibición de inventar",()=>{
    const p=stylePrompt({verdadFisica:"Enroscado en la válvula junto a la llanta",recetas:["bicicleta de lado a distancia"]});
    expect(p).toContain("válvula");expect(p).toContain("bicicleta de lado");expect(p).toContain("NUNCA inventes");expect(p).toContain("única marca de tienda");
  });
  it("analiza con gateway falso y entrega fotogramas al tier medium",async()=>{
    const data={puntos:"Diez puntos observados",tomas:[{papel:"instalación",sitio:"pared de ladrillo",luz:"natural",momento:"atardecer",distancia:"primer plano",angulo:"lateral",movimiento:"mano",accion:"enrosca",productoVisible:"LED",montajeUsoFisico:"válvula junto a llanta",inicio:0,duracion:2}]};
    const call=vi.fn().mockResolvedValue({data});
    const frames=[textPart("Toma 0 inicio y mitad"),imagePart(Buffer.from("fake"),"image/jpeg")];
    const result=await analyzeCompetitor({call} as unknown as LlmGateway,ctx,"fake","SCENE BY SCENE / PRODUCT PRESENTATION",frames);
    expect(result.tomas[0].montajeUsoFisico).toContain("válvula");
    expect(call.mock.calls[0][0]).toMatchObject({tier:"medium",content:frames});
    expect(call.mock.calls[0][0].instructions).toContain("Solo evidencia visible");
  });
});

describe("conocimiento funcional separado del estilo", () => {
  const source = "https://example.com/installed";
  const shot = {
    source, sourceHash: "a".repeat(64), start: 0, end: 2, variant: null,
    components: ["pieza", "válvula"], installationPoint: "válvula junto a la llanta", orientation: "rosca hacia la válvula",
    hands: "mano enrosca", initialState: "pieza separada", finalState: "pieza fijada en válvula", control: "mando",
    result: "LED encendido", uncertainties: [],
    claims: [{ affirmation: "instalación visible", capability: "installation" as const, source, status: "observada" as const }],
  };
  it("un plano de la pieza no satisface instalación ni lo hace un estado desconocido", async () => {
    const { functionalCoverage } = await import("@/server/videos/estilo-competencia");
    expect(functionalCoverage([shot], ["installation"])).toEqual(["installation"]);
    expect(functionalCoverage([{ ...shot, initialState: "pieza visible", finalState: "pieza visible" }], ["installation"])).toEqual([]);
    expect(functionalCoverage([{ ...shot, installationPoint: "desconocido" }], ["installation"])).toEqual([]);
    expect(functionalCoverage([{ ...shot, claims: [{ ...shot.claims[0], status: "inferida" }] }], ["installation"])).toEqual([]);
  });
  it("ni timeout de estilo ni solicitud convierten desconocido en evidencia funcional", async () => {
    const { functionalCoverage, requiredFunctionalCapabilities, STYLE_MAX_WAIT_MS } = await import("@/server/videos/estilo-competencia");
    expect(STYLE_MAX_WAIT_MS).toBeGreaterThan(0);
    expect(functionalCoverage([], ["installation", "activation", "demonstration"])).toEqual([]);
    expect(functionalCoverage([{ ...shot, claims: [{ ...shot.claims[0], status: "solicitada" }] }], ["installation"])).toEqual([]);
    expect(requiredFunctionalCapabilities("desembalaje, poniéndoselo en la bicicleta, pulsa el mando y tres demostraciones")).toEqual(["installation", "activation", "demonstration"]);
  });
  it("propietario, variante y versión aíslan la caché, pero las tarjetas y correcciones la reutilizan", async () => {
    const { competitorCacheKey, knowledgeMatches, FUNCTIONAL_ANALYSIS_VERSION } = await import("@/server/videos/estilo-competencia");
    const a = { ...ctx, userId: 10, productId: 20 };
    const scope = { variantId: 30, corrections: "válvula, no buje" };
    const digest = createHash("sha256").update(JSON.stringify(scope.corrections)).digest("hex");
    const knowledge = { version: FUNCTIONAL_ANALYSIS_VERSION, userId: 10, productId: 20, variantId: 30, correctionsHash: digest, functional: [shot] };
    expect(knowledgeMatches(knowledge, a, scope)).toBe(true);
    expect(knowledgeMatches(knowledge, { ...a, userId: 11 }, scope)).toBe(false);
    expect(knowledgeMatches(knowledge, a, { ...scope, variantId: 31 })).toBe(false);
    expect(knowledgeMatches(knowledge, a, { ...scope, corrections: "otra corrección" })).toBe(true);
    expect(competitorCacheKey(a, scope)).toBe(competitorCacheKey(a, { ...scope, corrections: "otra tarjeta" }));
    expect(competitorCacheKey(a, scope)).not.toBe(competitorCacheKey(a, { ...scope, variantId: 31 }));
    expect(knowledgeMatches({ ...knowledge, version: 1 }, a, scope)).toBe(false);
    expect(competitorCacheKey(a, scope)).not.toBe(competitorCacheKey({ ...a, userId: 11 }, scope));
  });
  it("rehace solo planes pendientes cuando llega evidencia; reanudar conserva trabajos aceptados", async () => {
    const { functionalPlanNeedsRefresh, functionalCoverage } = await import("@/server/videos/estilo-competencia");
    expect(functionalPlanNeedsRefresh(undefined, "con-evidencia", false)).toBe(true);
    expect(functionalPlanNeedsRefresh("sin-evidencia", "con-evidencia", false)).toBe(true);
    expect(functionalPlanNeedsRefresh("con-evidencia", "con-evidencia", false)).toBe(false);
    expect(functionalPlanNeedsRefresh("sin-evidencia", "con-evidencia", true)).toBe(false);
    expect(functionalCoverage([{ ...shot, variant: "amarilla" }], ["installation"], "roja")).toEqual([]);
  });
});

it("las referencias funcionales conservan fuente/hash y rechazan activos de otro usuario", async () => {
  const { functionalEvidenceFrames, FUNCTIONAL_ANALYSIS_VERSION, observedSchema } = await import("@/server/videos/estilo-competencia");
  const shot = { source: "https://example.com/source", sourceHash: "b".repeat(64), start: 0, end: 2, variant: "amarilla", components: ["pieza"], installationPoint: "válvula", orientation: "rosca hacia dentro", hands: "enroscando", initialState: "separada", finalState: "instalada", control: "mando", result: "encendido", uncertainties: [], claims: [{ affirmation: "enrosca", capability: "installation" as const, source: "https://example.com/source", status: "observada" as const }] };
  const analysis = observedSchema.parse({ puntos: "observado", tomas: [{ papel: "instalación", sitio: "calle", luz: "natural", momento: "día", distancia: "cerca", angulo: "lado", movimiento: "mano", accion: "enrosca", productoVisible: "pieza", montajeUsoFisico: "válvula", inicio: 0, duracion: 2 }], functionalShots: [shot] });
  const knowledge = { version: FUNCTIONAL_ANALYSIS_VERSION, userId: 3, productId: 4, variantId: 5, correctionsHash: "x", synthesis: { verdadFisica: "válvula", recetas: [] }, functional: [shot], consultedScope: { urls: [shot.source], selection: "parcial" }, videos: [{ url: shot.source, analysis, frames: [["competencia/owner-3/4/hash/frame.jpg"]] }] };
  expect(functionalEvidenceFrames(knowledge)).toEqual([{ key: "competencia/owner-3/4/hash/frame.jpg", source: shot.source, sourceHash: shot.sourceHash, start: 0, end: 2 }]);
  expect(() => functionalEvidenceFrames({ ...knowledge, userId: 9 })).toThrow("fuera del propietario");
});


it("analiza cinco vídeos en paralelo con un máximo de tres y conserva su orden", async () => {
  let active = 0;
  let peak = 0;
  const gates = Array.from({ length: 5 }, () => {
    let resolve!: () => void;
    const promise = new Promise<void>(r => { resolve = r; });
    return { promise, resolve };
  });
  const started: number[] = [];
  const result = analyzeInParallel([0, 1, 2, 3, 4], async index => {
    started.push(index);
    peak = Math.max(peak, ++active);
    await gates[index].promise;
    --active;
    return index * 2;
  });
  expect(started).toEqual([0, 1, 2]);
  gates[1].resolve();
  await vi.waitFor(() => expect(started).toEqual([0, 1, 2, 3]));
  gates[0].resolve();
  await vi.waitFor(() => expect(started).toEqual([0, 1, 2, 3, 4]));
  gates.forEach(gate => gate.resolve());
  expect(await result).toEqual([0, 2, 4, 6, 8]);
  expect(peak).toBe(3);
});


it("la huella cambia por cuentas o vídeos, y no por orden ni vistas", () => {
  const account = { id: 1, network: "instagram", handle: "competencia" };
  const video = { url: "https://example.com/reel/1", views: 100 };
  const fingerprint = competitorSourcesFingerprint([account], [video]);
  expect(competitorSourcesFingerprint([account], [{ ...video, views: 200 }])).toBe(fingerprint);
  expect(competitorSourcesFingerprint([{ ...account, handle: "otra" }], [video])).not.toBe(fingerprint);
  expect(competitorSourcesFingerprint([account, { ...account, id: 2 }], [video])).not.toBe(fingerprint);
  expect(competitorSourcesFingerprint([account], [{ ...video, url: "https://example.com/reel/2" }])).not.toBe(fingerprint);
  expect(competitorSourcesFingerprint([account], [])).not.toBe(fingerprint);
  const other = { ...account, id: 2 };
  expect(competitorSourcesFingerprint([account, other], [video])).toBe(competitorSourcesFingerprint([other, account], [video]));
});
