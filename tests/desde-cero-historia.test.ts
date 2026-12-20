import { beforeEach, describe, expect, it, vi } from "vitest";
import { normalizeScenes, pairAt, grupoDeHistoria, ventanasDeHistoria, shotSourceIndex, ritmoDeTomas, productionPlanOf, shotsOf, type ShotPlace } from "@/server/videos/tomas";
import type { Video } from "@/server/videos/videos";
import type { AuthUser } from "@/server/auth";

const state = vi.hoisted(() => ({
  result: {} as Record<string, unknown>, jobs: [] as unknown[],
  pins: vi.fn(), readyPins: vi.fn(), media: vi.fn(), correction: "", crop: vi.fn(),
}));
vi.mock("@/server/videos/videos", async original => ({
  ...await original<typeof import("@/server/videos/videos")>(),
  latestDoneAnalysis: async () => ({ result: state.result, staleReason: null }),
  manifestRefsFor: async () => ({ photos: [{ id: 10, role: "articulo" }, { id: 11, role: "embalaje" }], variant: null }),
}));
vi.mock("@/db/client", async (original) => {
  const real = await original<typeof import("@/db/client")>();
  return { ...real, getDb: () => ({ select: () => {
    const q = { from: () => q, innerJoin: () => q, where: () => q, orderBy: () => q,
      limit: async () => [{ reason: state.correction, blocked: false }],
      then: (resolve: (value: unknown) => unknown) => resolve(state.jobs.shift() ?? []),
    }; return q;
  } }) };
});
vi.mock("@/server/videos/functional-dependency", () => ({ ensureVideoFunctionalKnowledge: async () => ({ ready: true }) }));
vi.mock("@/server/videos/pinterest", () => ({
  storeIdentityForVideo: async () => ({}),
  requirePinterestRefs: state.pins, readyPinterestRefs: state.readyPins,
  readPinterestImage: async (sha: string) => ({ data: Buffer.from(sha), mime: "image/jpeg" }),
  ownerCorrections: async () => [], correctionsPrompt: () => "", PHONE_LOOK: "Phone photo.", PLACE_IS_REFERENCE: () => "Use the real place.",
}));
vi.mock("@/server/avatars", () => ({ readAvatarImage: async (id: number) => ({ data: Buffer.from(`person-${id}`), mime: "image/jpeg" }) }));
vi.mock("@/server/photos", () => ({ readProductPhoto: async (_: unknown, id: number) => ({ data: Buffer.from(String(id)), mime: "image/jpeg" }) }));
vi.mock("@/server/higgsfield", () => ({ ensureMedia: state.media }));
vi.mock("@/server/videos/referencia-sin-rotulos", async original => ({
  ...await original<typeof import("@/server/videos/referencia-sin-rotulos")>(),
  referenceWithoutCaptions: (...args: unknown[]) => state.crop(...args),
}));
vi.mock("@/server/videos/frame", () => ({ getImageModel: async () => "nano_banana_pro", NO_PEOPLE_PICTURES: "" }));
vi.mock("@/server/videos/mejoras/corrections", () => ({ learnedSuffix: async () => "" }));
vi.mock("@/server/videos/prompt-check", () => ({ checkImagePrompt: () => [], checkVideoPrompt: () => [], PROMPT_BLACKLIST: [], PROMPT_ERROR: "prompt", withoutAddresses: (text: string) => text, withoutBlacklist: (text: string) => text }));

import { buildDesdeCeroRequest, toAnalysis, historiaPrompt, type DesdeCeroAnswer } from "@/server/videos/desde-cero";
import { multiShotsOf } from "@/server/videos/tomas";
import { ajustarAVentana, inicioDeHistoria } from "@/server/videos/shot-window";
import { correctionClipIndices } from "@/server/videos/owner-redo";
import { MUSE_VIDEO, SEEDANCE, WAN_PRIME } from "@/lib/clip-models";
const shot = (i: number, sceneIndex?: number, extra: Partial<ShotPlace> = {}): ShotPlace => ({
  startS: i * 2, endS: i * 2 + 2, place: `place ${sceneIndex}`, action: "Draw", keepObjects: [], ownerEnvironment: false,
  sceneIndex, description: `drawing ${i}`, peopleIds: [], productVisible: true, packagingVisible: true,
  imagePrompt: "Product {ARTICLE}. Box {PACKAGING}. Place {PLACE}.", videoPrompt: "{START} then draw with {ARTICLE}.", speech: "", ...extra,
});
const video = { id: 9, createdBy: 1, productId: 2, kind: "desde_cero", segmentDurationMs: 8000, approvedFrameResultId: 100,
  tramoApprovals: { "frame:1": 101 }, avatarMode: "ninguno", environmentPhotoId: null, clipResolution: "720p" } as unknown as Video;
const user = { id: 1 } as AuthUser;

beforeEach(() => {
  vi.clearAllMocks(); state.jobs = []; state.correction = "";
  state.result = { places: normalizeScenes([shot(0, 8), shot(1, 8), shot(2, 20), shot(3, 20)]) };
  state.readyPins.mockImplementation(async (_: number, scene: number) => [`pin-${scene}`]);
  state.media.mockImplementation(async (_: number, file: { bytes: Buffer }) => `media-${file.bytes.toString()}`);
  state.pins.mockResolvedValue(undefined);
  state.crop.mockResolvedValue("reference-action");
});


const planos = (sitios = "AAA", duracion = 1) => [...sitios].map((sitio, i) => shot(i, sitio === "A" ? 0 : 1, {
  historia: true, sitio, startS: i * duracion, endS: (i + 1) * duracion, continuidad: "White VW in the rain.",
  estado: i ? "Clean jacket." : "Muddy shirt.", videoPrompt: "She opens the door.",
}));

describe("Una historia por lugar", () => {
  it("agrupa incluso al volver y separa el gancho", () => {
    expect(grupoDeHistoria(planos(), 1)).toEqual([0, 1, 2]);
    expect(grupoDeHistoria(planos("AABB"), 2)).toEqual([2, 3]);
    const p = planos("ABA");
    expect(shotSourceIndex(p, 2)).toBe(0);
    expect(pairAt(planos(), 0)).toBeUndefined();
    p[0].clipPropio = true;
    expect(grupoDeHistoria(p, 2)).toEqual([2]);
    expect(ventanasDeHistoria(p, 0)[0].endS).toBe(4);
  });
  it("reduce holgura antes de partir y equilibra los clips largos", () => {
    const p = planos("AAAAAA", 2);
    expect(ventanasDeHistoria(p, 0).at(-1)?.endS).toBe(15);
    const largos = planos("AAAAAA", 3);
    expect(grupoDeHistoria(largos, 5)).toEqual([3, 4, 5]);
    expect(ritmoDeTomas(largos)).toEqual(Array(6).fill(3000));
    expect(ventanasDeHistoria(planos("ABA", 2), 2)[1]).toEqual({ index: 2, startS: 3, endS: 6 });
  });
  it("respeta el montaje libre y conserva la referencia solo como información", () => {
    const shots = planos("AAAAAAAAAA").map((s, i) => ({ ...s, sitio: undefined, speakers: [], clipPropio: true, workingVisible: i === 3 }));
    const answer = { shots, people: [], editTexts: {} } as unknown as DesdeCeroAnswer;
    const ref = [{ desdeS: 0, hastaS: 17, duracionS: 17, queSeVe: "", camara: "" }];
    const libre = toAnalysis(answer, null, [], ref, { historia: true, wan: true });
    expect(libre.conceptTakes).toEqual(ref);
    expect(libre.referenceTakes).toBeUndefined();
    const p = shotsOf({ places: libre.places }, 17000)!;
    expect(p).toHaveLength(10);
    expect(p[3]).toMatchObject({ historia: true, golpe: true, clipPropio: false });
    expect(p.at(-1)?.endS).toBe(10);
    expect(toAnalysis(answer, 17000, [], ref, { historia: true }).places).toHaveLength(1);
  });
  it("conserva Muse antiguo y desactiva la agrupación al cambiar de modelo", () => {
    for (const clipModel of [WAN_PRIME, SEEDANCE]) {
      const p = multiShotsOf("desde_cero", { places: planos() }, 9000, { clipModel })!;
      expect(p[0].historia).toBeUndefined();
      expect(shotSourceIndex(p, 2)).toBe(2);
    }
    const antiguo = planos().map(t => ({ ...t, historia: undefined }));
    expect(shotSourceIndex(antiguo, 1)).toBe(1);
  });
  it("pide un clip con todas las fotos y la frase una sola vez", async () => {
    const places = planos("AAA", 2);
    Object.assign(places[0], { productVisible: false, packagingVisible: false });
    places[2].speech = "Schau mal!";
    places[2].videoPrompt = 'She says exactly, in German, "Schau mal!" with synced lips. Snap zoom until it fills half the frame.';
    state.result = { places };
    state.jobs.push([{ jobId: "approved-scene" }]);
    const { request } = await buildDesdeCeroRequest(user, { ...video, clipModel: MUSE_VIDEO }, "clip", {});
    expect(request).toMatchObject({ model: MUSE_VIDEO, duration: 9 });
    expect(request.medias).toHaveLength(3);
    expect(request.prompt).toContain("@Image1 is the exact opening frame");
    expect(request.prompt).toContain("three shots with hard cuts");
    expect(request.prompt).not.toMatch(/says exactly|synced lips|snap zoom|fills half/i);
    expect(request.prompt).toContain("very slight, soft push-in");
    expect(request.prompt).toContain("10% max");
    expect(request.prompt.match(/Schau mal!/g)).toHaveLength(1);
    expect(historiaPrompt(places, 0)).toContain("STATE B in shots 2 to 3");
  });
  it("el cuerpo recibe sus órdenes y las generales, sin repetir el gancho", async () => {
    const places = planos();
    places[0].clipPropio = true;
    const orders = ["Camión suelta cajas", "Limpia la chaqueta", "Luz natural"].map((text, i) =>
      ({ id: i + 1, phases: ["clip"], text, verification: "visible" }));
    const segments = [0, 1].map(i => ({
      id: String(i), function: "acción", startS: i, endS: i + 1, requirementIds: [i + 1], requirements: [],
      references: [], evidence: [], dependencies: [], visibleResult: "", verification: "", prompt: "",
      audio: { dialogue: [], ambience: "", music: "" }, part: "body",
    }));
    state.result = { places, cardPlan: { version: 1, orders, segments, bodySource: "generated" } };
    state.jobs.push([{ jobId: "approved-scene" }]);
    const { request } = await buildDesdeCeroRequest(user, { ...video, clipModel: MUSE_VIDEO }, "clip:1", {});
    expect(request.prompt).not.toContain("Camión");
    expect(request.prompt).toContain("Limpia la chaqueta");
    expect(request.prompt).toContain("Luz natural");
    expect(request.prompt).toContain("Start directly with Shot 1");
  });
  it("un gancho aparte y una corrección aislada mantienen el estado del plano", async () => {
    const places = planos("AAA", 3);
    places[0].clipPropio = true;
    state.result = { places };
    for (const [kind, duracion, estado] of [["clip", 5, "Muddy shirt."], ["clip:82", 4, "Clean jacket."]] as const) {
      state.jobs.push([{ jobId: "approved-scene" }]);
      const { request } = await buildDesdeCeroRequest(user, { ...video, clipModel: MUSE_VIDEO }, kind, {});
      expect(request).toMatchObject({ duration: duracion });
      expect(request.prompt).toContain(estado);
      expect(request.prompt).toContain("White VW");
      expect(request.prompt).not.toContain("shots with hard cuts");
    }
  });
  it("corrige un plano o el grupo completo y suma solo sus tomas", () => {
    const places = planos("ABA");
    expect(correctionClipIndices("Cambia la toma 3", places, 7000)).toEqual([0]);
    expect(correctionClipIndices("Del segundo 0 al segundo 3", places, 7000)).toEqual([0, 1]);
    expect(correctionClipIndices("Todo el vídeo", places, 7000)).toEqual([0, 1]);
    expect(correctionClipIndices("En el segundo 2,5", places, 7000)).toEqual([82]);
    const plan = productionPlanOf({ ...video, clipModel: MUSE_VIDEO }, { places, cardCoverage: [{ shot: 2, phrase: "final" }] }, MUSE_VIDEO);
    expect(plan.generated[0]).toMatchObject({ durationS: 2, covers: ["final"] });
  });
  it("no atraviesa cortes, acorta sin congelar y protege la voz", () => {
    expect(inicioDeHistoria(-1, 2100, [1500, 2200], 4000)).toBe(2200);
    expect(inicioDeHistoria(0, 2100, [3000], 4000)).toBe(2100);
    expect(ajustarAVentana(1000, [1000, 1800], 4000, 1000)).toEqual({ startMs: 1040, durationMs: 720, speed: 1 });
    expect(ajustarAVentana(0, [2000], 4000, 1000, true).speed).toBe(1.1);
    expect(ajustarAVentana(0, [2000], 4000, 1000).speed).toBe(1.5);
    // Un destello (dos cortes muy juntos) no tira el montaje.
    expect(ajustarAVentana(1050, [1000, 1200], 4000, 1000).startMs).toBe(1240);
    expect(ajustarAVentana(3900, [3800], 4000, 1000).startMs).toBeLessThan(3600);
  });
});
