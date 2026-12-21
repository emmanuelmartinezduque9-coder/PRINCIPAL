import { expect, it, vi } from "vitest";
import { videoParams } from "@/connectors/higgsfield/adapter";
import type { HfSeedanceRequest, HiggsfieldPort } from "@/connectors/higgsfield/port";
import {
  CLIP_MODEL_OPTIONS, CLIP_MODEL_LABEL, DEFAULT_CLIP_MODEL_CHOICE, DESDE_CERO_CLIP_MODELS,
  emergencyQuestion, resolveVideoClipModel, SEEDANCE, SEEDANCE_26,
} from "@/lib/clip-models";
import { seedanceJobsFromRequests } from "@/server/videos/audio-propio";
import { modelsNamedIn } from "@/server/videos/card-plan";
import { submitForVideo } from "@/server/videos/seedance";

const clip: HfSeedanceRequest = {
  model: SEEDANCE_26, mode: "omni_reference", prompt: "Escena", aspectRatio: "9:16",
  duration: 6, resolution: "480p", generateAudio: true, bitrateMode: "high",
  medias: [{ role: "start_image", value: "aprobada" }],
};

it("ofrece 2.6 también desde cero y mantiene Muse por defecto", () => {
  expect(CLIP_MODEL_OPTIONS).toContain("seedance_2_6");
  expect(CLIP_MODEL_LABEL[SEEDANCE_26]).toBe("Seedance 2.6");
  expect(DESDE_CERO_CLIP_MODELS).toContain(SEEDANCE_26);
  expect(resolveVideoClipModel({ kind: "desde_cero", clipModel: SEEDANCE_26 })).toBe(SEEDANCE_26);
  expect(DEFAULT_CLIP_MODEL_CHOICE).toBe("muse_video_2_0");
  expect(resolveVideoClipModel({})).toBe("muse_video_2_0");
});

it("envía la misma petición que 2.5 sin 480p ni borrador", () => {
  const params = videoParams(clip);
  expect(params).toEqual({ ...videoParams({ ...clip, model: SEEDANCE, resolution: "720p" }), model: "seedance_2_6" });
  expect(params.resolution).toBe("720p");
  expect(params).not.toHaveProperty("draft");
  expect(params).not.toHaveProperty("draft_job_id");
  expect(videoParams({ ...clip, resolution: "1080p" }).resolution).toBe("1080p");
});

it("solo 2.5 requiere confirmación por vídeo", async () => {
  expect(emergencyQuestion({ clipModel: SEEDANCE })).toMatchObject({ key: "sys:seedance" });
  expect(emergencyQuestion({ clipModel: SEEDANCE_26, note: "Usa Seedance 2.6" }, [{ requestedModel: SEEDANCE_26 }])).toBeNull();
  expect(emergencyQuestion({ clipModel: SEEDANCE_26, note: "Usa Seedance" })).toBeNull();
  expect(emergencyQuestion({ clipModel: SEEDANCE_26, note: "Gancho con Seedance 2.5" })).not.toBeNull();
  expect(modelsNamedIn("Usa Seedance 2.6")).toEqual(new Set([SEEDANCE_26]));
  const submitVideo = vi.fn().mockResolvedValue({ jobIds: ["clip"], rejected: [] });
  await submitForVideo({ submitVideo } as unknown as HiggsfieldPort, 1, 2, { ...clip, resolution: "720p" });
  expect(submitVideo).toHaveBeenCalledOnce();
});

it("conserva el audio tras Topaz", () => {
  expect(seedanceJobsFromRequests(["hd"], [
    { jobId: "base", request: clip },
    { jobId: "hd", request: { model: "topaz_video", medias: [{ value: "base" }] } },
  ])).toEqual(new Set(["hd"]));
});
