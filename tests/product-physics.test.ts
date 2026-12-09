import { describe, expect, it } from "vitest";
import { checkProductPhysicsPrompt, physicalFactsFor, productPhysicsPrompt } from "@/server/videos/product-physics";

const facts = { lengthCm: 2.5, widthCm: 1.2, heightCm: 1.2, comparisonObject: "the size of a valve cap", mountingPoint: "the valve stem next to the rim", source: "documented product sheet" };
const installations = [{ startS: 3, endS: 5, referenceMountingPoint: "wheel hub" }];

describe("física del producto de destino", () => {
  it("rellena solo huecos con conocimiento funcional acreditado y conserva lo editado", () => {
    expect(physicalFactsFor({ physicalFacts: { ...facts, lengthCm: 3, widthCm: null } }, { productPhysicalFacts: facts })).toMatchObject({ lengthCm: 3, widthCm: 1.2 });
    expect(physicalFactsFor({}, { productPhysicalFacts: { ...facts, source: null } })).toBeNull();
    expect(productPhysicsPrompt(null, "image")).toContain("tamaño desconocido");
    expect(productPhysicsPrompt(null, "image")).not.toContain("2.5 cm");
  });

  it("no acepta copiar la fijación del original aunque haya una regla correcta al final", () => {
    const correct = productPhysicsPrompt(facts, "clip", installations);
    expect(checkProductPhysicsPrompt(correct, facts, installations)).toEqual([]);
    expect(checkProductPhysicsPrompt("Mount the product at the wheel hub, never enlarge it." + correct, facts, installations)).toHaveLength(1);
    expect(checkProductPhysicsPrompt("Never mount the product on the wheel hub." + correct, facts, installations)).toEqual([]);
    expect(checkProductPhysicsPrompt("Install it at the valve stem, not the wheel hub." + correct, facts, installations)).toEqual([]);
    expect(checkProductPhysicsPrompt("Mount the product at the wheel hub.", facts, installations)).toHaveLength(2);
    const explicitExclusion = { ...facts, mountingPoint: "the valve stem next to the rim, never wheel hub" };
    expect(checkProductPhysicsPrompt("Mount it on the wheel hub." + productPhysicsPrompt(explicitExclusion, "clip", installations), explicitExclusion, installations)).toHaveLength(1);
  });
});

describe("mismo sitio de montaje en otro idioma (BecherWacht, lote 69)", () => {
  it("el portavasos de la referencia en inglés es el mismo sitio que el del producto en español: no es error", async () => {
    const { checkProductPhysicsPrompt, sameMountingPlace } = await import("@/server/videos/product-physics");
    const target = "Se mete en el portavasos de la consola central del coche, entre los asientos delanteros. No se pega ni se atornilla al salpicadero.";
    const source = "centre-console cup holder between the front seats";
    expect(sameMountingPlace(source, target)).toBe(true);
    const facts = { lengthCm: null, widthCm: null, heightCm: null, comparisonObject: null, mountingPoint: target, source: null };
    const prompt = `She places the cup into the centre-console cup holder between the front seats. ${target}`;
    expect(checkProductPhysicsPrompt(prompt, facts, [{ startS: 5.017, endS: 5.967, referenceMountingPoint: source }])).toEqual([]);
  });
  it("un sitio distinto sigue siendo error (salpicadero frente a portavasos)", async () => {
    const { checkProductPhysicsPrompt, sameMountingPlace } = await import("@/server/videos/product-physics");
    const target = "Se mete en el portavasos de la consola central. No se pega al salpicadero.";
    expect(sameMountingPlace("dashboard", target)).toBe(false);
    const facts = { lengthCm: null, widthCm: null, heightCm: null, comparisonObject: null, mountingPoint: target, source: null };
    const issues = checkProductPhysicsPrompt(`He mounts it on the dashboard. ${target}`, facts, [{ startS: 1, endS: 2, referenceMountingPoint: "dashboard" }]);
    expect(issues.map((i) => i.message).join()).toMatch(/conserva el montaje de la referencia/);
  });
});
