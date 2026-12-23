import { describe, expect, it } from "vitest";
import { COUNTRY_LABELS, LANGUAGE_LABELS } from "@/components/products/labels";
import { COUNTRY_LANGUAGE } from "@/server/product-intake";
import { COUNTRIES, LANGUAGES } from "@/server/products";
import { REFERENCE_EDIT_INSTRUCTIONS, referenceEditInstructions, targetPlace } from "@/server/videos/edicion-referencia";
import { standardCta } from "@/server/videos/edits";

describe("Francia se puede elegir al crear un producto (Emmanuel, 23/12/2026)", () => {
  it("está en el formulario y en el servidor, y cada país elegible tiene su idioma", () => {
    expect(Object.keys(COUNTRY_LABELS).sort()).toEqual([...COUNTRIES].sort());
    expect(Object.keys(LANGUAGE_LABELS).sort()).toEqual([...LANGUAGES].sort());
    for (const country of COUNTRIES) expect(LANGUAGES).toContain(COUNTRY_LANGUAGE[country]);
    expect(COUNTRY_LANGUAGE.FR).toBe("fr");
  });
  it("los textos del montaje salen en francés y en Francia", () => {
    expect(standardCta("Boucle", "fr")).toBe("Commente « Boucle » si tu en veux un aussi ! 🤩");
    expect(targetPlace("", ["FR"], "fr")).toBe("Paris");
    expect(targetPlace("en las calles de Lyon", ["FR"], "fr")).toBe("Lyon");
    const text = referenceEditInstructions("fr");
    expect(text).toContain("francés natural de Francia");
    expect(text).not.toMatch(/alemán natural|para Alemania|comillas alemanas|🇩🇪/);
  });
  it("Alemania no cambia", () => {
    expect(referenceEditInstructions("de")).toBe(REFERENCE_EDIT_INSTRUCTIONS);
    expect(targetPlace("un bolso de París", ["DE"], "de")).toBe("Berlin");
  });
});
