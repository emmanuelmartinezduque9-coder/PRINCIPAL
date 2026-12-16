import { describe, expect, it } from "vitest";
import { withoutRepeatedCues } from "@/server/videos/cambio-montaje";

const limpiar = (cues: { texto: string; cta: boolean; desde_s: number }[]) => withoutRepeatedCues(cues, (c) => c.texto).map((c) => [c.texto, c.desde_s]);

describe("un rótulo guardado dos veces seguidas sale una sola vez (EisWerk vídeo 134)", () => {
  it("quita el repetido y conserva el primero con su segundo", () => {
    expect(limpiar([
      { texto: "Eis im Jahr 1996 🤮", cta: false, desde_s: 0 },
      { texto: "Vs...", cta: false, desde_s: 3.75 },
      { texto: "Vs…", cta: false, desde_s: 3.75 },
      { texto: "Eis im Jahr 2026 🤩", cta: false, desde_s: 10.96 },
    ])).toEqual([["Eis im Jahr 1996 🤮", 0], ["Vs...", 3.75], ["Eis im Jahr 2026 🤩", 10.96]]);
  });
  it("no toca textos distintos, repetidos con otro en medio ni el mismo texto como llamada a la acción", () => {
    const cues = [
      { texto: "a", cta: false, desde_s: 0 }, { texto: "b", cta: false, desde_s: 2 },
      { texto: "a", cta: false, desde_s: 4 }, { texto: "a", cta: true, desde_s: 6 },
    ];
    expect(limpiar(cues)).toHaveLength(4);
  });
});
