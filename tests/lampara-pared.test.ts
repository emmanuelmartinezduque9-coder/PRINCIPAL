import { describe, expect, it } from "vitest";
import { isWallLamp, wallLampClip, withoutSourceMentions } from "@/server/videos/lampara-pared";

const facts = (mountingPoint: string) => ({ lengthCm: null, widthCm: null, heightCm: null, comparisonObject: null, source: null, mountingPoint });

describe("Lámparas de pared (Emmanuel, 30/12/2026)", () => {
  it("reconoce cualquier lámpara de pared por su ficha", () => {
    expect(isWallLamp({ name: "AdlerGlanz", summary: "Lámpara de pared con el contorno de Alemania que, al encenderse, proyecta la sombra de un águila gigante." })).toBe(true);
    expect(isWallLamp({ name: "WappenSchatten", summary: "Pinta en la pared la sombra gigante de tu escudo con una luz cálida." })).toBe(true);
    expect(isWallLamp({ name: "SegensSchein", summary: "Cuelga en la pared como cruz dorada de cristal y, al encenderla, dibuja en la pared una gran silueta." })).toBe(true);
    expect(isWallLamp({ name: "X", summary: "Proyecta la sombra de un ciervo al encenderse", physicalFacts: facts("Colgada en una pared lisa") })).toBe(true);
  });

  it("no toca otros productos", () => {
    for (const summary of [
      "Lámpara de mesa de resina con los colores de Alemania y base con luz LED cálida.",
      "Da a paredes y muebles un look de listones de madera, sin taladrar.",
      "Aprovecha el hueco muerto detrás del sofá como balda y como punto de carga para móvil y lámparas.",
      "Decoración navideña USB con luces y proyector en la punta del árbol",
    ]) expect(isWallLamp({ name: "Otro", summary })).toBe(false);
  });

  it("la sombra sale de las fotos del producto; con vídeo fuente, la suya se sustituye", () => {
    const text = wallLampClip(["image [3]", "image [4]"]);
    expect(text).toContain("image [3] and image [4] are photos of the only wall lamp");
    expect(text).toContain("copied from the product photo that shows the lamp switched on");
    expect(text).not.toContain("source video");
    expect(wallLampClip(["image [3]"], { sourceVideo: true })).toContain("belong to another product");
  });

  it("quita del guion lo que recuerda al original y conserva lo que se ve", () => {
    const out = withoutSourceMentions("The source video is the authority for camera. Keep that size against the hands, never the size of the source map lamp. Warm off-white plaster instead of a sage wall, a dark wood doorway.");
    expect(out).toBe("The shot plan is the authority for camera. Keep that size against the hands. Warm off-white plaster, a dark wood doorway.");
  });
});
