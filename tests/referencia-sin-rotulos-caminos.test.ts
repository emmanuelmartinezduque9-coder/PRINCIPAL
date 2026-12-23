import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import type { Video } from "@/server/videos/videos";
import type { ManifestRefs } from "@/server/videos/manifest";
import type { AuthUser } from "@/server/auth";
import { SEEDANCE } from "@/lib/clip-models";

/**
 * Todos los caminos que suben el vídeo de referencia a Higgsfield pasan por `referenceWithoutCaptions` (rótulos
 * tapados). Auditoría de textos, 08/12/2026: en 7 días ningún clip de «replicar» se mandó con los rótulos tapados.
 * Si un camino nuevo sube la referencia por su cuenta, estas pruebas fallan.
 */

const fixture = vi.hoisted(() => ({ result: {} as Record<string, unknown>, refs: { photos: [], variant: null, avatar: null } as unknown as ManifestRefs, clean: vi.fn(async (..._args: unknown[]) => "referencia-sin-rotulos") }));
vi.mock("@/server/videos/referencia-sin-rotulos", async (original) => ({ ...await original<typeof import("@/server/videos/referencia-sin-rotulos")>(), referenceWithoutCaptions: fixture.clean }));
vi.mock("@/server/videos/functional-dependency", () => ({ ensureVideoFunctionalKnowledge: async () => ({ ready: true, missing: [], revision: "fixture", knowledge: undefined }) }));
vi.mock("@/lib/object-store", () => ({ getObjectStore: () => null }));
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
vi.mock("@/server/videos/pinterest", async (original) => ({ ...await original<typeof import("@/server/videos/pinterest")>(), ownerCorrections: async () => [], christmasTvSeen: async () => false }));
vi.mock("@/server/videos/tele-navidad", async (original) => ({ ...await original<typeof import("@/server/videos/tele-navidad")>(), lastWasBlocked: async () => false }));
vi.mock("@/server/videos/mejoras/corrections", () => ({ learnedSuffix: async () => "" }));
vi.mock("@/server/videos/aprendizaje/preferencias", () => ({ preferencesFor: async () => ({ text: "" }) }));
vi.mock("@/server/higgsfield", () => ({ ensureMedia: async (_u: unknown, file: { filename: string }) => file.filename, accountChangedSince: async () => false }));
vi.mock("@/server/avatars", () => ({ readAvatarImage: async () => ({ data: Buffer.from("fake"), mime: "image/jpeg" }) }));
vi.mock("@/server/products", () => {
  const getProductFor = async () => ({ id: 1, kind: "fisico", physicalFacts: null });
  return { getProductFor, getVideoProduct: getProductFor };
});
vi.mock("@/server/photos", () => ({ readProductPhoto: async () => ({ data: Buffer.from("fake"), mime: "image/jpeg" }) }));

import { buildClipRequest } from "@/server/videos/clip";

const replica = (extra: Partial<Video> = {}) => ({ id: 300, createdBy: 1, productId: 1, kind: "replicar", referenceStatus: "ready", referenceMediaId: "subida-de-la-tarjeta", referenceStorageKey: "referencias/300/x.mp4", segmentDurationMs: 8000, clipModel: SEEDANCE, frameUse: "start_image", clipResolution: "480p", approvedFrameResultId: 123, avatarMode: "nadie", environmentPhotoId: null, variantId: null,
  videoPrompt: "@Video1 gives the camera movement and action. @Image1 is the approved opening.", ...extra }) as unknown as Video;

describe("réplica: la referencia que va al clip siempre sale sin rótulos", () => {
  it("referencia entera (Seedance; Genjutsu y Wan usan el mismo manifiesto): nunca la subida de la tarjeta tal cual", async () => {
    fixture.result = {};
    fixture.clean.mockClear();
    const built = await buildClipRequest({ id: 1 } as AuthUser, replica(), {});
    expect(fixture.clean).toHaveBeenCalledTimes(1);
    expect(fixture.clean.mock.calls[0][2]).toBeUndefined();
    expect(built.request.medias).toContainEqual({ role: "video_references", value: "referencia-sin-rotulos" });
    expect(built.request.medias.some((m) => m.value === "subida-de-la-tarjeta")).toBe(false);
  });

  it("«solo gancho» / réplica hasta un segundo: el principio recortado, también sin rótulos", async () => {
    fixture.result = { replicarHastaS: 3 };
    fixture.clean.mockClear();
    const built = await buildClipRequest({ id: 1 } as AuthUser, replica(), {});
    expect(fixture.clean).toHaveBeenCalledTimes(1);
    expect(fixture.clean.mock.calls[0][2]).toEqual({ prefix: true });
    expect((fixture.clean.mock.calls[0][0] as Video).segmentDurationMs).toBe(3000);
    expect(built.request.medias).toContainEqual({ role: "video_references", value: "referencia-sin-rotulos" });
  });
});

/** Todos los `.ts` de `src/`. */
function sources(dir = path.join(process.cwd(), "src")): Array<{ file: string; text: string }> {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return sources(full);
    return /\.tsx?$/.test(entry.name) ? [{ file: path.relative(process.cwd(), full), text: fs.readFileSync(full, "utf8") }] : [];
  });
}

describe("una sola puerta: ningún camino sube la referencia por su cuenta", () => {
  const files = sources();

  it("cada vídeo que se manda como `video_references` sale de `referenceWithoutCaptions` (o es un clip nuestro, para Topaz)", () => {
    const found: string[] = [];
    for (const { file, text } of files) {
      for (const match of text.matchAll(/role:\s*"video_references"\s*(?:as const\s*)?,\s*value:\s*([^}]+?)\s*\}/g)) found.push(`${file}: ${match[1]}`);
      // Cualquier otra forma de poner ese papel (sin `value:` detrás) obliga a mirar esta prueba.
      const roles = [...text.matchAll(/role:\s*"video_references"/g)].length;
      const withValue = [...text.matchAll(/role:\s*"video_references"\s*(?:as const\s*)?,\s*value:/g)].length;
      expect(withValue, `${file}: «role: "video_references"» sin su value al lado`).toBe(roles);
    }
    const allowed = [
      /^await referenceWithoutCaptions\(/,
      /^clip\.jobId$/, // Topaz sobre el clip que ya generamos (no es la referencia)
      /^actionVideo$/, // desde-cero: sale de `wanActionReference` (abajo)
      /^motion$/, // desde-cero: la corrección con Genjutsu (abajo)
      /^await recortar\(rango\)$/, // adaptar-control.ts: `referenciaGancho` recibe `referenceWithoutCaptions` (desde-cero.ts)
      /^mediaId$/, // referencia-limpia.ts: la propia limpieza con Seedance, la llama `referenceWithoutCaptions`
    ];
    const bad = found.filter((entry) => !allowed.some((re) => re.test(entry.slice(entry.indexOf(": ") + 2))));
    expect(bad).toEqual([]);
    // En clip.ts: la referencia entera y el tramo o el principio recortado.
    expect(found.filter((entry) => entry.includes("referenceWithoutCaptions")).map((entry) => entry.split(":")[0])).toEqual(["src/server/videos/clip.ts", "src/server/videos/clip.ts"]);
  });

  it("los vídeos de «desde cero» (tomas de Wan y corrección con Genjutsu) salen de la misma función", () => {
    const text = fs.readFileSync(path.join(process.cwd(), "src/server/videos/desde-cero.ts"), "utf8");
    expect(text).toMatch(/const actionVideo = (?:shot\.papel \? guia\?\.value : )?wan && model !== MUSE_VIDEO \? await wanActionReference\(/);
    expect(text).toMatch(/const guia = await referenciaGancho\(shot, async range => \{\s*const \{ referenceWithoutCaptions \}/);
    const body = text.slice(text.indexOf("async function wanActionReference("), text.indexOf("// ───", text.indexOf("async function wanActionReference(")));
    expect(body).toMatch(/return referenceWithoutCaptions\(video, deps, \{ range, takes, silent: true \}\);/);
    expect(text).toMatch(/const motion = await referenceWithoutCaptions\(video, deps, \{ range, padToMs: [^}]+silent: true, takes: /);
  });

  it("nadie usa la subida de la tarjeta (`referenceMediaId`) como vídeo del clip ni recorta la referencia aparte", () => {
    for (const { file, text } of files) {
      if (file.endsWith("referencia-sin-rotulos.ts")) continue;
      expect(text, file).not.toMatch(/value:\s*[^,}\n]*referenceMediaId/);
      expect(text, file).not.toContain("croppedReplicaMedia");
    }
  });

  it("la imagen inicial recibe el fotograma de la referencia ya sin rótulos", () => {
    const text = fs.readFileSync(path.join(process.cwd(), "src/server/videos/frame.ts"), "utf8");
    const reads = [...text.matchAll(/readVideoFrame\(user, video\.id, 0\)/g)].length;
    expect(reads).toBe(1);
    expect(text).toMatch(/referenceFrameWithoutCaptions\(video, await readVideoFrame\(user, video\.id, 0\)\)/);
  });
});

