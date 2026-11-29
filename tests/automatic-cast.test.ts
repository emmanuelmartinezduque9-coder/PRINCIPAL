import { expect, it, vi } from "vitest";
import type { Analysis } from "@/server/videos/analysis";
import type { Brief } from "@/server/videos/brief";
const mock = vi.hoisted(() => ({ assign: vi.fn() }));
vi.mock("@/server/videos/avatar-assignment", () => ({ assignPeople: mock.assign }));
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
