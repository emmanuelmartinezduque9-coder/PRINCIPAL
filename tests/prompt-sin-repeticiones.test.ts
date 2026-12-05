import { describe, expect, it } from "vitest";
import { compactPrompt, videoParams } from "@/connectors/higgsfield/adapter";

describe("texto enviado a Higgsfield sin repeticiones (ReifenGlanz 22, 05/12/2026)", () => {
  it("quita párrafos repetidos y conserva el orden", () => {
    expect(compactPrompt("A\n\nB\n\nA\n\nC\n\nB")).toBe("A\n\nB\n\nC");
  });
  it("se aplica al vídeo de Seedance", () => {
    const params = videoParams({ model: "seedance_2_5", mode: "pro", prompt: "Plan X\n\nShot 1\n\nPlan X", aspectRatio: "9:16", duration: 8, resolution: "1080p", generateAudio: true, bitrateMode: "high", medias: [] } as never);
    expect(params.prompt).toBe("Plan X\n\nShot 1");
  });
});
