import { beforeEach, expect, it, vi } from "vitest";
import { HttpError } from "@/server/http";
import { answerQuestion, batchQuestions, onRequestError, MAX_PROMPT_REDOS } from "@/server/videos/lote";
import { PROMPT_ERROR } from "@/server/videos/prompt-check";
import type { Video } from "@/server/videos/videos";
import type { Batch } from "@/server/videos/batches";
import type { AuthUser } from "@/server/auth";

const state = vi.hoisted(() => ({ video: {} as Video, batch: {} as Batch, analyses: [] as unknown[], requestAnalysis: vi.fn(), enqueue: vi.fn() }));
vi.mock("@/db/client", async (original) => {
  const actual = await original<typeof import("@/db/client")>();
  const db = {
    select: (fields?: unknown) => {
      let table: unknown;
      const query = { from: (t: unknown) => { table = t; return query; }, where: () => query, orderBy: () => query, for: () => query,
        then: (resolve: (rows: unknown[]) => unknown) => resolve(table === actual.schema.videos ? [fields ? { answers: state.video.ownerAnswers } : state.video] : table === actual.schema.videoAnalyses ? state.analyses : []) };
      return query;
    },
    update: () => ({ set: (values: unknown) => ({ where: async () => { Object.assign(state.video, values); } }) }),
    transaction: async (fn: (tx: unknown) => unknown): Promise<unknown> => fn(db),
  };
  return { ...actual, getDb: () => db };
});
vi.mock("@/server/videos/analysis", async (original) => ({ ...await original<typeof import("@/server/videos/analysis")>(), requestAnalysis: state.requestAnalysis }));
vi.mock("@/server/videos/videos", async (original) => ({ ...await original<typeof import("@/server/videos/videos")>(), getVideoFor: async () => state.video }));
vi.mock("@/server/videos/batches", () => ({ getBatchFor: async () => state.batch }));
vi.mock("@/server/products", () => {
  const getProductFor = async () => ({ kind: "fisico" });
  return { getProductFor, getVideoProduct: getProductFor };
});
vi.mock("@/server/photos", () => ({ listProductPhotos: async () => [] }));
vi.mock("@/server/variants", () => ({ listVariants: async () => [] }));
vi.mock("@/server/avatars", () => ({ activeAvatarSummaries: async () => [] }));
vi.mock("@/server/songs", () => ({ listSongs: async () => [] }));
vi.mock("@/server/agent-tasks", () => ({ linkStatesOf: async () => new Map() }));
vi.mock("@/server/videos/aprendizaje/senales", () => ({ captureVideoSignals: async () => {} }));
vi.mock("@/jobs/boss", () => ({ enqueueJob: state.enqueue }));
const user = { id: 1 } as AuthUser;
const row = () => ({ video: state.video, analyses: state.analyses, frames: [], clips: [], upscales: [] }) as Parameters<typeof onRequestError>[2];
beforeEach(() => {
  vi.clearAllMocks();
  state.video = { id: 171, batchId: 21, createdBy: 1, productId: 1, kind: "replicar", ownerAnswers: [], autoSkipped: false, autoStop: null, approvedFrameResultId: 123, linkTaskId: null } as unknown as Video;
  state.batch = { id: 21, createdBy: 1, status: "clips" } as Batch;
  state.analyses = Array.from({ length: MAX_PROMPT_REDOS + 1 }, (_, i) => ({ id: i, videoId: 171, createdAt: new Date(), status: "done", result: {} }));
});
it.each(["preguntas", "imagenes", "revision_imagenes", "clips"])("el error persistente nunca pregunta al dueño: espera y se rehace solo (04/12/2026) en %s", async (status) => {
  state.batch.status = status;
  const error = new HttpError(400, "Falta decir para qué sirve @Image3.", PROMPT_ERROR);
  await onRequestError(user, state.batch, row(), "clip", error);
  await onRequestError(user, state.batch, row(), "clip", error);
  expect(state.video.autoSkipped).toBe(false);
  expect(state.video.autoStop).toBeNull();
  // Agotados los intentos del día y con un desglose reciente, espera (como mucho uno cada media hora).
  expect(state.requestAnalysis).not.toHaveBeenCalled();
  expect((await batchQuestions(user, 21)).filter((q) => q.key === "sys:comprobacion-interna")).toEqual([]);
});
it("rehace el desglose primero dentro del límite sin preguntar ni sacar el vídeo", async () => {
  state.analyses = state.analyses.slice(0, 1);
  await onRequestError(user, state.batch, row(), "clip", new HttpError(400, "Falta decir para qué sirve @Image3.", PROMPT_ERROR));
  expect(state.requestAnalysis).toHaveBeenCalledExactlyOnceWith(user, 171);
  expect(state.video).toMatchObject({ autoSkipped: false, autoStop: null });
});
it.each([new HttpError(409, "Ningún avatar encaja: elige uno antes de generar."), new Error("Falta un avatar real para la persona hombre1; no se copia la cara de la referencia."), new HttpError(400, "@Image7 no existe: este clip lleva 4 imágenes.")])("los fallos de avatar y referencias tampoco preguntan al agotar la reparación: %s", async (error) => {
  await onRequestError(user, state.batch, row(), "clip", error);
  expect(state.video.autoSkipped).toBe(false);
  expect((await batchQuestions(user, 21)).filter((q) => q.key === "sys:comprobacion-interna")).toEqual([]);
});

// Las paradas permitidas también deben atravesar el filtro real de Preguntas del lote.
it.each(["preguntas", "imagenes", "revision_imagenes", "clips", "pausado"])("una parada tipada nunca es invisible en %s", async status => {
  const { STOP_TYPES, stopPatch } = await import("@/server/videos/paradas");
  state.batch.status = status;
  for (const type of STOP_TYPES.filter(type => type !== "salto_dueno")) {
    Object.assign(state.video, stopPatch(type, `Pregunta obligatoria: ${type}`));
    const questions = await batchQuestions(user, 21);
    expect(questions).toHaveLength(1);
    expect(questions[0]).toMatchObject({ key: "sys:parada", kind: "cumplimiento", text: `Pregunta obligatoria: ${type}` });
  }
});

// Auditoría del 08/12/2026 (vídeos 241, 238 y 301: 48, 42 y 23 desgloses con el mismo fallo, cada media hora para
// siempre): el mismo fallo tras rehacer el desglose dos veces con él como corrección ya no se repite: UNA pregunta.
it("el mismo fallo de la comprobación tras dos desgloses rehechos para con una pregunta en vez de seguir en bucle", async () => {
  state.analyses = state.analyses.slice(0, 1);
  const error = new HttpError(400, "image 5 no existe: esta imagen lleva 3 referencias.", PROMPT_ERROR);
  await onRequestError(user, state.batch, row(), "frame", error);
  await onRequestError(user, state.batch, row(), "frame", error);
  expect(state.requestAnalysis).toHaveBeenCalledTimes(2);
  expect(state.video.autoStop).toBeNull();
  await onRequestError(user, state.batch, row(), "frame", error);
  expect(state.requestAnalysis).toHaveBeenCalledTimes(2);
  expect(state.video.autoStop).toMatch(/fallo_con_coste.*mismo fallo de la comprobación.*image 5 no existe/);
});
it("un fallo distinto cada vez sigue rehaciéndose solo", async () => {
  state.analyses = state.analyses.slice(0, 1);
  for (const n of [5, 6, 7]) await onRequestError(user, state.batch, row(), "frame", new HttpError(400, `image ${n} no existe: esta imagen lleva 3 referencias.`, PROMPT_ERROR));
  expect(state.requestAnalysis).toHaveBeenCalledTimes(3);
  expect(state.video.autoStop).toBeNull();
});
