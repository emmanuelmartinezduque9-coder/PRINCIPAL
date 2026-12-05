import { describe, expect, it } from "vitest";
import { defaultVariant } from "@/server/videos/manifest";

// Orden de Emmanuel (05/12/2026): HaarZauber sin variante elegida sacaba el rizador blanco (primera variante)
// y tenía que salir el rosa, el de la foto principal del producto.
const photos = [
  { id: 57, role: "articulo" }, // rosa, sin variante
  { id: 58, role: "embalaje" },
  { id: 60, role: "articulo" }, // blanco
  { id: 61, role: "articulo" }, // negro
];
const variants = [
  { id: 1, name: "Mini rizador blanco", articlePhotoIds: [60], packagingPhotoId: 58 },
  { id: 2, name: "Mini rizador negro", articlePhotoIds: [61], packagingPhotoId: 58 },
];

describe("variante por defecto", () => {
  it("sin variante elegida usa la foto principal del producto, nunca la primera variante", () => {
    expect(defaultVariant(variants, photos, null)).toEqual({ id: 0, name: "principal", articlePhotoIds: [57], packagingPhotoId: 58 });
  });
  it("si la imagen aprobada llevó una variante, el clip conserva esa", () => {
    expect(defaultVariant(variants, photos, 2)?.id).toBe(2);
  });
  it("si todas las fotos de artículo son de variantes, la primera (vídeo 111 de EisWerk)", () => {
    expect(defaultVariant(variants, photos.filter((p) => p.id !== 57), null)?.id).toBe(1);
  });
  it("sin variantes no hay variante", () => {
    expect(defaultVariant([], photos, null)).toBeNull();
  });
});
