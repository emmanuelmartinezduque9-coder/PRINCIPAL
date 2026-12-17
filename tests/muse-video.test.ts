import { describe, expect, it } from "vitest";
import { videoParams } from "@/connectors/higgsfield/adapter";
import type { HfVideoRequest } from "@/connectors/higgsfield";
import {
  CLIP_MODEL_LABEL, CLIP_MODEL_OPTIONS, CLIP_MODELS, DESDE_CERO_CLIP_MODELS, generatesAudio, isClipModelChoice, isWan, MUSE_VIDEO,
  resolveVideoClipModel, sourceProblem, wanDurationSeconds,
} from "@/lib/clip-models";
import { mentionedModels, modelLabel } from "@/lib/comprobacion";
import { requestedModeChange } from "@/server/videos/cambio-modo";
import { modelsNamedIn, requestedModelOf } from "@/server/videos/card-plan";
import { MAX_IMAGE_REFS } from "@/server/videos/manifest";

/** Muse Video 2.0 (Meta), probado a mano el 17/12/2026 con GrummelBall y la referencia de ZoomBall (12 s). */
describe("Muse Video 2.0 en la app", () => {
  it("sale en todos los selectores, también en «desde cero», y se trata como Wan (audio propio)", () => {
    expect(MUSE_VIDEO).toBe("muse_video_2_0");
    expect(CLIP_MODELS).toContain(MUSE_VIDEO);
    expect(CLIP_MODEL_OPTIONS).toContain(MUSE_VIDEO);
    expect(DESDE_CERO_CLIP_MODELS).toContain(MUSE_VIDEO);
    expect(isClipModelChoice(MUSE_VIDEO)).toBe(true);
    expect(CLIP_MODEL_LABEL[MUSE_VIDEO]).toBe("Muse Video 2.0");
    expect(isWan(MUSE_VIDEO)).toBe(true);
    expect(generatesAudio(MUSE_VIDEO)).toBe(true);
    expect(resolveVideoClipModel({ kind: "desde_cero", clipModel: MUSE_VIDEO })).toBe(MUSE_VIDEO);
    expect(resolveVideoClipModel({ kind: "replicar", clipModel: MUSE_VIDEO, segmentDurationMs: 12_000 })).toBe(MUSE_VIDEO);
    expect(MAX_IMAGE_REFS[MUSE_VIDEO]).toBe(19);
  });

  it("duración: el tramo hacia arriba, de 4 a 30 s", () => {
    expect(wanDurationSeconds(11_400, MUSE_VIDEO)).toBe(12);
    expect(wanDurationSeconds(12_000, MUSE_VIDEO)).toBe(12);
    expect(wanDurationSeconds(2_500, MUSE_VIDEO)).toBe(4);
    expect(wanDurationSeconds(44_000, MUSE_VIDEO)).toBe(30);
    expect(sourceProblem(MUSE_VIDEO, 3_000)).toMatch(/Muse Video 2.0 necesita una referencia de 4 a 30 s/);
    expect(sourceProblem(MUSE_VIDEO, 12_000)).toBeNull();
  });

  it("videoParams: los parámetros que Higgsfield aceptó al cotizar (720p, 9:16, generate, sin start_image)", () => {
    const request: HfVideoRequest = {
      model: "muse_video_2_0", prompt: "Make it different.\n\nThe ball rolls.", resolution: "1080p", duration: 12, aspectRatio: "auto",
      generateAudio: true, enableThinking: false,
      medias: [
        { role: "start_image", value: "approved" },
        { role: "image_references", value: "product" },
        { role: "video_references", value: "reference" },
      ],
    };
    expect(videoParams(request)).toEqual({
      model: "muse_video_2_0", mode: "generate", prompt: "Make it different.\n\nThe ball rolls.", resolution: "720p", duration: 12,
      aspect_ratio: "9:16", generate_audio: true, use_unlim: false,
      medias: [
        { role: "image_references", value: "approved" },
        { role: "image_references", value: "product" },
        { role: "video_references", value: "reference" },
      ],
    });
    expect(videoParams(request)).not.toHaveProperty("enable_thinking");
  });

  it("se reconoce cuando el dueño lo pide por escrito, sin confundirlo con Wan ni con Happy Wan", () => {
    expect(requestedModeChange("vuélvelo a generar en modo replicar con Muse Video 2.0")).toEqual({ kind: "replicar", clipModel: MUSE_VIDEO });
    expect(requestedModeChange("hazlo con muse video")).toEqual({ clipModel: MUSE_VIDEO });
    expect([...modelsNamedIn("el cuerpo con Muse Video")]).toEqual([MUSE_VIDEO]);
    expect(requestedModelOf("muse_video_2_0")).toBe(MUSE_VIDEO);
    expect(requestedModelOf("Muse 2.0")).toBe(MUSE_VIDEO);
    expect(requestedModelOf("Happy Wan")).toBe("happy_wan_prime");
    expect(mentionedModels("réplica con Muse Video 2.0")).toEqual([MUSE_VIDEO]);
    expect(modelLabel(MUSE_VIDEO)).toBe("Muse Video 2.0");
  });
});
