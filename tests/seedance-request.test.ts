import { expect, it, vi } from "vitest";
import type { Video } from "@/server/videos/videos";
import type { ManifestRefs } from "@/server/videos/manifest";
import type { AuthUser } from "@/server/auth";
import { SEEDANCE } from "@/lib/clip-models";
import { buildClipRequest, NO_SOURCE_TEXT } from "@/server/videos/clip";

const fixture = vi.hoisted(() => ({ refs: {} as ManifestRefs, upload: vi.fn(async (_user: unknown, file: { filename: string }) => file.filename) }));
vi.mock("@/db/client", async (original) => {
  const actual = await original<typeof import("@/db/client")>();
  return { ...actual, getDb: () => ({ select: () => {
    let table: unknown;
    const q = { from: (t: unknown) => { table = t; return q; }, innerJoin: () => q, where: () => q, orderBy: () => q, limit: () => q,
      then: (resolve: (value: unknown[]) => unknown) => resolve(table === actual.schema.generationResults ? [{ jobId: "approved-frame" }] : []) };
    return q;
  } }) };
});
vi.mock("@/server/videos/videos", async (original) => ({ ...await original<typeof import("@/server/videos/videos")>(), referenceOutdated: () => false, latestDoneAnalysis: async () => ({ staleReason: null, result: {} }), manifestRefsFor: async () => fixture.refs }));
vi.mock("@/server/videos/tramos", async (original) => ({ ...await original<typeof import("@/server/videos/tramos")>(), tramosOf: async () => null }));
vi.mock("@/server/videos/referencias", () => ({ listReferences: async () => [] }));
vi.mock("@/server/videos/pinterest", async (original) => ({ ...await original<typeof import("@/server/videos/pinterest")>(), ownerCorrections: async () => [], christmasTvSeen: async () => false }));
vi.mock("@/server/videos/tele-navidad", async (original) => ({ ...await original<typeof import("@/server/videos/tele-navidad")>(), lastWasBlocked: async () => false }));
vi.mock("@/server/videos/mejoras/corrections", () => ({ learnedSuffix: async () => "" }));
vi.mock("@/server/videos/aprendizaje/preferencias", () => ({ preferencesFor: async () => ({ text: "" }) }));
vi.mock("@/server/higgsfield", () => ({ ensureMedia: fixture.upload }));
vi.mock("@/server/avatars", () => ({ readAvatarImage: async () => ({ data: Buffer.from("fake"), mime: "image/jpeg" }) }));
// La petición consulta la ficha del destino para fijar su escala real.
vi.mock("@/server/products", () => ({ getProductFor: async () => ({ id: 1, kind: "fisico", physicalFacts: null }) }));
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
