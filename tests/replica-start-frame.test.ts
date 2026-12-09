import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AuthUser } from "@/server/auth";
import type { Video } from "@/server/videos/videos";

const state = vi.hoisted(() => ({ rows: [] as Array<Record<string, unknown>>, frames: vi.fn(), media: vi.fn(), download: vi.fn(), enqueue: vi.fn() }));
vi.mock("@/db/client", async importOriginal => {
  const original = await importOriginal<typeof import("@/db/client")>();
  const db = {
    select: () => {
      let results = false;
      const chain = {
        from: (table: unknown) => { results = table === original.schema.generationResults; return chain; },
        where: () => chain,
        orderBy: async () => state.rows,
        then: (resolve: (rows: unknown[]) => unknown) => Promise.resolve(results ? [{ jobId: "body-image" }] : state.rows).then(resolve),
      };
      return chain;
    },
    insert: () => ({ values: (row: Record<string, unknown>) => ({ returning: async () => { state.rows.push({ id: 99, ...row }); return [{ id: 99 }]; } }) }),
    transaction: async (work: (tx: unknown) => unknown) => work(db),
  };
  return { ...original, getDb: () => db };
});
vi.mock("@/jobs/boss", () => ({ enqueueJob: state.enqueue }));
vi.mock("@/lib/object-store", () => ({ getObjectStore: () => ({ download: state.download }) }));
vi.mock("@/server/media/ffmpeg", () => ({ extractFrames: state.frames }));
vi.mock("@/server/higgsfield", () => ({ ensureMedia: state.media }));
vi.mock("@/server/videos/generations", () => ({ generationLock: vi.fn(), SUBMIT_JOB: "generation.submit" }));
vi.mock("@/server/videos/frame", () => ({ buildFrameRequest: vi.fn().mockResolvedValue({ request: { model: "nano_banana_2_1", prompt: "Product reference image [1].", medias: [{ role: "image_references", value: "owner-product" }] } }) }));

import { correctionOpening } from "@/server/videos/correction-opening";

describe("inicio del cuerpo replicado 329", () => {
  beforeEach(() => {
    vi.clearAllMocks(); state.rows = [];
    state.frames.mockResolvedValue([{ jpeg: Buffer.from("reference-frame-at-6042") }]);
    state.media.mockResolvedValue("source-frame-6042");
  });
  it("prepara una única imagen auxiliar desde 6042 ms de la referencia con producto y sin rótulos, sin rehacer la apertura aprobada", async () => {
    const video = { id: 329, createdBy: 1, productId: 1, approvedFrameResultId: 3117, referenceStorageKey: "references/329.mp4" } as Video;
    const reason = "Sustituye el producto por la variante del dueño y elimina todos los rótulos superpuestos.";
    const prepare = () => correctionOpening({ id: 1 } as AuthUser, video, { startMs: 6042, endMs: 12583 }, reason, { generationId: 41, url: "" }, {}, { referenceFrame: true });
    await expect(prepare()).rejects.toMatchObject({ code: "CORRECTION_OPENING_PENDING" });
    expect(state.download).toHaveBeenCalledWith("references/329.mp4", expect.stringContaining("previous.mp4"));
    expect(state.frames).toHaveBeenCalledWith(expect.any(String), [6042]);
    expect(state.rows).toHaveLength(1);
    const row = state.rows[0];
    expect(row.kind).toBe("frame:99");
    expect(row.request).toMatchObject({ medias: [{ value: "owner-product" }, { value: "source-frame-6042" }], _correctionOpening: { startMs: 6042, endMs: 12583 } });
    expect((row.request as { prompt: string }).prompt).toContain("Do not reconstruct the video's opening");
    expect((row.request as { prompt: string }).prompt).toContain(reason);
    await expect(prepare()).rejects.toMatchObject({ code: "CORRECTION_OPENING_PENDING" });
    expect(state.frames).toHaveBeenCalledTimes(1);
    expect(state.enqueue).toHaveBeenCalledTimes(1);
    row.status = "done";
    await expect(prepare()).resolves.toBe("body-image");
    expect(video.approvedFrameResultId).toBe(3117);
  });
});
