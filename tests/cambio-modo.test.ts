import { describe, expect, it } from "vitest";
import { requestedModeChange, wholeVideoChange } from "@/server/videos/cambio-modo";

const V80 = "No me gustó el video mejor vuélvelo a generar en el modo replicar con WAN 3.0 prime";

describe("corrección que pide otro modo o modelo (Vídeo 80 de EisWerk, 08/12/2026)", () => {
  it("lee el modo y el modelo pedidos", () => {
    expect(requestedModeChange(V80)).toEqual({ kind: "replicar", clipModel: "wan3_0_prime" });
    expect(requestedModeChange("hazlo con la función replicar y One 3.0 Prime")).toEqual({ kind: "replicar", clipModel: "wan3_0_prime" });
    expect(requestedModeChange("cámbialo a tipo desde cero con seedance")).toEqual({ kind: "desde_cero", clipModel: "seedance_2_5" });
  });

  it("un «repliques este vídeo» suelto no es un cambio de modo", () => {
    expect(requestedModeChange("quiero que repliques este video tal cual, la chica más sonriente")).toBeNull();
  });

  it("desde cero → replicar con Wan cambia todo el vídeo", () => {
    expect(wholeVideoChange({ kind: "desde_cero", clipModel: "wan3_0_prime" }, requestedModeChange(V80), V80)).toEqual({ kind: "replicar", clipModel: "wan3_0_prime" });
  });

  it("otro modelo solo para el gancho sigue siendo una corrección por tomas (Vídeo 75)", () => {
    const text = "vuelve a generar el gancho pero usando gentjutsu motion transfer, el resto déjalo igual";
    expect(wholeVideoChange({ kind: "desde_cero", clipModel: "seedance_2_5" }, requestedModeChange(text), text)).toBeNull();
  });

  it("otro modelo para todo el vídeo sí lo cambia; el mismo que ya tiene, no", () => {
    const text = "rehazlo con seedance";
    expect(wholeVideoChange({ kind: "replicar", clipModel: "hf_mult_motion_control" }, requestedModeChange(text), text)).toEqual({ clipModel: "seedance_2_5" });
    expect(wholeVideoChange({ kind: "replicar", clipModel: "seedance_2_5" }, requestedModeChange(text), text)).toBeNull();
  });
});
