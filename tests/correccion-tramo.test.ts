import { describe, expect, it } from "vitest";
import { changesAppearance, correctionRange, correctionSplicePlan, needsOpeningCorrection, prioritizeCorrection, sameCorrectionOpening } from "@/server/videos/correccion-tramo";

const cuts = [6042, 6583, 7125, 8625, 12583];
const duration = 15750;
const range = (text: string) => correctionRange(text, cuts, duration);

describe("corregir solo la toma pedida, vídeo 271", () => {
  it.each(["gancho", "hook", "primer clip", "primer plano", "primera toma"])("%s es 0–6042 ms", text => {
    expect(range(`Vuelve a generar el ${text}`)).toEqual({ startMs: 0, endMs: 6042 });
  });
  it.each(["clip 3", "toma 3", "plano 3"])("%s conserva sus cortes exactos", text => {
    expect(range(`Corrige ${text}`)).toEqual({ startMs: 6583, endMs: 7125 });
  });
  it("ajusta segundos a las tomas que contienen el rango", () => {
    expect(range("del 3 al 5")).toEqual({ startMs: 0, endMs: 6042 });
    expect(range("del segundo 6,2 al 7,125")).toEqual({ startMs: 6042, endMs: 7125 });
    expect(range("a partir del segundo 8")).toEqual({ startMs: 7125, endMs: duration });
    expect(range("revisor: error en el segundo 8")).toEqual({ startMs: 7125, endMs: 8625 });
    expect(range("en el segundo 6,042")).toEqual({ startMs: 6042, endMs: 6583 });
  });
  it.each(["el final", "el último", "la última toma"])("%s es la última toma", text => {
    expect(range(text)).toEqual({ startMs: 12583, endMs: duration });
  });
  it.each(["que se vea mejor", "rehaz todo el vídeo, incluido el gancho", "todas las tomas incluido el gancho", "clip 90", "clip 2 y clip 3", "el gancho y el clip 3", "del 8 al 3", "en el segundo 40"])("%s mantiene entero por falta de un tramo válido", text => {
    expect(range(text)).toBeNull();
  });
  it("abarca las tomas con segundos que identifica el revisor", () => {
    expect(range("En el segundo 6,2: falla. En el segundo 8: falla también.")).toEqual({ startMs: 6042, endMs: 8625 });
  });
  it("no modifica el resto y conserva exactamente 15750 ms", () => {
    const plan = correctionSplicePlan(range("gancho")!, duration);
    expect(plan).toEqual([
      { source: "replacement", startMs: 0, durationMs: 6042 },
      { source: "previous", startMs: 6042, durationMs: 9708 },
    ]);
    expect(plan.reduce((sum, part) => sum + part.durationMs, 0)).toBe(duration);
    expect(correctionSplicePlan(range("clip 3")!, duration)).toEqual([
      { source: "previous", startMs: 0, durationMs: 6583 },
      { source: "replacement", startMs: 0, durationMs: 542 },
      { source: "previous", startMs: 7125, durationMs: 8625 },
    ]);
  });
  it("pone la corrección antes de la apertura y exceptúa su ropa", () => {
    const correction = "Quítale el casco y cámbiale la ropa";
    const prompt = prioritizeCorrection("Image [1]: keep their clothing unchanged after every cut.", correction);
    expect(prompt.indexOf(correction)).toBeLessThan(prompt.indexOf("Image [1]"));
    expect(prompt).toContain("keep their clothing, except what the owner's correction changes");
    expect(prompt).not.toMatch(/keep their clothing(?!, except)/i);
  });
  it("rehace una apertura de aspecto y usa el inicio posterior para otras tomas", () => {
    const correction = "vuelve a generar el gancho y quítale el casco a la mujer y cámbiale la ropa que se vea su panzita";
    expect(changesAppearance(correction)).toBe(true);
    expect(needsOpeningCorrection(correction, range(correction))).toBe(true);
    expect(needsOpeningCorrection(correction, range("clip 3"))).toBe(false);
    expect(needsOpeningCorrection("Que camine más despacio", range("gancho"))).toBe(false);
  });
});

it("reutiliza la imagen corregida aunque jsonb reordene sus claves", () => {
  const marker = { startMs: 0, endMs: 6042, sourceGenerationId: 1694, reason: "quita el casco", requestAfterId: undefined };
  const stored = { reason: "quita el casco", sourceGenerationId: 1694, endMs: 6042, startMs: 0, requestAfterId: null };
  expect(sameCorrectionOpening(stored, marker)).toBe(true);
  expect(sameCorrectionOpening({ ...stored, requestAfterId: 1754 }, marker)).toBe(false);
  expect(sameCorrectionOpening({ ...stored, sourceGenerationId: 1700 }, marker)).toBe(false);
  expect(sameCorrectionOpening({ ...stored, reason: "cambia la ropa" }, marker)).toBe(false);
});
