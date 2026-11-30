import { expect, it, vi } from "vitest";
import type { Analysis } from "@/server/videos/analysis";
import type { Brief } from "@/server/videos/brief";
const mock = vi.hoisted(() => ({ assign: vi.fn() }));
vi.mock("@/db/client", async (original) => ({ ...await original<typeof import("@/db/client")>(), getDb: () => ({ select: () => ({ from: () => ({ where: async () => [{ title: "Vídeo 38" }] }) }) }) }));
vi.mock("@/server/videos/avatar-assignment", async (original) => ({ ...await original<typeof import("@/server/videos/avatar-assignment")>(), assignPeople: mock.assign }));
vi.mock("@/server/avatars", () => ({ activeAvatarSummaries: async () => [1, 2].map((id) => ({ id, name: `avatar ${id}`, group: "mujer", ageYears: 35, number: id, tags: [] })), readAvatarImage: vi.fn() }));
import { analysisExtras } from "@/server/videos/analysis";
it("automatico llama al reparto por persona y mantiene el avatar principal compatible", async () => {
  const people = ["madre", "hija"].map((id) => ({ id, gender: "mujer" as const, approxAge: 35, notes: id, opening: true, appearances: [{ startS: 0, endS: 5 }], hardRequirements: [], wardrobe: [] }));
  mock.assign.mockResolvedValue([{ personId: "madre", avatarId: 1 }, { personId: "hija", avatarId: 2 }]);
  const { extras, autoAvatarId } = await analysisExtras({ people } as unknown as Analysis, { avatarMode: "automatico", variantId: null } as Brief, { countries: ["DE"] }, [], { videoId: 115, analysisId: 1, userId: 1, productId: 1, batchId: null });
  expect(mock.assign).toHaveBeenCalledWith(expect.objectContaining({ videoId: 115 }), people, expect.anything(), ["DE"]);
  expect(extras.autoAvatars).toEqual([{ personId: "madre", avatarId: 1 }, { personId: "hija", avatarId: 2 }]);
  expect(autoAvatarId).toBe(1);
});

it.each(["automatico", "biblioteca", "elegido"])("%s: falta hija termina con una pregunta concreta, sin avatar inventado", async (avatarMode) => {
  const { MissingPersonAvatarError } = await import("@/server/videos/avatar-assignment");
  const daughter = { id: "hija", gender: "mujer" as const, approxAge: 8, opening: false, notes: "", appearances: [{ startS: 0, endS: 5 }] };
  mock.assign.mockRejectedValue(new MissingPersonAvatarError(daughter, { group: "nina", age: 8, source: "referencia", label: null }));
  const { extras, autoAvatarId } = await analysisExtras({ people: [{ ...daughter, id: "padre" }, daughter] } as Analysis, { avatarMode, variantId: null } as Brief, { countries: ["DE"] }, [], { videoId: 166, analysisId: 1, userId: 1, productId: 1, batchId: 19 });
  expect(extras.questions).toEqual([{ id: "persona:hija", text: "Falta una foto real para la hija (niña de ~8 años) del Vídeo 38: elige un avatar de la biblioteca o sube una foto." }]);
  expect(extras.autoAvatars).toEqual([]);
  expect(autoAvatarId).toBeNull();
});
it("otros errores siguen propagándose", async () => {
  mock.assign.mockRejectedValue(new Error("SQL roto"));
  await expect(analysisExtras({ people: [{ id: "hija", gender: "mujer", approxAge: 8 }] } as Analysis, { avatarMode: "automatico" } as Brief, { countries: [] }, [], { videoId: 1, analysisId: 1, userId: 1, productId: 1, batchId: null })).rejects.toThrow("SQL roto");
});
