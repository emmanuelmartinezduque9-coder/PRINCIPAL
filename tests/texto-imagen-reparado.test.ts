import { describe, expect, it } from "vitest";
import { withoutMissingImages } from "@/server/videos/frame";

// Vídeo 21 de ReifenGlanz (lote 41, 04/12/2026): «image 5 no existe: esta imagen lleva 3 referencias».
describe("texto de la imagen con fotos que no se adjuntan", () => {
  it("quita solo las frases que citan fotos que no existen y conserva los párrafos", () => {
    const text = "Use image 1 for the composition. The man is the man in image 3.\n\nImage 5 is its exact retail packaging. The room is the place in image 2.";
    expect(withoutMissingImages(text, 3)).toBe("Use image 1 for the composition. The man is the man in image 3.\n\nThe room is the place in image 2.");
  });
  it("no toca un texto correcto", () => {
    const text = "Use image 1 for the composition.\n\nThe room is image 2.";
    expect(withoutMissingImages(text, 3)).toBe(text);
  });
});
