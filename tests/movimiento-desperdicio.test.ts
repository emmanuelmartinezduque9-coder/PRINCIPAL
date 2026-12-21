import { beforeEach, describe, expect, it, vi } from "vitest";
import { normalizeScenes, type ShotPlace } from "@/server/videos/tomas";
import type { Video } from "@/server/videos/videos";
import type { AuthUser } from "@/server/auth";

// Auditoría «movimiento y desperdicio» (08/12/2026): «los movimientos son lentos y poco dopamínicos» y tiempo de
// generación evitable (bloqueos repetidos con la misma frase, prompts de Wan de más de 20 000 caracteres).

const state = vi.hoisted(() => ({
  result: {} as Record<string, unknown>, jobs: [] as unknown[], limits: [] as unknown[],
  pins: vi.fn(), readyPins: vi.fn(), media: vi.fn(), crop: vi.fn(),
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
      limit: async () => state.limits.shift() ?? [],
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
vi.mock("@/server/videos/clip", async original => ({
  ...await original<typeof import("@/server/videos/clip")>(),
  croppedReplicaMedia: (...args: unknown[]) => state.crop(...args),
}));
vi.mock("@/server/videos/frame", () => ({ getImageModel: async () => "nano_banana_pro", NO_PEOPLE_PICTURES: "" }));
vi.mock("@/server/videos/mejoras/corrections", () => ({ learnedSuffix: async () => "" }));

import {
  BLOCKED_WAYS, blockedWay, buildDesdeCeroRequest, desdeCeroInstructions, ENERGY_PACING, ENERGY_RULE, slowRequested,
  wanActionRange, wanDesgloseRules, withEnergy, withoutMissingImages,
} from "@/server/videos/desde-cero";
import { BLOCKED } from "@/server/videos/generations";
import { SEEDANCE, WAN_PRIME } from "@/lib/clip-models";
import { WAN_PROMPT_LIMIT } from "@/server/videos/prompt-limit";
import { marketOf } from "@/server/videos/localization";

const shot = (startS: number, endS: number, sceneIndex: number, extra: Partial<ShotPlace> = {}): ShotPlace => ({
  startS, endS, place: "kitchen", action: "Open", keepObjects: [], ownerEnvironment: false, sceneIndex,
  description: "open", peopleIds: [], productVisible: true, packagingVisible: false,
  imagePrompt: "Product {ARTICLE}. Place {PLACE}.", videoPrompt: "{START} The camera slowly pushes in while her hand gently opens {ARTICLE}.", speech: "", ...extra,
});
const video = { id: 9, createdBy: 1, productId: 2, kind: "desde_cero", segmentDurationMs: 6000, approvedFrameResultId: 100,
  tramoApprovals: { "frame:1": 101 }, avatarMode: "ninguno", environmentPhotoId: null, clipResolution: "720p", adaptation: "Ella abre el producto", note: null } as unknown as Video;
const user = { id: 1 } as AuthUser;

beforeEach(() => {
  vi.clearAllMocks(); state.jobs = []; state.limits = [];
  state.result = { places: normalizeScenes([shot(0, 2, 0), shot(2, 3.2, 1), shot(3.2, 6, 2)]) };
  state.readyPins.mockImplementation(async (_: number, scene: number) => [`pin-${scene}`]);
  state.media.mockImplementation(async (_: number, file: { bytes: Buffer }) => `media-${file.bytes.toString()}`);
  state.pins.mockResolvedValue(undefined);
  state.crop.mockResolvedValue("reference-action");
});

describe("prompts con energía (los movimientos eran lentos)", () => {
  it("cambia las palabras de movimiento lento por su versión rápida, sin tocar texturas ni el producto", () => {
    expect(withEnergy("The camera drifts slowly along the boxes. One slow, gentle push-in. Smooth pan to her. Slowly turning.")).toBe(
      "The camera sweeps quickly along the boxes. One slow, gentle push-in. Fast pan to her. Quickly turning.",
    );
    expect(withEnergy("She pedals smoothly; a steady handheld shot; calmly she smiles; slow-motion splash.")).toBe(
      "She pedals swiftly; a fast-moving handheld shot; energetically she smiles; real-time speed splash.",
    );
    // Lo que no es movimiento se queda: el pelo suave, la fórmula suave, la mano que sujeta firme.
    expect(withEnergy("Smooth fur, a gentle formula, she holds it steady.")).toBe("Smooth fur, a gentle formula, she holds it steady.");
  });
  it("suaviza los acercamientos sin alterar los que el dueño escribe literalmente", () => {
    for (const accion of ["fast zoom", "quick push-in", "snap dolly in", "rapid punch-in", "crash zoom"]) {
      expect(withEnergy(accion)).toBe("very slight, soft push-in");
    }
    expect(withEnergy("gentle zoom, slow push-in, soft zoom")).toBe("gentle zoom, slow push-in, soft zoom");
    expect(withEnergy("Extreme close-up until it fills the frame")).toBe("close-up");
    expect(withEnergy("Extreme close-up", "Quiero extreme close-up")).toBe("Extreme close-up");
  });
  it("respeta lo lento si lo pide la tarjeta, su corrección o la toma de la referencia", () => {
    expect(slowRequested("Toma en cámara lenta del producto")).toBe(true);
    expect(slowRequested(null, "plano lento", undefined)).toBe(true);
    expect(slowRequested("Ella abre el producto", null, "push-in rápido")).toBe(false);
  });
  it("el desglose pide la velocidad real y veta las palabras lentas", () => {
    const text = desdeCeroInstructions({ answers: null } as never, marketOf({ countries: ["DE"], language: "de" }));
    expect(text).toContain(ENERGY_RULE);
    expect(text).toContain("a la velocidad real de esa toma");
  });
  it.each([SEEDANCE, WAN_PRIME])("el clip de «Desde cero» va rápido y con la frase de ritmo (%s)", async (clipModel) => {
    state.jobs.push([{ jobId: "approved-scene" }]);
    const built = await buildDesdeCeroRequest(user, { ...video, clipModel }, "clip", {});
    expect(built.request.prompt).toContain(ENERGY_PACING);
    expect(built.request.prompt).toContain("The camera slowly pushes in while her hand briskly opens");
    expect(built.request.prompt).not.toMatch(/quickly pushes in|gently opens/);
  });
  it("con «cámara lenta» en la tarjeta no se toca", async () => {
    state.jobs.push([{ jobId: "approved-scene" }]);
    const built = await buildDesdeCeroRequest(user, { ...video, clipModel: SEEDANCE, adaptation: "Todo a cámara lenta" } as Video, "clip", {});
    expect(built.request.prompt).toContain("slowly pushes in");
    expect(built.request.prompt).not.toContain(ENERGY_PACING);
  });
});

describe("Wan recibe el vídeo de la acción en el gancho y en tomas cortas", () => {
  const withRef = { ...video, clipModel: WAN_PRIME, referenceStatus: "ready", referenceStorageKey: "ref/9.mp4", cutsMs: [2000, 3200] } as unknown as Video;
  it("una toma de menos de 2 s se alarga a 2 s centrada, dentro de la referencia, y dice qué segundos son la acción", () => {
    expect(wanActionRange({ startS: 2, endS: 3.2 }, [2000, 3200], 6000)).toEqual({ range: { startMs: 1600, endMs: 3600 }, action: { startS: 0.4, endS: 1.6 } });
    expect(wanActionRange({ startS: 0, endS: 0.6 }, [600], 6000)).toEqual({ range: { startMs: 0, endMs: 2000 }, action: { startS: 0, endS: 0.6 } });
    expect(wanActionRange({ startS: 5.5, endS: 6 }, [5500], 6000)).toEqual({ range: { startMs: 4000, endMs: 6000 }, action: { startS: 1.5, endS: 2 } });
    expect(wanActionRange({ startS: 2, endS: 4.5 }, [2000], 6000)).toEqual({ range: { startMs: 2000, endMs: 4500 }, action: null });
    expect(wanActionRange({ startS: 0, endS: 1 }, [], 1500)).toBeNull();
  });
  it("la toma corta con su gesto lleva el tramo alargado y el prompt le dice a Wan dónde está la acción", async () => {
    (state.result.places as ShotPlace[])[1].actionFromReference = true;
    state.jobs.push([{ jobId: "approved-scene" }]);
    const built = await buildDesdeCeroRequest(user, withRef, "clip:1", {});
    expect(state.crop).toHaveBeenCalledWith(withRef, {}, { range: { startMs: 1600, endMs: 3600 }, takes: undefined, silent: true });
    expect(built.request.medias.at(-1)).toEqual({ role: "video_references", value: "reference-action" });
    expect(built.request.prompt).toContain("In Video 1 this shot's action is only its 0.4–1.6 s part");
  });
  it("el desglose ya no excluye el gancho del vídeo de la acción", () => {
    expect(wanDesgloseRules(false)).toContain("también en el gancho y en las tomas cortas");
    expect(wanDesgloseRules(false)).not.toMatch(/false en el gancho/);
  });
});

describe("Wan en «Desde cero» recorta el prompt a su límite", () => {
  it("un prompt de más de 20 000 caracteres se ajusta antes de enviarse", async () => {
    const long = Array.from({ length: 400 }, (_, i) => `Line ${i}: the hand opens {ARTICLE} and shows it to the phone camera in the kitchen.`).join("\n");
    state.result = { places: normalizeScenes([shot(0, 2, 0, { videoPrompt: `{START} ${long}` }), shot(2, 6, 1)]) };
    state.jobs.push([{ jobId: "approved-scene" }]);
    const built = await buildDesdeCeroRequest(user, { ...video, clipModel: WAN_PRIME }, "clip", {});
    expect(built.request.prompt.length).toBeLessThanOrEqual(WAN_PROMPT_LIMIT);
  });
});

describe("bloqueos de Higgsfield en «Desde cero»: 10 maneras distintas, sin rehacer el desglose", () => {
  it("las diez maneras son distintas", () => {
    expect(BLOCKED_WAYS).toHaveLength(10);
    expect(new Set(BLOCKED_WAYS.map((_, i) => blockedWay(i + 1))).size).toBe(10);
  });
  it("el tercer bloqueo seguido pide el clip de la tercera manera", async () => {
    const blockedRow = { status: "failed", error: BLOCKED, reason: null, request: { model: SEEDANCE } };
    state.limits.push([blockedRow], [blockedRow, blockedRow, blockedRow, { status: "done", error: null, request: { model: SEEDANCE } }]);
    state.jobs.push([{ jobId: "approved-scene" }]);
    const built = await buildDesdeCeroRequest(user, { ...video, clipModel: SEEDANCE }, "clip", {});
    expect(built.request.prompt).toContain(blockedWay(3));
    expect(built.request.prompt).not.toContain(BLOCKED_WAYS[0]);
  });
  it("una imagen bloqueada también lleva su manera en el prompt (sin desglose nuevo)", async () => {
    const blockedRow = { status: "failed", error: BLOCKED, reason: null, request: { model: "nano_banana_pro" } };
    state.limits.push([blockedRow], [blockedRow, blockedRow]);
    const built = await buildDesdeCeroRequest(user, { ...video, clipModel: SEEDANCE }, "frame", {});
    expect(built.request.prompt).toContain(blockedWay(2));
  });
});

describe("referencias a fotos que no se adjuntan", () => {
  it("se quitan en código en vez de rehacer el desglose cada media hora (vídeos 226 y 237)", () => {
    expect(withoutMissingImages("Keep image 1 as the face. Use image 5 for the box. She smiles.", 3, false)).toBe("Keep image 1 as the face. She smiles.");
    expect(withoutMissingImages("@Image2 is the product. @Image6 is the box.", 4, true)).toBe("@Image2 is the product.");
    expect(withoutMissingImages("Nothing to drop.", 1, false)).toBe("Nothing to drop.");
  });
});
