import { beforeEach, describe, expect, it, vi } from "vitest";
import type { LlmGateway } from "@/llm/gateway";
const mock = vi.hoisted(() => ({ select: vi.fn(), reject: vi.fn(), call: vi.fn(), fetch: vi.fn() }));
vi.mock("@/db/client", async () => ({ schema: await import("@/db/schema"), getDb: () => ({ select: mock.select }) }));
vi.mock("@/server/auth", () => ({ getActiveUser: async () => ({ id: 1, role: "dueno" }) }));
vi.mock("@/server/videos/frame", () => ({ rejectFrame: mock.reject }));
vi.mock("@/server/videos/generations", () => ({ FINALIZE_JOB: "video.finalizar", SYSTEM_REJECT_PREFIX: "Corrección automática: " }));
vi.mock("@/jobs/steps", () => ({ runStep: async (_ctx: unknown, _key: string, fn: () => unknown) => fn() }));
vi.mock("@/server/media/ffmpeg", () => ({ makeThumbnail: async (b: Buffer) => b }));
vi.mock("@/server/avatars", () => ({ readAvatarImage: async () => ({ data: Buffer.from("avatar"), mime: "image/jpeg" }) }));
const person = { id: "mujer", gender: "mujer" as const, approxAge: 30, notes: "izquierda", opening: true, appearances: [{ startS: 0, endS: 4 }], hardRequirements: ["piel oscura"] };
vi.mock("@/server/videos/videos", () => ({
  getVideoFor: async () => ({ id: 116, productId: 2, avatarMode: "automatico", approvedFrameResultId: null, note: "busca un avatar negra", environmentPhotoId: null }),
  manifestRefsFor: async () => ({ people: [{ id: "mujer", gender: "mujer", approxAge: 30, notes: "izquierda", opening: true, appearances: [{ startS: 0, endS: 4 }], hardRequirements: ["piel oscura"] }], autoAvatars: [{ personId: "mujer", avatarId: 32 }], photos: [], variant: null, avatar: { kind: "library", avatarId: 32 } }),
  readVideoFrame: async () => ({ data: Buffer.from("source-first-frame"), mime: "image/jpeg" }),
  withProductNotes: async (v: unknown) => v,
}));
import { checkFramePeople, inspectFramePeople, peopleRejection } from "@/server/videos/frame-people-check";
const valid = { sameReferencePerson: false, avatarsMatch: true, requirementsMet: true, castMatches: true, reason: "Cumple" };
beforeEach(() => {
  vi.resetAllMocks();
  mock.call.mockResolvedValue({ data: valid });
  mock.fetch.mockResolvedValue({ ok: true, arrayBuffer: async () => Buffer.from("generated") });
  const rows = [[{ id: 5, kind: "frame", status: "done", rejectReason: null, userId: 1, videoId: 116 }], [{ id: 6, url: "https://example.test/image.jpg" }]];
  mock.select.mockImplementation(() => {
    const result = rows.shift()!;
    const chain: Record<string, unknown> = {};
    chain.from = () => chain; chain.where = () => chain; chain.orderBy = () => chain; chain.limit = () => Promise.resolve(result);
    chain.then = (resolve: (v: unknown) => unknown) => Promise.resolve(result).then(resolve);
    return chain;
  });
});
describe("rechazo visual automático de la imagen inicial", () => {
  it.each([
    { ...valid, sameReferencePerson: true, reason: "Misma mujer, solo cambian gafas" },
    { ...valid, requirementsMet: false, reason: "La mujer no tiene la piel oscura solicitada" },
    { ...valid, castMatches: false, reason: "Faltan dos de los tres hombres" },
    { ...valid, avatarsMatch: false, reason: "La cara no procede de su avatar" },
  ])("rechaza la ronda al detectar $reason", async (verdict) => {
    mock.call.mockResolvedValue({ data: verdict });
    expect(await checkFramePeople(5, { gateway: { call: mock.call } as unknown as LlmGateway, fetch: mock.fetch })).toBe(false);
    expect(mock.reject).toHaveBeenCalledWith(expect.anything(), 116, expect.stringContaining("Corrección automática: personas:"));
    const content = JSON.stringify(mock.call.mock.calls[0][0].content);
    expect(content).toContain("PRIMER FOTOGRAMA ORIGINAL");
    expect(content).toContain("piel oscura");
    expect(content).toContain("Avatar real obligatorio para persona mujer");
  });
  it("si cumple, pasa al efecto y a la revisión del dueño sin rechazar", async () => {
    expect(await checkFramePeople(5, { gateway: { call: mock.call } as unknown as LlmGateway, fetch: mock.fetch })).toBe(true);
    expect(mock.reject).not.toHaveBeenCalled();
    expect(peopleRejection(valid)).toBeNull();
  });
  it("fallo de visión: propaga el fallo para reintentar la comprobación, sin generar otra imagen", async () => {
    mock.call.mockRejectedValue(new Error("visión no disponible"));
    await expect(checkFramePeople(5, { gateway: { call: mock.call } as unknown as LlmGateway, fetch: mock.fetch })).rejects.toThrow("visión no disponible");
    expect(mock.reject).not.toHaveBeenCalled();
  });
  it("no admite un veredicto incompleto", async () => {
    mock.call.mockResolvedValue({ data: { sameReferencePerson: false } });
    await expect(inspectFramePeople({ userId: 1, productId: 2, key: "test", source: Buffer.from("source"), generated: Buffer.from("generated"), people: [person], notes: "negra", avatars: [] }, { call: mock.call } as unknown as LlmGateway)).rejects.toThrow();
  });
});
