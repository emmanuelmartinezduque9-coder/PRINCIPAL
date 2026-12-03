import { describe, expect, it } from "vitest";
import { sceneShowsPackaging } from "@/server/packaging";

describe("embalaje observado en el desglose", () => {
  it.each(["Dos cajas Curlier", "Opens the retail box", "Abre un envase", "Unboxing del artículo"])("requiere caja: %s", (seen) => {
    expect(sceneShowsPackaging({ shots: [{ seen }] })).toBe(true);
  });
  it("detecta embalaje en una toma generada posterior a la apertura", () => {
    expect(sceneShowsPackaging({ generatedBody: [{ packagingVisible: false }, { packagingVisible: true }] })).toBe(true);
  });
  it("no interpreta las instrucciones genéricas del prompt como una caja observada", () => {
    expect(sceneShowsPackaging({ shots: [{ seen: "Mujer con rizador" }], imagePrompt: "Use exact product packaging if visible" })).toBe(false);
  });
});
