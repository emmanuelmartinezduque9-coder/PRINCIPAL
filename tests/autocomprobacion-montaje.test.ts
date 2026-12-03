import { describe, expect, it } from "vitest";
import { requireSuccessfulEditCheck } from "@/server/videos/edits";

describe("autocomprobación del montaje", () => {
  it("los avisos creativos del patrón se enseñan pero no invalidan el montaje", () => {
    expect(() => requireSuccessfulEditCheck({ ok: false, avisos: ["corte no previsto a 2.708 s dentro del plano 0 (posible salto o morph)"] })).not.toThrow();
    expect(() => requireSuccessfulEditCheck({ ok: false, avisos: ["plano 2 (cuerpo): dura 2.1 s"] })).not.toThrow();
    expect(() => requireSuccessfulEditCheck({ ok: true, avisos: [] })).not.toThrow();
  });
  it("sin informe, con informe negativo sin motivo o con un render que no cuadra, no se da por hecho", () => {
    expect(() => requireSuccessfulEditCheck(null)).toThrow();
    expect(() => requireSuccessfulEditCheck({ ok: false, avisos: [] })).toThrow();
    expect(() => requireSuccessfulEditCheck({ ok: false, avisos: ["El montador no hizo la autocomprobación"] })).toThrow();
    expect(() => requireSuccessfulEditCheck({ ok: false, avisos: ["Fotogramas: esperados 240, salida 200"] })).toThrow();
  });
});
