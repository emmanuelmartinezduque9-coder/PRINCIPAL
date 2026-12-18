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
import { analysisInstructions, MUSE_CHANGES_PER_SHOT } from "@/server/videos/analysis";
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

  it("el desglose de una réplica con Muse pide cambios concretos en cada toma; con Wan, no", () => {
    const brief = (clipModel: string, kind = "replicar") => ({ kind, clipModel, avatarMode: "automatico", hookSeconds: null, adaptation: null, note: null, answers: null, changes: null, productNotes: null }) as unknown as Parameters<typeof analysisInstructions>[0];
    expect(analysisInstructions(brief(MUSE_VIDEO))).toContain(MUSE_CHANGES_PER_SHOT);
    expect(analysisInstructions(brief("wan3_0_prime"))).not.toContain(MUSE_CHANGES_PER_SHOT);
    expect(analysisInstructions(brief(MUSE_VIDEO, "adaptacion_concepto"))).not.toContain(MUSE_CHANGES_PER_SHOT);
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

describe("«Traducción» con voz propia (Emmanuel, 18/12/2026)", () => {
  it("Muse sale traducido salvo que él la apague; Genjutsu solo si la marca", async () => {
    const { translationOn } = await import("@/lib/clip-models");
    expect([translationOn(MUSE_VIDEO, undefined), translationOn(MUSE_VIDEO, null), translationOn(MUSE_VIDEO, true), translationOn(MUSE_VIDEO, false)]).toEqual([true, true, true, false]);
    expect([translationOn("hf_mult_motion_control", undefined), translationOn("hf_mult_motion_control", true)]).toEqual([false, true]);
  });
  it("apagarla cambia el encargo del desglose y encenderla lo deja como siempre", async () => {
    const { briefOf, analysisStaleness } = await import("@/server/videos/brief");
    const video = { kind: "replicar", avatarMode: "automatico", note: null, adaptation: null, hookSeconds: null, productNotes: null, answers: null, clipModel: MUSE_VIDEO, segmentDurationMs: 9000, referenceMediaId: "a" };
    expect(briefOf({ ...video, dubDialogue: true })).toEqual(briefOf(video));
    expect(briefOf({ ...video, dubDialogue: false }).originalDialogue).toBe(true);
    expect(analysisStaleness({ ...video, result: {} }, { ...video, dubDialogue: null })).toBeNull();
    expect(analysisStaleness({ ...video, result: {} }, { ...video, dubDialogue: false })).toBe("brief");
    expect(analysisStaleness({ ...video, result: { originalDialogue: true } }, { ...video, dubDialogue: false })).toBeNull();
    expect(analysisStaleness({ ...briefOf({ ...video, dubDialogue: false }), referenceMediaId: "a" }, { ...video, dubDialogue: false })).toBeNull();
  });
});
