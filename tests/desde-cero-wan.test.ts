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

import { buildDesdeCeroRequest, cutFreeRange, shotVideo, toAnalysis, wanClipSeconds, wanDesgloseRules, wanLanguage, wanTimedAction, withoutCuts, withProductBoxes, WAN_ONE_SHOT, type DesdeCeroAnswer } from "@/server/videos/desde-cero";
import { multiShotsOf } from "@/server/videos/tomas";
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
  it("resuelve Wan solo si está elegido, y usa Muse por defecto", () => {
    expect(DESDE_CERO_CLIP_MODELS).toEqual(["muse_video_2_0", WAN_PRIME, "happy_wan_prime", "seedance_2_6", SEEDANCE]);
    for (const clipModel of [null, undefined, "auto", "hf_mult_motion_control", "otro", "seedance_2_6", SEEDANCE, WAN_PRIME, "happy_wan_prime", "muse_video_2_0"]) {
      const expected = clipModel === WAN_PRIME || clipModel === "happy_wan_prime" || clipModel === "seedance_2_6" || clipModel === SEEDANCE ? clipModel : "muse_video_2_0";
      expect(resolveVideoClipModel({ kind: "desde_cero", clipModel })).toBe(expected);
      expect(briefOf({ ...video, clipModel, productNotes: null, answers: null }).clipModel).toBe(expected);
    }
    expect(ownClipModel({ kind: "desde_cero", clipModel: "hf_mult_motion_control" })).toBe("muse_video_2_0");
    expect(ownClipModel({ kind: "desde_cero", clipModel: WAN_PRIME, clipModelExplicit: true })).toBe(WAN_PRIME);
    expect(submittedClipModel({ clipModel: WAN_PRIME, clipModelExplicit: true })).toBe(WAN_PRIME);
    expect(clipModelProblem({ ...video, clipModel: WAN_PRIME, segmentDurationMs: 1000 })).toBeNull();
    expect(segmentModel({ kind: "desde_cero", choice: WAN_PRIME, requestedModel: SEEDANCE, part: "whole", bodySource: "generated" }).model).toBe(WAN_PRIME);
  });
  it("genera desde cero con Seedance 2.6 a partir de la imagen aprobada", async () => {
    state.jobs.push([{ jobId: "approved-scene" }]);
    const built = await buildDesdeCeroRequest(user, { ...video, clipModel: "seedance_2_6", clipResolution: "480p" }, "clip", {});
    expect(built.request).toMatchObject({ model: "seedance_2_6", mode: "omni_reference", resolution: "720p", generateAudio: true, duration: 4 });
    expect(built.request.medias[0]).toEqual({ role: "start_image", value: "approved-scene" });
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
    // Una toma de 2 s: 3 s a Wan (la toma + 1 s), la misma duración que dice el prompt.
    expect(built.request).toHaveProperty("duration", 3);
    expect(built.request.prompt).toContain("This clip lasts 3.0 s. The action of this shot takes exactly 2.0 s");
  });
  it("pone la corrección del dueño antes del anclaje de @Image1", async () => {
    state.jobs.push([{ jobId: "approved-scene" }]); state.correction = "Move more slowly";
    const built = await buildDesdeCeroRequest(user, { ...video, clipModel: WAN_PRIME }, "clip", {});
    expect(built.request.prompt).toMatch(/^Owner correction for this new clip: Move more slowly/);
    expect(built.request.prompt.indexOf("Move more slowly")).toBeLessThan(built.request.prompt.indexOf("@Image1 is the first frame"));
  });
  it("la corrección que pide Genjutsu manda el tramo de la referencia sin rótulos (franjas del desglose incluidas)", async () => {
    const takes = [{ desdeS: 0, hastaS: 2, duracionS: 2, queSeVe: "a", camara: "b", rotulos: [{ top: 0.15, bottom: 0.3 }] }];
    state.result = { ...state.result, referenceTakes: takes };
    state.jobs.push([{ jobId: "approved-scene" }]); state.correction = "vuelve a generar el gancho usando genjutsu motion transfer";
    const withReference = { ...video, clipModel: WAN_PRIME, referenceStatus: "ready", referenceStorageKey: "ref/9.mp4", cutsMs: [2000, 4000] } as unknown as Video;
    const built = await buildDesdeCeroRequest(user, withReference, "clip", {});
    expect(state.crop).toHaveBeenCalledTimes(1);
    expect(state.crop.mock.calls[0][2]).toMatchObject({ range: { startMs: 0 }, silent: true, takes });
    expect(built.request.medias.at(-1)).toEqual({ role: "video_references", value: "reference-action" });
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
    expect(request.prompt).toMatch(/@Image2 shows the exact product: keep it identical/);
    expect(request.prompt).toMatch(/@Image3 is the exact product box/);
    expect(request.prompt).toContain("0–2.0 s: the action is already in motion from the very first frame");
    // Toma sin personas (solo manos): sin reacción ni risas (vídeo 80 de EisWerk).
    expect(request.prompt).not.toMatch(/the natural reaction right after it/);
    expect(request.prompt).not.toContain("laughter");
    expect(request.prompt).toContain("2.0–3.0 s: the final state stays still and visible; no new action and no repetition of the action.");
    expect(request.prompt).not.toContain("No speech, no voices");
    expect(request.prompt).not.toContain("Only the first");
    expect(request).toMatchObject({ resolution: "720p", aspectRatio: "9:16", generateAudio: true });
  });
  it("con referencia, añade el tramo de la acción (sin cruzar cortes) como vídeo de referencia y lo cita solo para la acción", async () => {
    (state.result.places as ShotPlace[])[1].actionFromReference = true;
    state.jobs.push([{ jobId: "approved-scene" }]);
    const withReference = { ...video, clipModel: WAN_PRIME, referenceStatus: "ready", referenceStorageKey: "ref/9.mp4", cutsMs: [2000, 4000] } as unknown as Video;
    const built = await buildDesdeCeroRequest(user, withReference, "clip:1", {});
    // Sin relleno congelado: el tramo tal cual (vídeo 80).
    expect(state.crop).toHaveBeenCalledWith(withReference, {}, { range: { startMs: 2000, endMs: 4000 }, takes: undefined, silent: true });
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
    state.result = { places: normalizeScenes([shot(0, 1, { productVisible: false, packagingVisible: false, imagePrompt: "A desk.", videoPrompt: "{START} The camera moves closer." }), shot(1, 1)]) };
    state.jobs.push([{ jobId: "approved-scene" }]);
    const built = await buildDesdeCeroRequest(user, { ...video, clipModel: WAN_PRIME }, "clip", {});
    expect(built.request.medias).toEqual([{ role: "start_image", value: "approved-scene" }]);
  });
  it("Muse Video 2.0 desde cero: solo imágenes, nunca start_image ni vídeo de la acción, y 4 s como mínimo en la petición y en el prompt", async () => {
    (state.result.places as ShotPlace[])[1].actionFromReference = true;
    state.jobs.push([{ jobId: "approved-scene" }]);
    const withReference = { ...video, clipModel: "muse_video_2_0", referenceStatus: "ready", referenceStorageKey: "ref/9.mp4", cutsMs: [2000, 4000] } as unknown as Video;
    const built = await buildDesdeCeroRequest(user, withReference, "clip:1", {});
    expect(state.crop).not.toHaveBeenCalled();
    expect(built.request).toMatchObject({ model: "muse_video_2_0", aspectRatio: "9:16", generateAudio: true, duration: 4 });
    expect(built.request.medias[0]).toEqual({ role: "image_references", value: "approved-scene" });
    expect(built.request.medias.every(m => m.role === "image_references")).toBe(true);
    expect(built.request.prompt).toContain("This clip lasts 4.0 s.");
    // Con una escena que bastaría sola, Wan usaría start_image; Muse no lo tiene.
    state.result = { places: normalizeScenes([shot(0, 1, { productVisible: false, packagingVisible: false, imagePrompt: "A desk.", videoPrompt: "{START} The camera moves closer." }), shot(1, 1)]) };
    state.jobs.push([{ jobId: "approved-scene" }]);
    const alone = await buildDesdeCeroRequest(user, { ...video, clipModel: "muse_video_2_0" } as unknown as Video, "clip", {});
    expect(alone.request.medias).toEqual([{ role: "image_references", value: "approved-scene" }]);
    expect(wanClipSeconds(500, { minS: 4 })).toBe(4);
  });
  it("pide a Wan la toma + 1 s (mínimo 3) y el audio en el idioma del país", () => {
    expect([500, 1000, 2000, 3000, 3833, 5500, 8000, 20000].map(ms => wanClipSeconds(ms))).toEqual([3, 3, 3, 4, 5, 7, 9, 15]);
    expect(wanLanguage("de")).toBe("German");
    expect(wanLanguage("ita")).toBe("Italian");
    expect(wanLanguage(null)).toBe("the language of the target country");
    const lines = wanTimedAction("She opens the box.", 3, 4).split("\n");
    expect(lines[0]).toBe("This clip lasts 4.0 s. The action of this shot takes exactly 3.0 s at the real speed of its reference shot: never slower, never stretched to fill the clip, never repeated. Timings:");
    expect(lines[1]).toMatch(/^0–3\.0 s: the action is already in motion .*: She opens the box\.$/);
    expect(lines[2]).toMatch(/^3\.0–4\.0 s: only the natural reaction right after it/);
    // Una toma corta no se alarga a 2 s y sin personas no hay reacción.
    const short = wanTimedAction("Cream pours.", 0.5, 3, false).split("\n");
    expect(short[0]).toContain("takes exactly 0.5 s");
    expect(short[2]).toBe("0.5–3.0 s: the final state stays still and visible; no new action and no repetition of the action.");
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

describe("Arreglos del vídeo 297 (método Wan)", () => {
  const withRef = { ...video, clipModel: WAN_PRIME, referenceStatus: "ready", referenceStorageKey: "ref/9.mp4", cutsMs: [2000, 4000, 6000] } as unknown as Video;
  it("sin parejas: cada toma es su propio clip y un solo plano continuo, sin «edited sequence» ni cortes", async () => {
    state.result = { places: normalizeScenes([shot(0, 0), shot(1, 0, { continuesFrom: 0 }), shot(2, 1), shot(3, 1)]) };
    expect(multiShotsOf("desde_cero", state.result, 8000, { clipModel: WAN_PRIME })!.some(s => s.continuesFrom !== undefined)).toBe(false);
    expect(multiShotsOf("desde_cero", state.result, 8000, { clipModel: SEEDANCE })![1].continuesFrom).toBe(0);
    (state.result.places as ShotPlace[])[0].videoPrompt = "{START} She opens the box. Hard cut to the toy on the table. Then she laughs.";
    state.jobs.push([{ jobId: "approved-scene" }]);
    const built = await buildDesdeCeroRequest(user, { ...video, clipModel: WAN_PRIME }, "clip", {});
    expect(built.request.prompt).toContain(WAN_ONE_SHOT);
    expect(built.request.prompt).not.toMatch(/edited sequence|Hard cut|Shot 2/i);
    expect(built.request.prompt).toContain("She opens the box.");
    expect(built.request.prompt).toContain("Then she laughs.");
    expect((built.request as { duration: number }).duration).toBe(3);
  });
  it("withoutCuts quita las frases de cortes y secuencias", () => {
    expect(withoutCuts("This must be a clearly edited sequence of exactly two shots. She presses the head. Hard cut. The toy raises both hands.")).toBe("She presses the head. The toy raises both hands.");
  });
  it("el desglose con Wan no guarda parejas y pide planos continuos y la acción de la referencia", () => {
    const answer = { conceptLogic: "x", people: [], angleAudience: null, localization: [], editTexts: { main: "a", cta: "b" },
      shots: [0, 1].map(i => ({ ...shot(i, i), speakers: [], keepObjects: [], search: "s", workingVisible: false, peopleIds: [], speech: "", imagePrompt: "p", ...(i === 1 ? { continuesFrom: 0, actionFromReference: true } : {}) })) } as unknown as DesdeCeroAnswer;
    const takes = [{ desdeS: 0, hastaS: 2, duracionS: 2, queSeVe: "a", camara: "b" }, { desdeS: 2, hastaS: 4, duracionS: 2, queSeVe: "c", camara: "d" }];
    const wan = (toAnalysis(answer, 4000, [2000], takes, { wan: true }).places as ShotPlace[]);
    expect(wan.some(p => p.continuesFrom !== undefined)).toBe(false);
    expect(wan[1].actionFromReference).toBe(true);
    const seedance = (toAnalysis(answer, 4000, [2000], takes).places as ShotPlace[]);
    expect(seedance[1].continuesFrom).toBe(0);
    expect(seedance[1].actionFromReference).toBeUndefined();
    expect(wanDesgloseRules(false)).toMatch(/UN SOLO PLANO CONTINUO[^]*No uses continuesFrom[^]*actionFromReference: true SOLO/);
    expect(wanDesgloseRules(true)).not.toContain("actionFromReference");
  });
  it("vídeo de referencia solo con la acción concreta (también en el gancho), nunca en tomas sin ella", async () => {
    state.result = { places: normalizeScenes([shot(0, 0, { actionFromReference: true }), shot(1, 1), shot(2, 1, { actionFromReference: true }), shot(3, 1)]) };
    // El gancho con su gesto de la referencia lleva su vídeo (auditoría del 08/12/2026: era la toma más floja).
    state.jobs.push([{ jobId: "approved-scene" }]);
    const hook = await buildDesdeCeroRequest(user, withRef, "clip", {});
    expect(state.crop).toHaveBeenCalledWith(withRef, {}, { range: { startMs: 0, endMs: 2000 }, takes: undefined, silent: true });
    expect(hook.request.medias.at(-1)).toEqual({ role: "video_references", value: "reference-action" });
    state.crop.mockClear();
    state.jobs.push([{ jobId: "approved-scene" }]);
    const without = await buildDesdeCeroRequest(user, withRef, "clip:1", {});
    expect(without.request.medias.some(m => m.role === "video_references")).toBe(false);
    expect(state.crop).not.toHaveBeenCalled();
    state.jobs.push([{ jobId: "approved-scene" }]);
    const built = await buildDesdeCeroRequest(user, withRef, "clip:2", {});
    expect(state.crop).toHaveBeenCalledWith(withRef, {}, { range: { startMs: 4000, endMs: 6000 }, takes: undefined, silent: true });
    expect(built.request.medias.at(-1)).toEqual({ role: "video_references", value: "reference-action" });
  });
  it("el tramo nunca cruza un corte de la referencia", () => {
    expect(cutFreeRange(2000, 5000, [1000, 3300, 4100])).toEqual({ startMs: 2000, endMs: 3300 });
    expect(cutFreeRange(2000, 4000, [2000, 4000])).toEqual({ startMs: 2000, endMs: 4000 });
  });
  it("las cajas de la escena son las del producto: foto de la caja y el prompt la nombra", async () => {
    state.result = { places: normalizeScenes([shot(0, 0, { packagingVisible: false, description: "La estantería llena de cajas", videoPrompt: "{START} The camera reveals the shelf." }), shot(1, 1)]) };
    expect(withProductBoxes((state.result.places as ShotPlace[])[0]).packagingVisible).toBe(true);
    expect(withProductBoxes({ ...shot(0, 0, { packagingVisible: false, description: "Ella se ríe", videoPrompt: "She laughs.", imagePrompt: "A woman.", action: "reír" }) }).packagingVisible).toBe(false);
    state.jobs.push([{ jobId: "approved-scene" }]);
    const built = await buildDesdeCeroRequest(user, { ...video, clipModel: WAN_PRIME }, "clip", {});
    expect(built.request.medias).toContainEqual({ role: "image_references", value: "media-11" });
    expect(built.request.prompt).toMatch(/@Image3 is the exact product box: .*a shelf of boxes is completely full of these stacked product boxes; never generic, plain or brown boxes/);
    // Seedance no cambia: sin la detección de cajas.
    state.jobs.push([{ jobId: "approved-scene" }]);
    const seedance = await buildDesdeCeroRequest(user, { ...video, clipModel: SEEDANCE }, "clip", {});
    expect(seedance.request.medias).not.toContainEqual({ role: "image_references", value: "media-11" });
  });
});
