import { describe, expect, it } from "vitest";
import { placeOnEdit } from "../src/server/videos/voz-sobre-cancion";

describe("canción elegida sincronizada", () => {
  it("recorta y coloca todas las frases por planos, incluida la velocidad y una réplica", () => {
    const result = placeOnEdit([
      { desde_s: 2, hasta_s: 5, texto: "primera" },
      { desde_s: 8, hasta_s: 9, texto: "segunda" },
      { desde_s: 20, hasta_s: 21, texto: "fuera del montaje" },
    ], { frames: 180, duration_s: 6, planos: [
      { role: "hook", in_frame: 60, out_frame: 120, speed: 2, start_s: 0, end_s: 1 },
      { role: "replica", in_frame: 120, out_frame: 180, speed: 1, start_s: 1, end_s: 3 },
      { role: "replica", in_frame: 240, out_frame: 330, speed: 1, start_s: 3, end_s: 6 },
    ] }, true);
    expect(result.tramos).toEqual([
      { desde: 2, hasta: 4, en: 0, speed: 2, texto: "primera" },
      { desde: 4, hasta: 5, en: 1, speed: 1, texto: "primera" },
      { desde: 8, hasta: 9, en: 3, speed: 1, texto: "segunda" },
    ]);
    expect(result.fuera).toEqual([]);
  });
  it("sin coincidencia conserva la colocación selectiva anterior", () => {
    expect(placeOnEdit([{ desde_s: 1, hasta_s: 2, texto: "hola" }], { planos: [] }).fuera).toHaveLength(1);
  });
});
