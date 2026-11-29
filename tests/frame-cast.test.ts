import { beforeEach, expect, it, vi } from "vitest";
import type { AuthUser } from "@/server/auth";
import type { Video } from "@/server/videos/videos";
const mock = vi.hoisted(() => ({ done: vi.fn(), extras: vi.fn(), call: vi.fn(), set: vi.fn(), where: vi.fn(), choosable: vi.fn() }));
vi.mock("@/db/client", async () => ({ schema: await import("@/db/schema"), getDb: () => ({ update: () => ({ set: mock.set }) }) }));
vi.mock("@/jobs/steps", () => ({ runStep: async (_ctx: unknown, _key: string, fn: () => unknown) => fn() }));
vi.mock("@/llm/gateway", () => ({ getGateway: () => ({ call: mock.call }) }));
vi.mock("@/server/media/ffmpeg", () => ({ makeThumbnail: async (b: Buffer) => b }));
vi.mock("@/server/products", () => ({ getProductFor: async () => ({ countries: ["DE"] }) }));
vi.mock("@/server/videos/analysis", () => ({ analysisExtras: mock.extras }));
vi.mock("@/server/videos/videos", () => ({ latestDoneAnalysis: mock.done, withProductNotes: async (v: unknown) => v, readVideoFrame: async () => ({ data: Buffer.from("first-frame") }) }));
vi.mock("@/server/avatars", () => ({ isChoosableAvatar: mock.choosable }));
import { ensureAutomaticCast } from "@/server/videos/frame-cast";
const user = { id: 1, role: "dueno" } as AuthUser;
const video = { id: 115, productId: 1, avatarMode: "automatico", batchId: null, segmentDurationMs: 5000 } as Video;
const people = ["madre", "hijo"].map((id) => ({ id, gender: "mujer" as const, approxAge: 35, notes: id, opening: true, appearances: [{ startS: 0, endS: 5 }] }));
beforeEach(() => {
  vi.resetAllMocks();
  mock.choosable.mockResolvedValue(true);
  mock.done.mockResolvedValue({ id: 3, staleReason: null, autoAvatarId: 21, result: { people, autoAvatar: { avatarId: 21 } } });
  mock.call.mockResolvedValue({ data: { people } });
  mock.extras.mockResolvedValue({ autoAvatarId: 32, extras: { autoAvatars: [{ personId: "madre", avatarId: 32 }, { personId: "hijo", avatarId: 33 }] } });
  mock.where.mockResolvedValue(undefined); mock.set.mockReturnValue({ where: mock.where });
});
it("repara el análisis terminado que solo tenía un autoAvatar antes de enviar la imagen", async () => {
  await ensureAutomaticCast(user, video);
  expect(mock.extras).toHaveBeenCalledWith(expect.objectContaining({ people: people.map((p) => ({ ...p, hardRequirements: [], wardrobe: [] })) }), expect.anything(), expect.anything(), [], expect.objectContaining({ analysisId: 3, videoId: 115 }));
  expect(mock.set).toHaveBeenCalledWith(expect.objectContaining({ autoAvatarId: 32, result: expect.anything() }));
});
it("añade las personas de apertura omitidas sin desplazar al protagonista original", async () => {
  mock.done.mockResolvedValue({ id: 3, staleReason: null, result: { people: [people[0]] } });
  await ensureAutomaticCast(user, video);
  expect(mock.extras.mock.calls[0][0].people.map((p: { id: string }) => p.id)).toEqual(["madre", "hijo"]);
});
it("no guarda ni acepta una reparación incompleta", async () => {
  mock.extras.mockResolvedValue({ autoAvatarId: 32, extras: { autoAvatars: [{ personId: "madre", avatarId: 32 }] } });
  await expect(ensureAutomaticCast(user, video)).rejects.toThrow("Falta un avatar real distinto");
  expect(mock.set).not.toHaveBeenCalled();
});

it("personaRef con avatar válido y sin notas: no vuelve a pedir visión", async () => {
  mock.done.mockResolvedValue({ id: 3, staleReason: null, autoAvatarId: 21, result: { personaRef: { present: true, gender: "mujer", approxAge: 31, notes: "Pelo castaño" }, autoAvatar: { avatarId: 21 } } });
  await ensureAutomaticCast(user, video);
  expect(mock.choosable).toHaveBeenCalledWith(21);
  expect(mock.call).not.toHaveBeenCalled();
  expect(mock.extras).not.toHaveBeenCalled();
});
it("reparto completo distinto y sin notas: reutiliza los avatares válidos sin visión", async () => {
  mock.done.mockResolvedValue({ id: 3, staleReason: null, autoAvatarId: 32, result: { people, autoAvatars: [{ personId: "madre", avatarId: 32 }, { personId: "hijo", avatarId: 33 }] } });
  await ensureAutomaticCast(user, video);
  expect(mock.choosable).toHaveBeenCalledTimes(2);
  expect(mock.call).not.toHaveBeenCalled();
});
it("no reutiliza un avatar retirado aunque el reparto esté completo", async () => {
  mock.choosable.mockResolvedValue(false);
  mock.done.mockResolvedValue({ id: 3, staleReason: null, result: { people, autoAvatars: [{ personId: "madre", avatarId: 32 }, { personId: "hijo", avatarId: 33 }] } });
  await ensureAutomaticCast(user, video);
  expect(mock.call).toHaveBeenCalled();
});
it("con nota mantiene la reparación aunque ya existan avatares por persona", async () => {
  mock.done.mockResolvedValue({ id: 3, staleReason: null, result: { people: people.map((p) => ({ ...p, hardRequirements: [] })), autoAvatars: [{ personId: "madre", avatarId: 32 }, { personId: "hijo", avatarId: 33 }] } });
  mock.call.mockResolvedValueOnce({ data: { people } }).mockResolvedValueOnce({ data: { complete: true, people: [{ personId: "madre", requirements: ["piel oscura"], wardrobe: [] }, { personId: "hijo", requirements: [], wardrobe: [] }] } });
  await ensureAutomaticCast(user, { ...video, note: "Busca un avatar negra" });
  expect(mock.call).toHaveBeenCalled();
  expect(mock.extras.mock.calls[0][0].people[0]).toMatchObject({ hardRequirements: ["piel oscura"], wardrobe: [] });
});

it("la ropa y el papel de la nota no se exigen al avatar: van a wardrobe (vídeos 7 y 9 del lote 15)", async () => {
  mock.done.mockResolvedValue({ id: 3, staleReason: null, result: { castVersion: 2, people: people.map((p) => ({ ...p, hardRequirements: ["uniforme de policía alemana"] })), autoAvatars: [] } });
  mock.call.mockResolvedValueOnce({ data: { people } }).mockResolvedValueOnce({ data: { complete: true, people: [{ personId: "madre", requirements: [], wardrobe: ["uniforme de policía alemana"] }, { personId: "hijo", requirements: [], wardrobe: [] }] } });
  await ensureAutomaticCast(user, { ...video, note: "dos policías alemanes" } as Video);
  expect(mock.extras.mock.calls[0][0].people[0]).toMatchObject({ hardRequirements: [], wardrobe: ["uniforme de policía alemana"] });
});
