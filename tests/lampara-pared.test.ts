import crypto from "node:crypto";
import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { validSwitchOn } from "@/server/videos/encendido";
import { compactLampPrompt, isWallLamp, LAMP_FINAL_CHECK, wallLampClip, wallLampImage, withoutSourceMentions } from "@/server/videos/lampara-pared";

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

  it("encendida se ven siempre la lámpara y su sombra, sin encogerla (lote 222)", () => {
    for (const text of [wallLampClip(["image [3]"]), wallLampImage(["image [3]"]), LAMP_FINAL_CHECK]) {
      expect(text).toContain("A shadow without the lamp in its centre is impossible");
      expect(text).toContain("Never shrink the shadow to make it fit");
    }
  });

  it("acorta el encargo sin perder lo pedido y acaba con la lámpara encendida (lote 222)", () => {
    const tail = " Use image [2] only as the identity of person fan_hands during 0.4s to 1.3s, shot 1.";
    const segment = (n: number, ask = "") => `Segment s${n}, ${n}–${n + 1}s: Toma ${n} de la referencia replicada.${ask} El aficionado repite la acción. Visible result: Misma acción. Audio: Ambience: interior. Music: None.`;
    const prompt = [
      "Shot 1, 0–1.3 s: top-down. Shot 6, 5.3–8.4 s: he hangs it. New design: off-white plaster wall, oak door frame at the left edge, red scarf on a hook.",
      `PLAN DE LA TARJETA\n2. Bolsa del Bayern.\n9. Muse Video 2.0. ${segment(1, " Requirements (literal): la bolsa del Bayern; todo ambientado en fútbol.")}`,
      segment(2), `${segment(3)}${tail}`,
      "From 5.3s to 8.4s the shot cuts to Interior hallway wall: keep wall screw.",
      LAMP_FINAL_CHECK,
      "Owner preferences learned from previous batches (apply unless the video or batch instructions say otherwise):\n- Genérica uno\n- Genérica dos",
    ].join("\n\n");
    const out = compactLampPrompt(prompt);
    expect(out).not.toMatch(/Segment s\d|Genérica|door frame at the left edge|the shot cuts to/);
    for (const kept of ["Shot 6, 5.3–8.4 s: he hangs it", "red scarf on a hook", "2. Bolsa del Bayern.", "9. Muse Video 2.0.", "la bolsa del Bayern; todo ambientado en fútbol", tail.trim()]) expect(out).toContain(kept);
    expect(out.endsWith(LAMP_FINAL_CHECK)).toBe(true);
    expect(out.split("FINAL CHECK FOR EVERY SHOT").length).toBe(2);
    // Sin tomas numeradas, los tramos son el único guion.
    expect(compactLampPrompt(segment(1))).toContain("Segment s1");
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

  it("la regla nueva llega a la aplicación: sin la huella de la anterior, se quedaba la vieja (02/01/2027)", () => {
    const entry = JSON.parse(fs.readFileSync("reglas/indice.json", "utf8")).find((item: { slug: string }) => item.slug === "lamparas-de-pared");
    expect(entry.replacesSha256).toContain("2f6b27344a9c91690a68ca7fa80cff3ce6823665a686f9f1e3052bbc2b816717");
    // Si cambias el texto: añade esta huella a `replacesSha256`, escribe otra `updateNote` y pon aquí la nueva.
    expect(crypto.createHash("sha256").update(fs.readFileSync("reglas/lamparas-de-pared.md")).digest("hex")).toBe("a95d2a573a18106fa1672e0d3cc9bbb3294fc809f40766d046ac586a897911fc");
  });
});
