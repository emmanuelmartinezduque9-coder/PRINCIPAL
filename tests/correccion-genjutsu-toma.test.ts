import { describe, expect, it } from "vitest";
import { MOTION_TRANSFER, OBJECT_SWAP } from "@/lib/clip-models";
import { genjutsuShotPreamble, requestedShotModel } from "@/server/videos/desde-cero";

// Vídeo 75 de EisWerk (08/12/2026): «vuelve a generar el gancho usando gentjutsu motion transfer» salió con Wan.
describe("corrección de una toma de «desde cero» que pide Genjutsu", () => {
  it("reconoce Genjutsu como lo escribe el dueño", () => {
    const text = "https://www.instagram.com/reels/DgmBoEGqQno/\n\nquiero que vuelvas a generar el gancho pero usando gentjutsu motion transfer el restyo dejalo igual";
    expect(requestedShotModel(text)).toBe(MOTION_TRANSFER);
    expect(requestedShotModel("hazlo con Genjutsu")).toBe(MOTION_TRANSFER);
    expect(requestedShotModel("usa motion control")).toBe(MOTION_TRANSFER);
    expect(requestedShotModel("con object swap")).toBe(OBJECT_SWAP);
  });

  it("sin pedir otro modelo se queda el de la tarjeta", () => {
    expect(requestedShotModel("que ella sonría más y la caja se vea entera")).toBeNull();
    expect(requestedShotModel("hazlo con wan 3.0 prime")).toBeNull();
  });

  it("copia el movimiento de la referencia desde la imagen aprobada, nunca su sitio ni sus personas", () => {
    const text = genjutsuShotPreamble(2950);
    expect(text).toContain("2.95 s");
    expect(text).toContain("Image [1] is the approved first frame");
    expect(text).toContain("never the source's place, people or product");
  });
});
