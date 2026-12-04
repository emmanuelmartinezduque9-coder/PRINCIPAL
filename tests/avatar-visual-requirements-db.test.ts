import { beforeEach, expect, it, vi } from "vitest";
import { getDb, schema } from "@/db/client";
import { activeAvatarSummaries, classifyAvatarRequirements } from "@/server/avatars";
import { requirementTag } from "@/lib/avatar-choice";
import type { LlmGateway } from "@/llm/gateway";
import { truncateAll } from "./helpers/global-setup";

beforeEach(truncateAll);
it("PostgreSQL: ocho retratos comparten llamada y al recargar reutilizan cada par ya etiquetado", async () => {
  await getDb().insert(schema.avatars).values(Array.from({ length: 8 }, (_, i) => ({
    name: `mujer ${i + 1}`, group: "mujer", ageYears: 30, tags: ["aleman"], mime: "image/jpeg", size: 4, sha256: `test-${i}`, data: Buffer.from("face"), createdBy: 0,
  })));
  const library = await activeAvatarSummaries();
  const call = vi.fn().mockResolvedValue({ data: { avatars: library.map((a, i) => ({ avatarId: a.id, evidence: [{ requirement: "piel oscura", matches: i === 0 }] })) } });
  await classifyAvatarRequirements(library, ["piel oscura"], { userId: 0, productId: 0 }, { call } as unknown as LlmGateway);
  const reloaded = await activeAvatarSummaries();
  expect(reloaded[0].tags).toContain(requirementTag("piel oscura"));
  expect(reloaded[1].tags).toContain(requirementTag("piel oscura", false));
  expect(reloaded.every(a => a.tags.includes("aleman"))).toBe(true);
  await classifyAvatarRequirements(reloaded, ["piel oscura"], { userId: 0, productId: 0 }, { call } as unknown as LlmGateway);
  expect(call).toHaveBeenCalledOnce();
  expect(call.mock.calls[0][0].content.filter((p: { type: string }) => p.type === "image")).toHaveLength(8);
});
