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
  requirePinterestRefs: state.pins, readyPinterestRefs: state.readyPins,
  readPinterestImage: async (sha: string) => ({ data: Buffer.from(sha), mime: "image/jpeg" }),
  ownerCorrections: async () => [], correctionsPrompt: () => "", PHONE_LOOK: "Phone photo.", PLACE_IS_REFERENCE: () => "Use the real place.",
}));
vi.mock("@/server/avatars", () => ({ readAvatarImage: async (id: number) => ({ data: Buffer.from(`person-${id}`), mime: "image/jpeg" }) }));
vi.mock("@/server/photos", () => ({ readProductPhoto: async (_: unknown, id: number) => ({ data: Buffer.from(String(id)), mime: "image/jpeg" }) }));
vi.mock("@/server/higgsfield", () => ({ ensureMedia: state.media }));
vi.mock("@/server/videos/frame", () => ({ getImageModel: async () => "nano_banana_pro", NO_PEOPLE_PICTURES: "" }));
vi.mock("@/server/videos/mejoras/corrections", () => ({ learnedSuffix: async () => "" }));
vi.mock("@/server/videos/prompt-check", () => ({ checkImagePrompt: () => [], checkVideoPrompt: () => [], PROMPT_BLACKLIST: [], PROMPT_ERROR: "prompt" }));

import { buildDesdeCeroRequest, shotVideo } from "@/server/videos/desde-cero";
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
});


import { DESDE_CERO_CLIP_MODELS, resolveVideoClipModel, SEEDANCE, WAN_PRIME } from "@/lib/clip-models";
import { briefOf } from "@/server/videos/brief";
import { clipModelProblem } from "@/server/videos/videos";
import { segmentModel, resolveSegments } from "@/server/videos/segment-plan";
import { productionPlanOf } from "@/server/videos/tomas";
import { ownClipModel, submittedClipModel } from "@/components/batches/draft";

describe("Desde cero con Wan Prime", () => {
  it("resuelve Wan solo si está elegido, y conserva Seedance por defecto", () => {
    expect(DESDE_CERO_CLIP_MODELS).toEqual([SEEDANCE, WAN_PRIME]);
    for (const clipModel of [null, undefined, "auto", "hf_mult_motion_control", "otro", SEEDANCE, WAN_PRIME]) {
      const expected = clipModel === WAN_PRIME ? WAN_PRIME : SEEDANCE;
      expect(resolveVideoClipModel({ kind: "desde_cero", clipModel })).toBe(expected);
      expect(briefOf({ ...video, clipModel, productNotes: null, answers: null }).clipModel).toBe(expected);
    }
    expect(ownClipModel({ kind: "desde_cero", clipModel: "hf_mult_motion_control" })).toBe(SEEDANCE);
    expect(ownClipModel({ kind: "desde_cero", clipModel: WAN_PRIME, clipModelExplicit: true })).toBe(WAN_PRIME);
    expect(submittedClipModel({ clipModel: WAN_PRIME, clipModelExplicit: true })).toBe(WAN_PRIME);
    expect(clipModelProblem({ ...video, clipModel: WAN_PRIME, segmentDurationMs: 1000 })).toBeNull();
    expect(segmentModel({ kind: "desde_cero", choice: WAN_PRIME, requestedModel: SEEDANCE, part: "whole", bodySource: "generated" }).model).toBe(WAN_PRIME);
  });
  it.each([0, 1, 2, 3])("envía todas las imágenes como referencias y primero la escena aprobada, toma %i", async index => {
    state.jobs.push([{ jobId: "approved-scene" }]);
    const built = await buildDesdeCeroRequest(user, { ...video, clipModel: WAN_PRIME }, index === 0 ? "clip" : `clip:${index}`, {});
    expect(built.request).toMatchObject({ model: WAN_PRIME, aspectRatio: "9:16", resolution: "720p", generateAudio: true, enableThinking: false });
    expect(built.request.medias[0]).toEqual({ role: "image_references", value: "approved-scene" });
    expect(built.request.medias.every(m => m.role === "image_references")).toBe(true);
    expect(built.request.prompt).toMatch(/^@Image1 is the first frame of this clip:/);
    const { checkVideoPrompt } = await vi.importActual<typeof import("@/server/videos/prompt-check")>("@/server/videos/prompt-check");
    // El contrato de Wan sin vídeo fuente conserva las etiquetas canónicas @ImageN.
    const manifest = built.request.medias.map((_, i) => ({ index: i + 1, tag: `@Image${i + 1}`, source: { kind: "approved_frame" }, role: "referencia" })) as import("@/server/videos/manifest").ManifestItem[];
    expect(checkVideoPrompt(built.request.prompt, manifest).filter(issue => issue.level === "error")).toEqual([]);
    expect(built.request).not.toHaveProperty("mode");
    expect(built.request).not.toHaveProperty("bitrateMode");
    expect(built.request).toHaveProperty("duration", 4);
  });
  it("pone la corrección del dueño antes del anclaje de @Image1", async () => {
    state.jobs.push([{ jobId: "approved-scene" }]); state.correction = "Move more slowly";
    const built = await buildDesdeCeroRequest(user, { ...video, clipModel: WAN_PRIME }, "clip", {});
    expect(built.request.prompt).toMatch(/^Owner correction for this new clip: Move more slowly/);
    expect(built.request.prompt.indexOf("Move more slowly")).toBeLessThan(built.request.prompt.indexOf("@Image1 is the first frame"));
  });
  it("el plan conserva Wan aunque un segmento antiguo solicite Seedance", () => {
    const segments = resolveSegments([{ id: "shot", startS: 0, endS: 2, part: "whole", requestedModel: SEEDANCE } as Parameters<typeof resolveSegments>[0][number]], { kind: "desde_cero", choice: WAN_PRIME, bodySource: "generated" });
    expect(segments[0].effectiveModel).toBe(WAN_PRIME);
    const plan = productionPlanOf({ ...video, clipModel: WAN_PRIME }, state.result, WAN_PRIME);
    expect(plan.generated.every(shot => shot.model === WAN_PRIME)).toBe(true);
  });
  it("incluye primero la apertura aprobada también en desgloses antiguos", async () => {
    state.result = { places: [shot(0), shot(1)] };
    state.jobs.push([{ jobId: "legacy-opening" }]);
    const built = await buildDesdeCeroRequest(user, { ...video, clipModel: WAN_PRIME }, "clip:1", {});
    expect(built.request.medias[0]).toEqual({ role: "image_references", value: "legacy-opening" });
    expect(built.request.prompt).toMatch(/^@Image1 is the first frame/);
    expect(built.request.prompt).not.toContain("@Image1 is an identity reference only");
  });
  it("rechaza más de diez referencias sin omitir producto ni personas", async () => {
    state.jobs.push([{ jobId: "approved-scene" }]);
    const places = state.result.places as ShotPlace[];
    places[0].peopleIds = Array.from({ length: 10 }, (_, i) => `p${i}`);
    state.result.people = places[0].peopleIds.map(id => ({ id, gender: "mujer", approxAge: 30, notes: "", appearances: [], opening: true }));
    state.result.autoAvatars = places[0].peopleIds.map((personId, i) => ({ personId, avatarId: 70 + i }));
    await expect(buildDesdeCeroRequest(user, { ...video, clipModel: WAN_PRIME }, "clip", {})).rejects.toMatchObject({ status: 409, message: expect.stringContaining("Wan 3.0 Prime (10 imágenes)") });
  });
});
