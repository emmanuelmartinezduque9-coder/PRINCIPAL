import { describe, expect, it } from "vitest";
import { openingCastTag, type ManifestItem } from "@/server/videos/manifest";

const person = { id: "p1", notes: "mujer rubia", gender: "mujer", opening: true, approxAge: 50, appearances: [], hardRequirements: [], wardrobe: [] } as never;

describe("reparto de la apertura con el avatar elegido en la tarjeta", () => {
  it("vale un avatar de la biblioteca (vídeo 173, lote 23)", () => {
    const manifest = [
      { index: 1, tag: "image 1", source: { kind: "reference_frame" }, role: "composicion" },
      { index: 2, tag: "image 2", source: { kind: "avatar", avatarId: 49 }, role: "avatar" },
    ] as unknown as ManifestItem[];
    expect(openingCastTag(manifest, person)).toBe("image 2");
  });
  it("vale una foto subida", () => {
    const manifest = [{ index: 2, tag: "image 2", source: { kind: "photo", photoId: 3 }, role: "avatar" }] as unknown as ManifestItem[];
    expect(openingCastTag(manifest, person)).toBe("image 2");
  });
  it("sin avatar sigue sin copiar la cara de la referencia", () => {
    const manifest = [{ index: 1, tag: "image 1", source: { kind: "reference_frame" }, role: "composicion" }] as unknown as ManifestItem[];
    expect(() => openingCastTag(manifest, person)).toThrow(/Falta un avatar real/);
  });
});
