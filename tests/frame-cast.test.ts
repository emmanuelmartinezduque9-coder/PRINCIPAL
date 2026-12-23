import { beforeEach, expect, it, vi } from "vitest";
import type { AuthUser } from "@/server/auth";
import type { Video } from "@/server/videos/videos";
const mock = vi.hoisted(() => ({ done: vi.fn(), extras: vi.fn(), call: vi.fn(), set: vi.fn(), where: vi.fn(), choosable: vi.fn(), execute: vi.fn() }));
vi.mock("@/db/client", async () => ({ schema: await import("@/db/schema"), getDb: () => ({ execute: mock.execute, update: () => ({ set: mock.set }) }) }));
vi.mock("@/jobs/steps", () => ({ runStep: async (_ctx: unknown, _key: string, fn: () => unknown) => fn() }));
vi.mock("@/llm/gateway", () => ({ getGateway: () => ({ call: mock.call }) }));
vi.mock("@/server/media/ffmpeg", () => ({ makeThumbnail: async (b: Buffer) => b }));
vi.mock("@/server/products", () => {
  const getProductFor = async () => ({ countries: ["DE"] });
  return { getProductFor, getVideoProduct: getProductFor };
});
vi.mock("@/server/videos/analysis", () => ({ analysisExtras: mock.extras }));
vi.mock("@/server/videos/videos", () => ({ latestDoneAnalysis: mock.done, withProductNotes: async (v: unknown) => v, readVideoFrame: async () => ({ data: Buffer.from("first-frame") }) }));
vi.mock("@/server/avatars", () => ({ isChoosableAvatar: mock.choosable, avatarSummaries: async () => new Map() }));
import { ensureAutomaticCast, mergeOpeningCast } from "@/server/videos/frame-cast";
const user = { id: 1, role: "dueno" } as AuthUser;
const video = { id: 115, productId: 1, avatarMode: "automatico", batchId: null, segmentDurationMs: 5000 } as Video;
const people = ["madre", "hijo"].map((id) => ({ id, gender: "mujer" as const, approxAge: 35, notes: id, opening: true, appearances: [{ startS: 0, endS: 5 }] }));
beforeEach(() => {
  vi.resetAllMocks();
  mock.execute.mockResolvedValue({ rows: [] });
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

it("vídeo 191 (lote 32): la tarjeta cambia los niños por mujeres de 35-45; el inventario de 10 niños no pide avatares de niños", async () => {
  const women = ([["p1", 40], ["p2", 37], ["p3", 43]] as const).map(([id, approxAge]) => ({ id, gender: "mujer" as const, approxAge, notes: `${id} adulta`, opening: true, hardRequirements: [], wardrobe: [], appearances: [{ startS: 0, endS: 4 }] }));
  const kids = Array.from({ length: 10 }, (_, i) => ({ id: `p${i + 1}`, gender: [2, 3, 5].includes(i) ? "hombre" as const : "mujer" as const, approxAge: 6, notes: `niño ${i + 1}` }));
  mock.done.mockResolvedValue({ id: 314, staleReason: null, autoAvatarId: 8, result: { people: women, autoAvatars: [{ personId: "p1", avatarId: 8 }, { personId: "p2", avatarId: 35 }, { personId: "p3", avatarId: 59 }] } });
  mock.call.mockResolvedValueOnce({ data: { people: kids } }).mockResolvedValueOnce({ data: { complete: true, people: kids.map((k) => ({ personId: k.id, requirements: [], wardrobe: [] })) } });
  mock.extras.mockImplementation(async (result: { people: Array<{ id: string }> }) => ({ autoAvatarId: 8, extras: { autoAvatars: result.people.map((p, i) => ({ personId: p.id, avatarId: 100 + i })) } }));
  await ensureAutomaticCast(user, { ...video, id: 191, note: "replica el primer clip de este video y cambia los niños por mujerres adultas de 35-45 años" } as Video);
  expect(mock.call.mock.calls[0][0].stepKey).toBe("opening-cast-v3:314");
  const cast = mock.extras.mock.calls[0][0].people as Array<{ id: string; gender: string; approxAge: number }>;
  expect(cast).toHaveLength(10);
  expect(cast.every((p) => p.gender === "mujer" && p.approxAge >= 35 && p.approxAge <= 45)).toBe(true);
  expect(cast.slice(0, 3).map((p) => p.approxAge)).toEqual([40, 37, 43]);
  expect(mock.set).toHaveBeenCalled();
});

it("sin cambio de la tarjeta, las caras omitidas conservan la edad y el sexo que se ven", () => {
  const known = [{ id: "madre", gender: "mujer" as const, approxAge: 35, notes: "madre", opening: true, appearances: [{ startS: 0, endS: 5 }] }];
  const cast = mergeOpeningCast(known, [{ id: "madre", gender: "mujer", approxAge: 34, notes: "madre al centro" }, { id: "hijo", gender: "hombre", approxAge: 7, notes: "niño a la derecha" }], 5);
  expect(cast).toEqual([
    { ...known[0], notes: "madre al centro", opening: true },
    { id: "hijo", gender: "hombre", approxAge: 7, notes: "niño a la derecha", opening: true, appearances: [{ startS: 0, endS: 5 }] },
  ]);
});

it("guarda la pregunta de foto real y respeta el plazo de diez minutos", async () => {
  const question = { id: "persona:hijo", text: "Falta una foto real para el hijo" };
  mock.extras.mockResolvedValue({ autoAvatarId: null, extras: { autoAvatars: [], questions: [question] } });
  await expect(ensureAutomaticCast(user, video)).rejects.toMatchObject({ status: 409, code: "person_avatar_pending" });
  expect(mock.set).toHaveBeenCalledWith(expect.objectContaining({ autoAvatarId: null, result: expect.anything() }));
  mock.done.mockResolvedValue({ id: 3, staleReason: null, result: { people, questions: [question] } });
  mock.call.mockClear(); mock.extras.mockClear();
  await expect(ensureAutomaticCast(user, video)).rejects.toMatchObject({ code: "person_avatar_pending" });
  expect(mock.call).not.toHaveBeenCalled();
  expect(mock.extras).not.toHaveBeenCalled();
});


it("pregunta abierta: al encontrar ahora una cara guarda el reparto y elimina persona:*", async () => {
  const question = { id: "persona:hijo", text: "Falta foto real" };
  mock.done.mockResolvedValue({ id: 3, staleReason: null, result: { castVersion: 5, people, questions: [question, { id: "otra", text: "Otra" }] } });
  mock.execute.mockResolvedValue({ rows: [{ id: 3 }] });
  await ensureAutomaticCast(user, video);
  expect(mock.extras.mock.calls[0][0].questions).toEqual([{ id: "otra", text: "Otra" }]);
  const { PgDialect } = await import("drizzle-orm/pg-core");
  const update = new PgDialect().sqlToQuery(mock.set.mock.calls[0][0].result);
  const payload = JSON.parse(update.params.find((p) => typeof p === "string" && p.includes('"castVersion"')) as string);
  expect(payload.questions).toEqual([{ id: "otra", text: "Otra" }]);
  expect(payload.autoAvatars).toHaveLength(2);
  expect(mock.call).not.toHaveBeenCalled();
});

it("la respuesta del dueño evita el plazo de reintento", async () => {
  mock.done.mockResolvedValue({ id: 3, staleReason: null, result: { people, questions: [{ id: "persona:hijo", text: "Falta foto" }] } });
  await ensureAutomaticCast(user, { ...video, ownerAnswers: [{ key: "persona:hijo", answer: "bib:33" }] } as Video);
  expect(mock.execute).not.toHaveBeenCalled();
  expect(mock.extras).toHaveBeenCalled();
});
