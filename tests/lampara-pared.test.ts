import { describe, expect, it } from "vitest";
import { validSwitchOn } from "@/server/videos/encendido";
import { isWallLamp, LAMP_FINAL_CHECK, wallLampClip, wallLampImage, withoutSourceMentions } from "@/server/videos/lampara-pared";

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

  it("la sombra va fuerte y la pared entera, también al final del clip (Emmanuel, 02/01/2027)", () => {
    for (const text of [wallLampClip(["image [3]"]), wallLampImage(["image [3]"]), LAMP_FINAL_CHECK]) {
      expect(text).toContain("almost black-brown");
      expect(text).toContain("never pale, grey, washed out");
      expect(text).toContain("one wide, flat, uninterrupted LIGHT wall");
      expect(text).toContain("door frame");
    }
    expect(LAMP_FINAL_CHECK).toContain("middle of its widest free wall");
  });

  it("quita del guion lo que recuerda al original y conserva lo que se ve", () => {
    const out = withoutSourceMentions("The source video is the authority for camera. Keep that size against the hands, never the size of the source map lamp. Warm off-white plaster instead of a sage wall, a dark wood doorway.");
    expect(out).toBe("The shot plan is the authority for camera. Keep that size against the hands. Warm off-white plaster, a dark wood doorway.");
  });

  it("con solo la foto encendida, la lámpara apagada es la misma sin luz ni sombra", () => {
    expect(wallLampClip(["image [3]"], { on: ["image [3]"] })).toContain("leave out the light and the shadow until the moment it is switched on");
  });

  it("el encendido solo vale con dos fotogramas seguidos y en orden", () => {
    expect(validSwitchOn({ apagadoMs: 6000, encendidoMs: 6250 }, 12000)).toEqual({ apagadoMs: 6000, encendidoMs: 6250 });
    expect(validSwitchOn({ apagadoMs: 1000, encendidoMs: 6250 }, 12000)).toEqual({ apagadoMs: 6000, encendidoMs: 6250 });
    expect(validSwitchOn({ apagadoMs: null, encendidoMs: null }, 12000)).toBeNull();
  });
});
