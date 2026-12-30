import { describe, expect, it } from "vitest";
import type { ReferencePerson } from "@/lib/video-people";
import { assembleFramePrompt } from "@/server/videos/frame-manifest";
import { fitImageRefs, imageManifest, NANO_BANANA_MAX_REFS, type ManifestRefs } from "@/server/videos/manifest";
import { checkFramePrompt } from "@/server/videos/prompt-check";
import type { Video } from "@/server/videos/videos";

/** SchichtSeufzer, lote 216 (24/12/2026): 11 personas en la cola = 16 fotos y Nano Banana 3 admite 14. */
const video = { avatarMode: "automatico", avatarPhotoId: null, environmentPhotoId: null, frameUse: "contextual_reference", clipModel: "muse_video_2_0" } as unknown as Video;
const people = Array.from({ length: 11 }, (_, i) => ({ id: `p${i + 1}`, gender: "mujer", approxAge: 40, notes: `Persona ${i + 1} de la cola`, opening: true, appearances: [{ startS: 0, endS: 1, shot: 1 }] })) as unknown as ReferencePerson[];
const refs = (approvedMethod: boolean, count = 11): ManifestRefs => ({
  photos: [{ id: 420, role: "articulo" }, { id: 423, role: "funcionamiento" }, { id: 422, role: "embalaje" }] as ManifestRefs["photos"],
  variant: null, avatar: { kind: "pending" }, people: people.slice(0, count),
  autoAvatars: people.slice(0, count).map((p, i) => ({ personId: p.id, avatarId: i + 1 })) as ManifestRefs["autoAvatars"],
  pinterest: ["sitio"], manualEnvironmentRefs: [], approvedMethod,
});

describe("máximo de fotos de la imagen inicial", () => {
  for (const approved of [true, false]) {
    it(`cabe con una cola de 11 personas (método aprobado: ${approved})`, () => {
      const manifest = imageManifest(video, refs(approved));
      expect(manifest.length).toBeLessThan(NANO_BANANA_MAX_REFS);
      expect(manifest.map((m) => m.index)).toEqual(manifest.map((_, i) => i + 1));
      for (const role of ["composicion", "articulo", "funcionamiento", "embalaje", "pinterest"]) expect(manifest.some((m) => m.role === role)).toBe(true);
      expect(manifest.filter((m) => m.role === "avatar").map((m) => m.person!.id)).toEqual(people.slice(0, 8).map((p) => p.id));
      const prompt = assembleFramePrompt("Nurses wait in a queue holding boxes.", manifest, { approved, people });
      for (const p of people) expect(prompt).toContain(`${p.id}:`);
      expect(prompt).toContain("p11: no portrait attached");
      expect(prompt).not.toContain("image null");
      expect(checkFramePrompt(prompt, manifest).filter((i) => i.level === "error")).toEqual([]);
    });
  }
  it("no toca nada si ya cabe", () => {
    expect(imageManifest(video, refs(true, 3))).toHaveLength(8);
  });
  it("sigue fallando si falta un avatar sin estar llena", () => {
    const some = refs(true, 3);
    some.autoAvatars = some.autoAvatars!.slice(0, 2);
    expect(() => assembleFramePrompt("x", imageManifest(video, some), { approved: true, people: some.people })).toThrow(/Falta un avatar/);
  });
  it("quita antes la textura que las personas y nunca lo del dueño", () => {
    const items = [{ role: "composicion" as const }, { role: "pinterest" as const, ownerSelected: true }, { role: "pinterest" as const }, { role: "avatar" as const }, { role: "avatar" as const }];
    expect(fitImageRefs(items, 4)).toEqual([items[0], items[1], items[3], items[4]]);
  });
});
