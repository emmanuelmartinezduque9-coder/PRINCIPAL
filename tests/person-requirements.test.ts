import { describe, expect, it, vi } from "vitest";
import { pickAvatar, requirementTag, type AvatarTarget, type ChoosableAvatar } from "@/lib/avatar-choice";
import { personRequirements } from "@/server/videos/person-requirements";
import type { LlmGateway } from "@/llm/gateway";
import type { ReferencePerson } from "@/lib/video-people";
const context = { analysisId: 12, videoId: 122, userId: 1, productId: 1, batchId: null };
const person = (id: string): ReferencePerson => ({ id, gender: "hombre", approxAge: 35, notes: id, opening: true, appearances: [{ startS: 0, endS: 4 }] });
const avatar = (id: number, requirements: string[]): ChoosableAvatar => ({ id, name: String(id), group: "mujer", ageYears: 30, number: id, tags: ["aleman", ...requirements.map((r) => requirementTag(r))] });
const target: AvatarTarget = { group: "mujer", age: 30, source: "indicaciones", label: null };
describe("requisitos duros de personas", () => {
  it.each(["piel oscura", "vestimenta musulmana visible"])("no elige sin evidencia positiva de %s, aunque el estilo y edad encajen", (requirement) => {
    expect(pickAvatar({ ...target, hardRequirements: [requirement] }, [avatar(21, [])], ["DE"])).toBeNull();
    expect(pickAvatar({ ...target, hardRequirements: [requirement] }, [avatar(21, []), avatar(32, [requirement])], ["DE"])?.id).toBe(32);
    expect(pickAvatar({ ...target, hardRequirements: [requirement] }, [{ ...avatar(21, []), tags: ["aleman", requirementTag(requirement, false)] }], ["DE"])).toBeNull();
  });
  it("negra: extrae requisito de la nota de HaarZauber, separado del estilo libre", async () => {
    const call = vi.fn().mockResolvedValue({ data: { complete: true, people: [{ personId: "mujer", requirements: ["piel oscura"] }] } });
    const result = await personRequirements([{ ...person("mujer"), gender: "mujer" }], ["tambien busca un avatar negra"], context, { call } as unknown as LlmGateway);
    expect(result[0].hardRequirements).toEqual(["piel oscura"]);
    expect(JSON.stringify(call.mock.calls[0][0].content)).toContain("tambien busca un avatar negra");
  });
  it("musulmanes: el requisito afecta a tres hombres y nunca al padre", async () => {
    const people = [person("padre"), person("molesta1"), person("molesta2"), person("molesta3")];
    const call = vi.fn().mockResolvedValue({ data: { complete: true, people: people.map((p) => ({ personId: p.id, requirements: p.id === "padre" ? [] : ["vestimenta musulmana visible"] })) } });
    const result = await personRequirements(people, ["quiero que los 3 hombres que molestan al padre en la primera toma sean musulmanes"], context, { call } as unknown as LlmGateway);
    expect(result[0].hardRequirements).toEqual([]);
    expect(result.slice(1).every((p) => p.hardRequirements?.includes("vestimenta musulmana visible"))).toBe(true);
    expect(call.mock.calls[0][0].instructions).toContain("no al padre");
  });
  it("un reparto que no cubre el número o los destinatarios nunca se acepta", async () => {
    const call = vi.fn().mockResolvedValue({ data: { complete: false, people: [] } });
    await expect(personRequirements([person("padre")], ["3 hombres musulmanes"], context, { call } as unknown as LlmGateway)).rejects.toThrow("reparto completo");
  });
});
