import { describe, expect, it } from "vitest";
import { conceptAdaptationText, normalizeReferenceUrls, selectTestConcepts } from "@/server/viral-concepts/pure";
import { MAX_ADAPTATION } from "@/server/videos/brief";

describe("conceptos virales", () => {
  it("conserva la mecánica aunque cambie el producto y añade las notas", () => {
    const text = conceptAdaptationText({ name: "Corriendo a la tienda", notes: "  Termina enseñando la caja.  " }, { name: "EisWerk" });
    expect(text).toContain("Concepto viral validado: «Corriendo a la tienda».");
    expect(text).toContain("MISMA mecánica, estructura, ritmo, tomas y duración");
    expect(text).toContain("no tenga nada que ver con EisWerk");
    expect(text).toContain("qué es y para qué sirve");
    expect(text).toContain("Mantén el gancho del concepto.");
    expect(text.endsWith("Termina enseñando la caja.")).toBe(true);
  });
  it("admite notas vacías y respeta el límite real de adaptación sin truncar", () => {
    const concept = { name: "Regalo", notes: null };
    const product = { name: "Producto" };
    const base = conceptAdaptationText(concept, product);
    expect(base.endsWith("concepto.")).toBe(true);
    const notes = "a".repeat(MAX_ADAPTATION - base.length - 1);
    expect(conceptAdaptationText({ ...concept, notes }, product)).toHaveLength(MAX_ADAPTATION);
    expect(() => conceptAdaptationText({ ...concept, notes: notes + "a" }, product)).toThrow("demasiado largas");
  });
  it("normaliza espacios, elimina vacíos y duplicados", () => {
    expect(normalizeReferenceUrls(["  https://www.instagram.com/reel/abc/  ", "", " \n", "https://www.instagram.com/reel/abc/", "https://www.tiktok.com/@demo/video/123"]))
      .toEqual(["https://www.instagram.com/reel/abc/", "https://www.tiktok.com/@demo/video/123"]);
  });
  it("rechaza listas vacías, tipos incorrectos, enlaces no admitidos y más de 10", () => {
    for (const value of [[], [" "], null, "https://www.instagram.com/reel/a/", [4], ["https://example.com/a"], ["javascript:alert(1)"]]) expect(() => normalizeReferenceUrls(value)).toThrow();
    expect(normalizeReferenceUrls(Array.from({ length: 10 }, (_, i) => `https://www.instagram.com/reel/${i}/`))).toHaveLength(10);
    expect(() => normalizeReferenceUrls(Array.from({ length: 11 }, (_, i) => `https://www.instagram.com/reel/${i}/`))).toThrow();
  });
  const concepts = [{ id: 3, active: true, position: 2 }, { id: 2, active: false, position: 0 }, { id: 1, active: true, position: 2 }];
  it("sin ids usa activos por posición e id", () => {
    expect(selectTestConcepts(concepts).map(c => c.id)).toEqual([1, 3]);
    expect(concepts[0].id).toBe(3);
  });
  it("con ids usa exactamente la selección propia, sin duplicados", () => {
    expect(selectTestConcepts(concepts, [3, 2, 3]).map(c => c.id)).toEqual([2, 3]);
    expect(() => selectTestConcepts(concepts, [99])).toThrow("Concepto no encontrado");
  });
  it("no interpreta selección vacía o inválida como todos", () => {
    expect(() => selectTestConcepts(concepts, [])).toThrow("Añade primero");
    expect(() => selectTestConcepts([], undefined)).toThrow("Añade primero");
    expect(() => selectTestConcepts(concepts, ["1"])).toThrow("no válida");
    expect(() => selectTestConcepts(concepts, null)).toThrow("no válida");
  });
});
