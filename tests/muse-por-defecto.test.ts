import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { runProgram } from "@/server/media/programs";
import { extractFrames, probeVideo, spliceVideoRanges } from "@/server/media/ffmpeg";
import { describe, expect, it, vi } from "vitest";
import type { HiggsfieldPort, HfVideoRequest } from "@/connectors/higgsfield/port";
import { CLIP_MODEL_OPTIONS, DEFAULT_CLIP_MODEL_CHOICE, HAPPY_WAN, MOTION_TRANSFER, MUSE_VIDEO, SEEDANCE, WAN_PRIME, musePadding, replicaLimitMs, resolveClipModel, resolveVideoClipModel, sourceProblem, wanDurationSeconds } from "@/lib/clip-models";
import { emergencyAnswer, emergencyQuestion } from "@/lib/clip-models";
import { submitForVideo } from "@/server/videos/seedance";
import { replica329Analysis } from "./helpers/replica-329";
import { generatedModel } from "@/server/videos/tomas";
import { cardPlanOf } from "@/server/videos/card-plan";
import { clipManifest } from "@/server/videos/manifest";
import type { Video } from "@/server/videos/videos";
import { segmentModel } from "@/server/videos/segment-plan";
import { seedanceJobsFromRequests } from "@/server/videos/audio-propio";

const permission = vi.hoisted(() => vi.fn());
vi.mock("@/db/client", async importOriginal => ({
  ...await importOriginal<typeof import("@/db/client")>(),
  getDb: () => ({ select: () => ({ from: () => ({ where: permission }) }) }),
}));

describe("Muse por defecto y Seedance en el baúl", () => {
  it.each(["replicar", "solo_gancho", "adaptacion_concepto", "desde_cero", "adaptar_referencia"])("%s usa Muse sin elección", kind => {
    for (const clipModel of [undefined, null, "auto", "desconocido"]) {
      expect(resolveVideoClipModel({ kind, clipModel })).toBe(MUSE_VIDEO);
      expect(resolveClipModel(clipModel, 2000)).toBe(MUSE_VIDEO);
    }
    expect(segmentModel({ kind, part: "body", bodySource: "generated" }).model).toBe(MUSE_VIDEO);
    for (const clipModel of [WAN_PRIME, HAPPY_WAN]) expect(resolveVideoClipModel({ kind, clipModel })).toBe(clipModel);
  });

  it("la biblioteca usa Muse sin inventar un vídeo fuente", () => {
    const video = { kind: "solo_gancho", conceptSnapshot: {}, referenceStatus: "not_required", clipModel: null } as Video;
    const manifest = clipManifest(video, []);
    expect(manifest.some(m => m.source.kind === "reference_video")).toBe(false);
    expect(manifest[0]).toMatchObject({ tag: "image [1]", role: "imagen_aprobada" });
  });

  it("elegir Muse cambia el cierre y la apertura pedidos con Seedance sin alterar el cuerpo", () => {
    const result = replica329Analysis();
    const segments = cardPlanOf(result, false)!.segments!;
    expect(segments.map(s => s.requestedModel)).toEqual([MUSE_VIDEO, MOTION_TRANSFER, MUSE_VIDEO]);
    expect(generatedModel(MOTION_TRANSFER, segments)).toBe(MUSE_VIDEO);
    expect(generatedModel(MOTION_TRANSFER, cardPlanOf(result, true)!.segments!)).toBe(SEEDANCE);
  });

  it("respeta Genjutsu cuando cabe y nunca elige Seedance como respaldo", () => {
    expect(DEFAULT_CLIP_MODEL_CHOICE).toBe(MUSE_VIDEO);
    expect(CLIP_MODEL_OPTIONS.at(-1)).toBe(SEEDANCE);
    expect(resolveClipModel(MOTION_TRANSFER, 2999)).toBe(MUSE_VIDEO);
    expect(resolveClipModel(MOTION_TRANSFER, 3000)).toBe(MOTION_TRANSFER);
  });

  it("un gancho de 3,5 s conserva su corte, congela hasta 4,2 s y pide 4 s sin preguntar", () => {
    const clipModel = MUSE_VIDEO;
    const ms = replicaLimitMs(3.5, { clipModel, segmentDurationMs: 12000, cutsMs: [4100] })!;
    expect(ms).toBe(3500);
    expect(sourceProblem(clipModel, ms)).toBeNull();
    expect(musePadding(clipModel, ms)).toBe(4200);
    expect(musePadding(clipModel, 4000)).toBeUndefined();
    expect(wanDurationSeconds(ms, clipModel)).toBe(4);
  });

  it("FFmpeg congela el último fotograma del gancho sin añadir el plano siguiente", async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "muse-gancho-"));
    try {
      const file = path.join(dir, "original.mp4");
      const out = path.join(dir, "gancho.mp4");
      const result = await runProgram("ffmpeg", ["-v", "error", "-y",
        "-f", "lavfi", "-i", "color=red:s=64x64:r=30:d=3.5",
        "-f", "lavfi", "-i", "color=blue:s=64x64:r=30:d=1",
        "-filter_complex", "[0:v][1:v]concat=n=2:v=1:a=0", "-c:v", "libx264", file], { timeoutMs: 15000 });
      expect(result.code).toBe(0);
      await spliceVideoRanges(file, out, [{ startMs: 0, endMs: 3500 }], { padToMs: musePadding(MUSE_VIDEO, 3500) });
      expect((await probeVideo(out)).durationMs).toBeCloseTo(4200, -2);
      const [last, frozen] = await extractFrames(out, [3400, 4100]);
      expect(frozen.jpeg).toEqual(last.jpeg);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it("pregunta una vez por tarjeta, conector o tramo y admite solo las dos respuestas", () => {
    const video = { clipModel: null, note: "con Seedance" };
    const question = emergencyQuestion(video)!;
    expect(question.text).toBe("¿Uso Seedance 2.5 en este vídeo o lo hago con Muse Video 2.0?");
    expect(question.options.map(o => o.value)).toEqual([MUSE_VIDEO, SEEDANCE]);
    expect(emergencyQuestion({ clipModel: SEEDANCE })).toEqual(question);
    expect(emergencyQuestion({ clipModel: null }, [{ requestedModel: SEEDANCE }])).toEqual(question);
    for (const value of [MUSE_VIDEO, SEEDANCE]) {
      const decision = emergencyAnswer(value);
      expect(decision).toEqual({ clipModel: value, seedanceConfirmed: value === SEEDANCE });
      expect(emergencyQuestion({ ...video, ...decision })).toBeNull();
    }
    expect(emergencyAnswer("auto")).toBeNull();
  });

  it.each(["omni_reference", "video_edit"])("bloquea %s antes de llegar al proveedor", async mode => {
    const port = { submitVideo: vi.fn().mockResolvedValue({ jobIds: ["ok"], rejected: [] }) } as unknown as HiggsfieldPort;
    const request = { model: SEEDANCE, mode } as HfVideoRequest;
    for (const row of [[], [{ model: SEEDANCE, confirmed: null }], [{ model: MUSE_VIDEO, confirmed: true }]]) {
      permission.mockResolvedValueOnce(row);
      expect((await submitForVideo(port, 1, 2, request)).jobIds).toEqual([]);
    }
    expect(port.submitVideo).not.toHaveBeenCalled();
    permission.mockResolvedValueOnce([{ model: SEEDANCE, confirmed: true }]);
    expect((await submitForVideo(port, 1, 2, request)).jobIds).toEqual(["ok"]);
    expect(port.submitVideo).toHaveBeenCalledOnce();
  });

  it("el montaje sigue el modelo guardado también después de Topaz", () => {
    const rows = [SEEDANCE, MUSE_VIDEO, MOTION_TRANSFER].map(model => ({ jobId: model, request: { model } }));
    expect(seedanceJobsFromRequests([SEEDANCE, "hd", MOTION_TRANSFER], [
      ...rows, { jobId: "hd", request: { model: "topaz_video", medias: [{ value: MUSE_VIDEO }] } },
    ])).toEqual(new Set([SEEDANCE, "hd"]));
  });
});
