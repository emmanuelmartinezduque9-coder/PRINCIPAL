import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Video } from "@/server/videos/videos";
import type { AuthUser } from "@/server/auth";
import { HttpError } from "@/server/http";
import { advanceOwnerRedo } from "@/server/videos/owner-redo";
import { BLOCKED } from "@/server/videos/generations";
import { readStop } from "@/server/videos/paradas";

const state = vi.hoisted(() => ({ video: {} as Video, generations: [] as unknown[], analyses: [] as unknown[], generate: vi.fn(), analyze: vi.fn(), repair: vi.fn() }));
vi.mock("@/db/client", async original => {
  const actual = await original<typeof import("@/db/client")>();
  return { ...actual, getDb: () => ({
    select: () => {
      let table: unknown;
      const q = { from: (t: unknown) => { table = t; return q; }, where: () => q, orderBy: () => q, limit: () => q,
        then: (resolve: (rows: unknown[]) => unknown) => resolve(table === actual.schema.videos ? [state.video] : table === actual.schema.generations ? state.generations : state.analyses) };
      return q;
    },
    update: () => ({ set: (patch: unknown) => ({ where: async () => { Object.assign(state.video, patch); } }) }),
  }) };
});
vi.mock("@/server/auth", () => ({ getActiveUser: async () => ({ id: 1, role: "dueno" }) as AuthUser }));
vi.mock("@/server/videos/batch-pause", () => ({ batchPaused: async () => false }));
vi.mock("@/server/videos/generations", async original => ({ ...await original<typeof import("@/server/videos/generations")>(), requestGeneration: state.generate }));
vi.mock("@/server/videos/analysis", () => ({ requestAnalysis: state.analyze }));
vi.mock("@/server/videos/paradas", async original => ({ ...await original<typeof import("@/server/videos/paradas")>(), repairAnalysis: state.repair }));

beforeEach(() => {
  vi.clearAllMocks();
  state.generate.mockReset();
  state.analyze.mockResolvedValue({ analysisId: 42 });
  state.repair.mockResolvedValue(true);
  state.video = { id: 1, createdBy: 1, ownerRedo: { kind: "frame", afterId: 10 }, ownerAnswers: [{ key: "dueno", answer: "Conserva mi corrección", inBrief: true }], autoStop: null } as Video;
  state.generations = [];
  state.analyses = [];
});
describe("corrección pendiente del dueño", () => {
  it.each(["Haz primero el desglose.", "Las indicaciones del vídeo cambiaron; repite el desglose.", "La referencia cambió; vuelve a pedir el desglose."])("%s pide el desglose sin borrar su corrección", async message => {
    state.generate.mockRejectedValue(new HttpError(409, message));
    await advanceOwnerRedo(1);
    expect(state.analyze).toHaveBeenCalledWith(expect.anything(), 1);
    expect(state.video.ownerRedo).toEqual({ kind: "frame", afterId: 10 });
    expect(state.video.ownerAnswers[0].answer).toBe("Conserva mi corrección");
    expect(state.video.autoStop).toBeNull();
  });
  it("espera un desglose en marcha sin duplicarlo", async () => {
    state.generate.mockRejectedValue(new HttpError(409, "Haz primero el desglose."));
    state.analyses = [{ status: "running" }];
    await advanceOwnerRedo(1);
    expect(state.analyze).not.toHaveBeenCalled();
    expect(state.video.ownerRedo).not.toBeNull();
  });
  it("un fallo de transporte previo al envío conserva la petición", async () => {
    state.generate.mockRejectedValue(new Error("ECONNRESET"));
    await expect(advanceOwnerRedo(1)).rejects.toThrow("ECONNRESET");
    expect(state.video.ownerRedo).not.toBeNull();
    expect(state.video.autoStop).toBeNull();
  });
  it("un bloqueo pide reescritura sin cerrar la corrección ni repetir el prompt antiguo", async () => {
    state.generations = [{ id: 11, kind: "frame", status: "failed", error: BLOCKED }];
    await advanceOwnerRedo(1);
    expect(state.repair).toHaveBeenCalledWith(expect.anything(), 1, expect.stringContaining("sin nombres de marcas"), "sys:bloqueo-11");
    expect(state.generate).not.toHaveBeenCalled();
    expect(state.video.ownerRedo).not.toBeNull();
    expect(state.video.autoStop).toBeNull();
  });
  it("solo cierra tras terminar la generación nueva", async () => {
    state.generations = [{ id: 11, kind: "frame", status: "submitted" }];
    await advanceOwnerRedo(1);
    expect(state.video.ownerRedo).not.toBeNull();
    state.generations = [{ id: 11, kind: "frame", status: "done" }];
    await advanceOwnerRedo(1);
    expect(state.video.ownerRedo).toBeNull();
    expect(state.video.ownerAnswers[0].answer).toBe("Conserva mi corrección");
  });
  it("la conexión pendiente pregunta con tipo permitido y conserva la corrección", async () => {
    state.generate.mockRejectedValue(new HttpError(409, "Conecta Higgsfield", "higgsfield_connect"));
    await advanceOwnerRedo(1);
    expect(readStop(state.video.autoStop)?.type).toBe("conexion");
    expect(state.video.ownerRedo).not.toBeNull();
  });
});

it("la parada de capacidad conserva owner_redo y evita repetir el barrido", async () => {
  const { stopPatch } = await import("@/server/videos/paradas");
  state.video.ownerRedo = { kind: "clip", afterId: 10 };
  state.generate.mockImplementation(async () => {
    Object.assign(state.video, stopPatch("avatar", "Wan no admite todas las personas con el producto. ¿Wan con las 8 principales o Genjutsu con todas?"));
    throw new HttpError(409, "Elige el reparto", "CLIP_PEOPLE_CAPACITY");
  });
  await advanceOwnerRedo(1);
  await advanceOwnerRedo(1);
  expect(state.generate).toHaveBeenCalledTimes(1);
  expect(state.video.ownerRedo).toEqual({ kind: "clip", afterId: 10 });
  expect(readStop(state.video.autoStop)?.type).toBe("avatar");
});
