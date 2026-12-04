import { beforeEach, expect, it, vi } from "vitest";
import type { LlmGateway } from "@/llm/gateway";
import { requirementTag } from "@/lib/avatar-choice";
const mock = vi.hoisted(() => ({ select: vi.fn(), set: vi.fn(), where: vi.fn() }));
vi.mock("@/db/client", async () => ({ schema: await import("@/db/schema"), getDb: () => ({ select: mock.select, update: () => ({ set: mock.set }) }) }));
import { classifyAvatarRequirements } from "@/server/avatars";
const avatar = { id: 21, name: "Mujer", group: "mujer" as const, ageYears: 30, number: 21, tags: [], description: null, retired: false };
beforeEach(() => {
  vi.resetAllMocks();
  mock.select.mockReturnValue({ from: () => ({ where: async () => [{ mime: "image/jpeg", data: Buffer.from("real face"), sha256: "sha21" }] }) });
  mock.set.mockReturnValue({ where: mock.where }); mock.where.mockResolvedValue(undefined);
});
it("clasifica la foto sin dato y persiste evidencia positiva y negativa", async () => {
  const call = vi.fn().mockResolvedValue({ data: { avatars: [{ avatarId: 21, evidence: [{ requirement: "piel oscura", matches: true }, { requirement: "vestimenta musulmana visible", matches: false }] }] } });
  const [result] = await classifyAvatarRequirements([avatar], ["piel oscura", "vestimenta musulmana visible"], { userId: 1, productId: 2 }, { call } as unknown as LlmGateway);
  expect(result.tags).toContain(requirementTag("piel oscura"));
  expect(result.tags).toContain(requirementTag("vestimenta musulmana visible", false));
  expect(mock.set).toHaveBeenCalledOnce();
  call.mockClear();
  await classifyAvatarRequirements([result], ["piel oscura", "vestimenta musulmana visible"], { userId: 1, productId: 2 }, { call } as unknown as LlmGateway);
  expect(call).not.toHaveBeenCalled();
});
it("una respuesta incompleta no guarda evidencia ni da por cumplido el requisito", async () => {
  const call = vi.fn().mockResolvedValue({ data: { avatars: [] } });
  await expect(classifyAvatarRequirements([avatar], ["piel oscura"], { userId: 1, productId: 2 }, { call } as unknown as LlmGateway)).rejects.toThrow("Clasificación visual incompleta");
  expect(mock.set).not.toHaveBeenCalled();
});
it("envía ocho retratos en una sola llamada y omite cada par ya etiquetado", async () => {
  const library = Array.from({ length: 8 }, (_, i) => ({ ...avatar, id: i + 1, tags: i === 0 ? [requirementTag("pelo rubio")] : [] }));
  const call = vi.fn().mockResolvedValue({ data: { avatars: library.map((a) => ({ avatarId: a.id, evidence: [
    { requirement: "piel oscura", matches: false }, ...(a.id === 1 ? [] : [{ requirement: "pelo rubio", matches: true }]),
  ] })) } });
  await classifyAvatarRequirements(library, ["piel oscura", "pelo rubio"], { userId: 1, productId: 2 }, { call } as unknown as LlmGateway);
  expect(call).toHaveBeenCalledOnce();
  const content = call.mock.calls[0][0].content;
  expect(content.filter((p: { type: string }) => p.type === "image")).toHaveLength(8);
  expect(JSON.parse(content[0].text).requirements).toEqual(["piel oscura"]);
  expect(mock.set).toHaveBeenCalledTimes(8);
});
