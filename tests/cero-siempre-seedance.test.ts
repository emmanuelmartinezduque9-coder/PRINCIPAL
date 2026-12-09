import { describe, expect, it } from "vitest";
import { segmentModel } from "@/server/videos/segment-plan";

// Emmanuel, 05/12/2026 (lotes 45 y 47): «Cero» con Seedance salía con Genjutsu en la tarjeta, chocaba con sus
// indicaciones y los vídeos se paraban o quedaban fuera del lote.
describe("«desde cero» va siempre con Seedance", () => {
  it("aunque el selector diga Genjutsu", () => {
    expect(segmentModel({ kind: "desde_cero", choice: "hf_mult_motion_control", requestedModel: "seedance_2_5", part: "whole", bodySource: "generated" }).model).toBe("seedance_2_5");
  });
  it("nunca pregunta por la contradicción; Genjutsu pedido en la tarjeta para un tramo se respeta (vídeos 286 y 287)", () => {
    expect(() => segmentModel({ kind: "desde_cero", choice: "seedance_2_5", requestedModel: "hf_mult_motion_control", part: "whole", bodySource: "generated" })).not.toThrow();
    expect(segmentModel({ kind: "desde_cero", choice: "seedance_2_5", requestedModel: "hf_mult_motion_control", part: "body", bodySource: "generated" }).model).toBe("hf_mult_motion_control");
    expect(segmentModel({ kind: "desde_cero", choice: "seedance_2_5", requestedModel: "wan3_0_prime", part: "whole", bodySource: "generated" }).model).toBe("seedance_2_5");
  });
  it("en replicar la contradicción sigue preguntándose", () => {
    expect(() => segmentModel({ kind: "replicar", choice: "hf_mult_motion_control", requestedModel: "seedance_2_5", part: "whole", bodySource: "reference" })).toThrow();
  });
});
