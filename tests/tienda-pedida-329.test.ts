import { describe, expect, it } from "vitest";
import { applyStoreIdentity } from "@/server/videos/localization";

const identity = { namedPlace: "Lidl Deutschland", localization: [{ kind: "tienda" as const, original: "METRO", target: "Lidl" }] };

describe("vídeo 329: la tienda pedida gobierna imagen y clips", () => {
  it.each(["imagen inicial con Pinterest sin cartel", "Motion Transfer", "Seedance gancho", "Seedance cierre"])("%s conserva Lidl y prohíbe la cartelería fuente", () => {
    const prompt = applyStoreIdentity("The couple is in METRO. Use the genuine physical store signage exactly as in image 3.", identity);
    expect(prompt).toContain("The couple is in Lidl Deutschland");
    expect(prompt).not.toContain("signage exactly as in image 3");
    expect(prompt).toContain("Every visible physical store sign, label and shop logo must belong to Lidl");
    expect(prompt).toContain("blue square containing a yellow circle with a red ring and blue lettering");
    expect(prompt).toContain("Never show the source store signage (METRO)");
    expect(prompt).toContain("if its sign is absent");
    expect(prompt).toContain("keep other shot locations unchanged");
  });

  it("usa la localización del desglose aunque Pinterest no tenga namedPlace", () => {
    expect(applyStoreIdentity("METRO aisle", { localization: identity.localization })).toContain("Lidl aisle");
  });

  it("no cambia una escena sin tienda pedida ni localización de tienda", () => {
    expect(applyStoreIdentity("Kitchen", {})).toBe("Kitchen");
  });
});
