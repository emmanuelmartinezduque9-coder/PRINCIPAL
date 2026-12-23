import { beforeEach, describe, expect, it, vi } from "vitest";
import { normalizeScenes, pairAt, sceneIndexOf, sceneShots, type ShotPlace } from "@/server/videos/tomas";
import type { Video } from "@/server/videos/videos";
import type { AuthUser } from "@/server/auth";

const state = vi.hoisted(() => ({
  result: {} as Record<string, unknown>, jobs: [] as unknown[],
  pins: vi.fn(), readyPins: vi.fn(), media: vi.fn(), correction: "",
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
vi.mock("@/server/videos/frame", () => ({ getImageModel: async () => "nano_banana_pro", NO_PEOPLE_PICTURES: "" }));
vi.mock("@/server/videos/mejoras/corrections", () => ({ learnedSuffix: async () => "" }));
vi.mock("@/server/videos/prompt-check", () => ({ checkImagePrompt: () => [], checkVideoPrompt: () => [], PROMPT_BLACKLIST: [], PROMPT_ERROR: "prompt", withoutAddresses: (text: string) => text, withoutBlacklist: (text: string) => text }));
vi.mock("@/server/products", () => {
  const getProductFor = async () => ({ physicalFacts: { lengthCm: null, widthCm: null, heightCm: null, comparisonObject: "Mano adulta: se sostiene entera con una sola mano", mountingPoint: null, source: "prueba" } });
  return { getProductFor, getVideoProduct: getProductFor };
});

import { buildDesdeCeroRequest, shotVideo, toAnalysis } from "@/server/videos/desde-cero";
const shot = (i: number, sceneIndex?: number, extra: Partial<ShotPlace> = {}): ShotPlace => ({
  startS: i * 2, endS: i * 2 + 2, place: `place ${sceneIndex}`, action: "Draw", keepObjects: [], ownerEnvironment: false,
  sceneIndex, description: `drawing ${i}`, peopleIds: [], productVisible: true, packagingVisible: true,
  imagePrompt: "Product {ARTICLE}. Box {PACKAGING}. Place {PLACE}.", videoPrompt: "{START} then draw with {ARTICLE}.", speech: "", ...extra,
});
const video = { id: 9, clipModel: "seedance_2_5", createdBy: 1, productId: 2, kind: "desde_cero", segmentDurationMs: 8000, approvedFrameResultId: 100,
  tramoApprovals: { "frame:1": 101 }, avatarMode: "ninguno", environmentPhotoId: null, clipResolution: "720p" } as unknown as Video;
const user = { id: 1 } as AuthUser;

beforeEach(() => {
  vi.clearAllMocks(); state.jobs = []; state.correction = "";
  state.result = { places: normalizeScenes([shot(0, 8), shot(1, 8), shot(2, 20), shot(3, 20)]) };
  state.readyPins.mockImplementation(async (_: number, scene: number) => [`pin-${scene}`]);
  state.media.mockImplementation(async (_: number, file: { bytes: Buffer }) => `media-${file.bytes.toString()}`);
  state.pins.mockResolvedValue(undefined);
});

describe("Desde cero: imágenes por escena (05/12/2026)", () => {
  it("normaliza índices por grupos consecutivos, sin unir escenas no consecutivas", () => {
    const shots = normalizeScenes([shot(0, 9), shot(1, 9), shot(2, 3), shot(3, 9)]);
    expect(shots.map(s => s.sceneIndex)).toEqual([0, 0, 1, 2]);
    expect(sceneShots(shots)).toHaveLength(3);
    expect(shots[1].imagePrompt).toBe("");
    expect(normalizeScenes(shots)).toEqual(shots);
  });
  it("una imagen por escenario aunque cambie la acción o se vuelva al sitio (EisWerk 151)", () => {
    const toma = (i: number, sitio: string) => ({ ...shot(i, i), sitio, startS: i * 2, endS: i * 2 + 2, search: "", speakers: [], keepObjects: [], peopleIds: [], workingVisible: false, productVisible: true, packagingVisible: true, ownerEnvironment: false, description: "d", speech: "" });
    const answer = { conceptLogic: "idea", shots: ["mcdonalds", "mcdonalds", "casa", "mcdonalds", "casa"].map((s, i) => toma(i, s)), people: [], angleAudience: null, localization: [], editTexts: { main: "a", cta: "b" } };
    const places = toAnalysis(answer as never, 10000, [2000, 4000, 6000, 8000], undefined, { wan: true }).places as ShotPlace[];
    expect(places.map(p => p.sceneIndex)).toEqual([0, 0, 1, 0, 1]);
    expect(sceneShots(places)).toHaveLength(2);
    expect(places.map(p => !!p.imagePrompt)).toEqual([true, false, true, false, false]);
    expect(normalizeScenes(places)).toEqual(places);
  });
  it("solo la primera toma del escenario arranca de su imagen; las demás la llevan de referencia", async () => {
    state.result = { places: normalizeScenes([shot(0, 0, { sitio: "a" }), shot(1, 0, { sitio: "a" }), shot(2, 1, { sitio: "b" })]) };
    state.jobs.push([{ jobId: "escenario" }]);
    const primera = await buildDesdeCeroRequest(user, video, "clip", {});
    expect(primera.request.medias).toContainEqual({ role: "start_image", value: "escenario" });
    state.jobs = [[{ jobId: "escenario" }]];
    const segunda = await buildDesdeCeroRequest(user, video, "clip:1", {});
    expect(segunda.request.medias).toContainEqual({ role: "image_references", value: "escenario" });
    expect(segunda.request.medias.some(m => m.role === "start_image")).toBe(false);
    expect(segunda.request.prompt).toContain("REFERENCE, not the first frame");
  });
  it("la pareja comparte escena, un clip y una imagen aunque el modelo dé otro índice", () => {
    const shots = normalizeScenes([shot(0, 8), shot(1, 90, { continuesFrom: 0 }), shot(2, 4)]);
    expect(shots.map(s => s.sceneIndex)).toEqual([0, 0, 1]);
    expect(pairAt(shots, 0)).toBe(shots[1]);
    expect(sceneShots(shots)).toHaveLength(2);
  });
  it("una petición por escena, count 1, con sus Pinterest, producto exacto y caja", async () => {
    for (const [scene, kind] of [[0, "frame"], [1, "frame:1"]] as const) {
      const built = await buildDesdeCeroRequest(user, video, kind, {});
      expect(built.count).toBe(1);
      expect(state.pins).toHaveBeenLastCalledWith(video.id, scene);
      expect(built.request.medias).toEqual(expect.arrayContaining([
        { role: "image_references", value: `media-pin-${scene}` },
        { role: "image_references", value: "media-10" }, { role: "image_references", value: "media-11" },
      ]));
    }
  });
  it("la referencia manual sustituye Pinterest solo en la escena que cubre", async () => {
    const shots = state.result.places as ShotPlace[];
    shots[2].ownerEnvironment = true;
    const built = await buildDesdeCeroRequest(user, { ...video, environmentPhotoId: 44 }, "frame:1", {});
    expect(state.pins).not.toHaveBeenCalled();
    expect(built.request.medias).toContainEqual({ role: "image_references", value: "media-44" });
    await buildDesdeCeroRequest(user, { ...video, environmentPhotoId: 44 }, "frame", {});
    expect(state.pins).toHaveBeenCalledWith(video.id, 0);
  });
  it("las fotos del producto van las primeras, con la orden de copiarlo 1:1 y su tamaño (MuffelGrün vídeo 22)", async () => {
    const built = await buildDesdeCeroRequest(user, video, "frame:1", {});
    expect(built.request.medias[0]).toEqual({ role: "image_references", value: "media-10" });
    expect(built.request.prompt).toMatch(/^THE PRODUCT COMES FIRST\. image 1 is a photo of the exact product/);
    expect(built.request.prompt).toMatch(/twice as tall as a coffee mug/);
  });
  it("adjunta una escena anterior aprobada solo para continuidad de sitio", async () => {
    const shots = state.result.places as ShotPlace[];
    shots[2].place = shots[0].place;
    state.jobs.push([{ jobId: "previous-scene" }]);
    const built = await buildDesdeCeroRequest(user, video, "frame:1", {});
    expect(built.request.medias).toContainEqual({ role: "image_references", value: "previous-scene" });
    expect(built.request.prompt).toContain("ONLY a continuity reference");
    expect(built.request.prompt).toContain("Never take the product from it");
    expect(built.request.medias.some(m => m.role === "start_image")).toBe(false);
  });
  it("adjunta la persona real asignada y conserva su aprobación por escena", async () => {
    const shots = state.result.places as ShotPlace[];
    shots[2].peopleIds = ["p1"];
    state.result.people = [{ id: "p1", gender: "mujer", approxAge: 30, notes: "", appearances: [], opening: false }];
    state.result.autoAvatars = [{ personId: "p1", avatarId: 70 }];
    const built = await buildDesdeCeroRequest(user, video, "frame:1", {});
    expect(built.request.medias).toContainEqual({ role: "image_references", value: "media-person-70" });
    expect([0, 1, 2, 3].map(i => shotVideo(video, shots, i).approvedFrameResultId)).toEqual([100, 100, 101, 101]);
  });
  it("nunca pide la imagen sin Pinterest listo", async () => {
    state.pins.mockRejectedValueOnce(new Error("Buscando referencias de Pinterest"));
    await expect(buildDesdeCeroRequest(user, video, "frame:1", {})).rejects.toThrow("Pinterest");
    expect(state.media).not.toHaveBeenCalled();
  });
  it.each([0, 1, 2, 3])("clip de toma %i arranca de la imagen aprobada de su escena", async index => {
    const scene = index < 2 ? 0 : 1;
    state.jobs.push([{ jobId: `approved-scene-${scene}` }]);
    const built = await buildDesdeCeroRequest(user, video, index === 0 ? "clip" : `clip:${index}`, {});
    expect(built.request.medias).toContainEqual({ role: "start_image", value: `approved-scene-${scene}` });
  });
  it("corregir una escena construye solo esa petición y conserva las otras aprobaciones", async () => {
    const before = structuredClone(video);
    state.correction = "Keep the table blue";
    const built = await buildDesdeCeroRequest(user, video, "frame:1", {});
    expect(built.request.prompt).toContain("Keep the table blue");
    expect(state.pins).toHaveBeenCalledExactlyOnceWith(video.id, 1);
    expect(video).toEqual(before);
    expect(shotVideo(video, state.result.places as ShotPlace[], 0).approvedFrameResultId).toBe(100);
  });
  it("sin escenas explícitas conserva la apertura única y los clips posteriores sin start_image", async () => {
    state.result = { places: [shot(0), shot(1)] };
    const shots = normalizeScenes(state.result.places as ShotPlace[]);
    expect(shots.every((_, i) => sceneIndexOf(shots, i) === 0)).toBe(true);
    expect(sceneShots(shots)).toHaveLength(1);
    await expect(buildDesdeCeroRequest(user, video, "frame:1", {})).rejects.toMatchObject({ status: 409 });
    state.jobs.push([{ jobId: "opening" }]);
    const built = await buildDesdeCeroRequest(user, video, "clip:1", {});
    expect(built.request.medias.some(m => m.role === "start_image")).toBe(false);
  });
});
