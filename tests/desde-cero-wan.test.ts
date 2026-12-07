import { beforeEach, describe, expect, it, vi } from "vitest";
import { normalizeScenes, pairAt, sceneIndexOf, sceneShots, type ShotPlace } from "@/server/videos/tomas";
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
  requirePinterestRefs: state.pins, readyPinterestRefs: state.readyPins,
  readPinterestImage: async (sha: string) => ({ data: Buffer.from(sha), mime: "image/jpeg" }),
  ownerCorrections: async () => [], correctionsPrompt: () => "", PHONE_LOOK: "Phone photo.", PLACE_IS_REFERENCE: () => "Use the real place.",
}));
vi.mock("@/server/avatars", () => ({ readAvatarImage: async (id: number) => ({ data: Buffer.from(`person-${id}`), mime: "image/jpeg" }) }));
vi.mock("@/server/photos", () => ({ readProductPhoto: async (_: unknown, id: number) => ({ data: Buffer.from(String(id)), mime: "image/jpeg" }) }));
vi.mock("@/server/higgsfield", () => ({ ensureMedia: state.media }));
vi.mock("@/server/videos/clip", async original => ({
  ...await original<typeof import("@/server/videos/clip")>(),
  croppedReplicaMedia: (...args: unknown[]) => state.crop(...args),
}));
vi.mock("@/server/videos/frame", () => ({ getImageModel: async () => "nano_banana_pro", NO_PEOPLE_PICTURES: "" }));
vi.mock("@/server/videos/mejoras/corrections", () => ({ learnedSuffix: async () => "" }));
vi.mock("@/server/videos/prompt-check", () => ({ checkImagePrompt: () => [], checkVideoPrompt: () => [], PROMPT_BLACKLIST: [], PROMPT_ERROR: "prompt" }));

import { buildDesdeCeroRequest, shotVideo, wanClipSeconds, wanLanguage, wanTimedAction } from "@/server/videos/desde-cero";
import { wanMethodClips, WAN_HOOK_MS } from "@/server/videos/edits";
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

describe("Método Wan aprobado (MuffelGrün 264 y 296, 07/12/2026)", () => {
  it("la escena con producto va en modo referencias: escena aprobada + foto del producto, sin start_image", async () => {
    state.jobs.push([{ jobId: "approved-scene" }]);
    const built = await buildDesdeCeroRequest(user, { ...video, clipModel: WAN_PRIME }, "clip", {});
    const request = built.request as import("@/connectors/higgsfield").HfVideoRequest;
    expect(request.medias.map(m => m.role)).not.toContain("start_image");
    expect(request.medias).toContainEqual({ role: "image_references", value: "media-10" });
    expect(request.prompt).toContain("it is the exact first frame and scene. Start exactly from it and keep the same room, people, clothes and positions");
    expect(request.prompt).toMatch(/@Image2 and @Image3 show the exact product: keep it identical/);
    expect(request.prompt).toContain("0–0.5 s: the action is already in motion from the very first frame");
    expect(request.prompt).toMatch(/the natural reaction right after it/);
    expect(request.prompt).toContain("laughter and short spontaneous reactions");
    expect(request.prompt).not.toContain("No speech, no voices");
    expect(request.prompt).not.toContain("Only the first");
    expect(request).toMatchObject({ resolution: "720p", aspectRatio: "9:16", generateAudio: true });
  });
  it("con referencia, añade el tramo de la acción como vídeo de referencia y lo cita solo para la acción", async () => {
    state.jobs.push([{ jobId: "approved-scene" }]);
    const withReference = { ...video, clipModel: WAN_PRIME, referenceStatus: "ready", referenceStorageKey: "ref/9.mp4" } as unknown as Video;
    const built = await buildDesdeCeroRequest(user, withReference, "clip:1", {});
    expect(state.crop).toHaveBeenCalledWith(withReference, {}, { startMs: 2000, endMs: 4000 }, 2000);
    expect(built.request.medias.at(-1)).toEqual({ role: "video_references", value: "reference-action" });
    expect(built.request.prompt).toContain("Video 1 shows only the action to copy (its movement and timing), not its people, its room or its objects.");
  });
  it("sin referencia («crear desde cero») no hay vídeo de referencia", async () => {
    state.jobs.push([{ jobId: "approved-scene" }]);
    const built = await buildDesdeCeroRequest(user, { ...video, clipModel: WAN_PRIME, referenceStatus: "not_required", referenceStorageKey: "x" } as unknown as Video, "clip", {});
    expect(state.crop).not.toHaveBeenCalled();
    expect(built.request.medias.some(m => m.role === "video_references")).toBe(false);
    expect(built.request.prompt).not.toContain("Video 1");
  });
  it("start_image solo cuando la escena aprobada basta (sin producto, personas ni acción que copiar)", async () => {
    state.result = { places: normalizeScenes([shot(0, 1, { productVisible: false, packagingVisible: false }), shot(1, 1)]) };
    state.jobs.push([{ jobId: "approved-scene" }]);
    const built = await buildDesdeCeroRequest(user, { ...video, clipModel: WAN_PRIME }, "clip", {});
    expect(built.request.medias).toEqual([{ role: "start_image", value: "approved-scene" }]);
  });
  it("pide 3–6 s a Wan y el audio en el idioma del país", () => {
    expect([500, 1000, 2000, 3000, 4000, 5500, 8000].map(wanClipSeconds)).toEqual([3, 3, 4, 5, 6, 6, 8]);
    expect(wanLanguage("de")).toBe("German");
    expect(wanLanguage("ita")).toBe("Italian");
    expect(wanLanguage(null)).toBe("the language of the target country");
    const lines = wanTimedAction("She opens the box.", 3).split("\n");
    expect(lines[0]).toBe("In this scene (3.0 s, with timings):");
    expect(lines[1]).toMatch(/^0–0\.5 s: /);
    expect(lines[2]).toBe("0.5–2.1 s: She opens the box.");
    expect(lines[3]).toMatch(/^2\.1–3\.0 s: /);
  });
  it("Seedance no cambia: sigue con start_image y su contrato de solo ambiente", async () => {
    state.jobs.push([{ jobId: "approved-scene" }]);
    const built = await buildDesdeCeroRequest(user, { ...video, clipModel: SEEDANCE }, "clip", {});
    expect(built.request.medias[0]).toEqual({ role: "start_image", value: "approved-scene" });
    expect(built.request.prompt).toContain("No speech, no voices");
    expect(built.request.prompt).not.toContain("0–0.5 s: the action is already in motion");
  });
  it("el montaje recibe gancho + cuerpos enteros, uno por clip generado", async () => {
    const find = vi.fn(async (i: number) => ({ jobId: `job-${i}`, url: `https://x/${i}.mp4` }));
    const clips = await wanMethodClips([{ index: 0, sourceIndex: 0 }, { index: 1, sourceIndex: 1 }, { index: 2, sourceIndex: 1 }, { index: 3 }], find);
    expect(clips).toEqual([
      { role: "hook", jobId: "job-0", url: "https://x/0.mp4" },
      { role: "body", jobId: "job-1", url: "https://x/1.mp4" },
      { role: "body", jobId: "job-3", url: "https://x/3.mp4" },
    ]);
    expect(clips.some(c => "trim" in c)).toBe(false);
    expect(WAN_HOOK_MS).toBe(3500);
    await expect(wanMethodClips([{ index: 0 }], async () => null)).rejects.toMatchObject({ status: 409 });
  });
});
