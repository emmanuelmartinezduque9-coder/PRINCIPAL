import { expect, it, vi } from "vitest";
import type { Video } from "@/server/videos/videos";
import type { ManifestRefs } from "@/server/videos/manifest";
import type { AuthUser } from "@/server/auth";
import { SEEDANCE } from "@/lib/clip-models";
import { buildClipRequest, NO_SOURCE_TEXT } from "@/server/videos/clip";

const fixture = vi.hoisted(() => ({ knowledge: undefined as unknown, result: {} as Record<string, unknown>, refs: {} as ManifestRefs, upload: vi.fn(async (_user: unknown, file: { filename: string }) => file.filename) }));
vi.mock("@/server/videos/functional-dependency", () => ({ ensureVideoFunctionalKnowledge: async () => ({ ready: true, missing: [], revision: "fixture", knowledge: fixture.knowledge }) }));
vi.mock("@/lib/object-store", () => ({ getObjectStore: () => ({ download: async (_key: string, target: string) => { await (await import("node:fs/promises")).writeFile(target, Buffer.from("verified-frame")); } }) }));
vi.mock("@/db/client", async (original) => {
  const actual = await original<typeof import("@/db/client")>();
  return { ...actual, getDb: () => ({ select: () => {
    let table: unknown;
    const q = { from: (t: unknown) => { table = t; return q; }, innerJoin: () => q, where: () => q, orderBy: () => q, limit: () => q,
      then: (resolve: (value: unknown[]) => unknown) => resolve(table === actual.schema.generationResults ? [{ jobId: "approved-frame" }] : []) };
    return q;
  } }) };
});
vi.mock("@/server/videos/videos", async (original) => ({ ...await original<typeof import("@/server/videos/videos")>(), referenceOutdated: () => false, latestDoneAnalysis: async () => ({ staleReason: null, result: fixture.result }), manifestRefsFor: async () => fixture.refs }));
vi.mock("@/server/videos/tramos", async (original) => ({ ...await original<typeof import("@/server/videos/tramos")>(), tramosOf: async () => null }));
vi.mock("@/server/videos/referencias", () => ({ listReferences: async () => [] }));
vi.mock("@/server/videos/pinterest", async (original) => ({ ...await original<typeof import("@/server/videos/pinterest")>(), storeIdentityForVideo: async () => ({}), ownerCorrections: async () => [], christmasTvSeen: async () => false }));
vi.mock("@/server/videos/tele-navidad", async (original) => ({ ...await original<typeof import("@/server/videos/tele-navidad")>(), lastWasBlocked: async () => false }));
vi.mock("@/server/videos/mejoras/corrections", () => ({ learnedSuffix: async () => "" }));
vi.mock("@/server/videos/aprendizaje/preferencias", () => ({ preferencesFor: async () => ({ text: "" }) }));
vi.mock("@/server/higgsfield", () => ({ ensureMedia: fixture.upload }));
vi.mock("@/server/avatars", () => ({ readAvatarImage: async () => ({ data: Buffer.from("fake"), mime: "image/jpeg" }) }));
// La petición consulta la ficha del destino para fijar su escala real.
vi.mock("@/server/products", () => {
  const getProductFor = async () => ({ id: 1, kind: "fisico", physicalFacts: null });
  return { getProductFor, getVideoProduct: getProductFor };
});
vi.mock("@/server/photos", () => ({ readProductPhoto: async () => ({ data: Buffer.from("fake"), mime: "image/jpeg" }) }));

it("construye la petición Seedance del 171 sin PROMPT_ERROR, con los adjuntos y papeles correctos", async () => {
  fixture.refs = { photos: [{ id: 50, role: "articulo", mime: "image/jpeg", size: 1 }], variant: null, avatar: { kind: "library", avatarId: 55 },
    people: [
      { id: "hombre1", gender: "hombre", approxAge: 35, notes: "man in the opening", opening: true, appearances: [{ startS: 0, endS: 3.2, shot: 1 }] },
      { id: "mujer1", gender: "mujer", approxAge: 30, notes: "woman entering after the opening", opening: false, appearances: [{ startS: 0.5, endS: 3.792, shot: 2 }, { startS: 3.792, endS: 7.792, shot: 3 }, { startS: 7.792, endS: 12.1, shot: 4 }, { startS: 12.1, endS: 12.75, shot: 5 }] },
    ], autoAvatars: [{ avatarId: 55, personId: "mujer1" }, { avatarId: 58, personId: "hombre1" }] };
  const video = { id: 171, createdBy: 1, productId: 1, kind: "replicar", referenceStatus: "ready", referenceMediaId: "reference-video", segmentDurationMs: 12750,
    clipModel: SEEDANCE, frameUse: "start_image", clipResolution: "720p", approvedFrameResultId: 123, avatarMode: "automatico", avatarPhotoId: null, environmentPhotoId: null, variantId: null,
    videoPrompt: "@Video1 gives the camera movement and action. @Image1 is the approved opening. The man of @Image2 opens the scene. @Image2 is the identity of that man. @Image3 is the exact product." } as unknown as Video;
  const result = await buildClipRequest({ id: 1 } as AuthUser, video, {});
  const next = await buildClipRequest({ id: 1 } as AuthUser, { ...video, clipModel: "seedance_2_6", clipResolution: "480p" }, {});
  expect(next.request).toEqual({ ...result.request, model: "seedance_2_6" });
  expect(result.request.prompt).toContain("The man of @Image3");
  expect(result.request.prompt).toContain("@Image3 is the identity of that man");
  expect(result.request.prompt).toContain("@Image2 is the identity of mujer1");
  expect(result.request.prompt).toContain("0.5s to 3.792s, 3.792s to 7.792s, 7.792s to 12.1s, 12.1s to 12.75s");
  expect(result.request.prompt).toContain("@Image4 is the exact product");
  // También en Seedance: nunca los textos quemados de la referencia (orden de Emmanuel, 30/11/2026).
  expect(result.request.prompt).toContain(NO_SOURCE_TEXT);
  expect(result.request.medias).toEqual([
    { role: "video_references", value: "reference-video" }, { role: "start_image", value: "approved-frame" },
    { role: "image_references", value: "avatar-55.jpg" }, { role: "image_references", value: "avatar-58.jpg" }, { role: "image_references", value: "foto-50.jpg" },
  ]);
});


it("7–8: el diálogo alemán llega al payload Seedance y se bloquea Motion Transfer antes de subir medios", async () => {
  fixture.refs = { photos: [], variant: null, avatar: null };
  fixture.result = { cardPlan: { version: 1, bodySource: "reference", orders: [], segments: [{ id: "talk", function: "encuentro", startS: 0, endS: 5, part: "whole", requirementIds: [], requirements: [], references: [], evidence: [], dependencies: [], visibleResult: "policías preguntan", verification: "voz alemana", prompt: "Police ask a cyclist", effectiveModel: SEEDANCE, audio: { dialogue: [{speaker:"policías",silent:false,language:"de",text:"Was haben Sie an Ihrem Fahrrad?"}], ambience:"street", music:"edit" } }] } };
  const video = { id: 200, createdBy: 1, productId: 1, kind: "replicar", referenceStatus: "ready", referenceMediaId: "reference-video", segmentDurationMs: 5000, clipModel: SEEDANCE, frameUse: "start_image", clipResolution: "480p", approvedFrameResultId: 123, avatarMode: "nadie", environmentPhotoId: null, variantId: null, videoPrompt: "@Video1 gives the camera movement and action. @Image1 is the approved opening." } as unknown as Video;
  const payload = await buildClipRequest({ id: 1 } as AuthUser, video, {});
  expect("generateAudio" in payload.request && payload.request.generateAudio).toBe(true);
  expect(payload.request.prompt).toContain("Was haben Sie an Ihrem Fahrrad?");
  const plan = fixture.result.cardPlan as {segments: Array<{effectiveModel:string}>};
  plan.segments[0].effectiveModel = "hf_mult_motion_control";
  fixture.upload.mockClear();
  await expect(buildClipRequest({ id: 1 } as AuthUser, {...video,clipModel:"hf_mult_motion_control"}, {})).rejects.toThrow("no genera voz");
  expect(fixture.upload).not.toHaveBeenCalled();
});


it("14,19: la evidencia funcional llega al proveedor y sus índices siguen el manifiesto final al añadir fotos", async () => {
  const shot = {source:"https://example.com/installation",sourceHash:"a".repeat(64),start:0,end:2,variant:null,components:["pieza"],installationPoint:"válvula",orientation:"hacia la válvula",hands:"enrosca",initialState:"separada",finalState:"instalada",control:"mando",result:"instalada",uncertainties:[],claims:[{affirmation:"instala",capability:"installation",source:"https://example.com/installation",status:"observada"}]};
  fixture.knowledge = {version:2,userId:1,productId:1,variantId:null,functional:[shot],videos:[{url:shot.source,analysis:{functionalShots:[shot]},frames:[["competencia/owner-1/1/source/frame.jpg"]]}]};
  fixture.result = {};
  fixture.refs = {photos:[],variant:null,avatar:null};
  const video = { id: 201, createdBy: 1, productId: 1, kind: "replicar", referenceStatus: "ready", referenceMediaId: "reference-video", segmentDurationMs: 5000, clipModel: SEEDANCE, frameUse: "start_image", clipResolution: "480p", approvedFrameResultId: 123, avatarMode: "nadie", environmentPhotoId: null, variantId: null, videoPrompt: "@Video1 gives the camera movement and action. @Image1 is the approved opening." } as unknown as Video;
  const first = await buildClipRequest({id:1} as AuthUser,video,{});
  expect(first.request.prompt).toContain("@Image2: verified physical evidence");
  expect(first.request.medias.at(-1)).toEqual({role:"image_references",value:`functional-${shot.sourceHash}.jpg`});
  fixture.refs.photos = [{id:57,role:"articulo",mime:"image/jpeg",size:1}];
  video.videoPrompt += " @Image2 is the exact product.";
  const changed = await buildClipRequest({id:1} as AuthUser,video,{});
  expect(changed.request.prompt).toContain("@Image3: verified physical evidence");
  expect(changed.request.medias.slice(-2)).toEqual([{role:"image_references",value:"foto-57.jpg"},{role:"image_references",value:`functional-${shot.sourceHash}.jpg`}]);
  fixture.knowledge = undefined;
});
