import { describe, expect, it } from "vitest";
import { memoryText, MAX_VIDEO_MEMORY } from "@/server/products";
import { joinProductNotes } from "@/server/videos/videos";

// Orden de Emmanuel (12/12/2026): la memoria del producto vale para todos sus vídeos, en todos los lotes.
describe("memoria del producto", () => {
  it("entra en las notas del producto aunque el lote no tenga indicaciones", () => {
    const notes = joinProductNotes("Que se vea el logo LV de la solapa negra.", null);
    expect(notes).toContain("Memoria del producto");
    expect(notes).toContain("logo LV de la solapa negra");
  });

  it("se junta con las indicaciones del lote sin perder ninguna", () => {
    const notes = joinProductNotes("Logo LV visible.", "Que sea en Lidl.")!;
    expect(notes).toContain("Logo LV visible.");
    expect(notes).toContain("Que sea en Lidl.");
  });

  it("sin memoria ni indicaciones no hay notas", () => {
    expect(joinProductNotes(null, null)).toBeNull();
    expect(joinProductNotes("  ", "")).toBeNull();
    expect(joinProductNotes(null, "Solo el lote")).toBe("Solo el lote");
  });

  it("se valida al guardar", () => {
    expect(memoryText("  hola  ")).toBe("hola");
    expect(memoryText("")).toBeNull();
    expect(memoryText(null)).toBeNull();
    expect(() => memoryText(3)).toThrow();
    expect(() => memoryText("x".repeat(MAX_VIDEO_MEMORY + 1))).toThrow();
  });
});
