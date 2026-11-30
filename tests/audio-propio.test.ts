import { describe, expect, it } from "vitest";
import { describeOwnAudio, ownAudioPlan, ownAudioWindows } from "@/server/videos/audio-propio";
import { CLIP_MODEL_HINT } from "@/lib/clip-models";

/** El sonido de los clips de Seedance en el montaje (orden de Emmanuel, 30/11/2026). */
describe("qué clips llevan su propio sonido y cómo", () => {
  const seedance = new Set(["sd-gancho", "sd-resto"]);
  const clips = [
    { role: "hook", jobId: "sd-gancho", path: "/c/clip-0.mp4" },
    { role: "body", jobId: "sd-resto", path: "/c/clip-1.mp4" },
    { role: "body", jobId: "sd-resto", path: "/c/clip-1.mp4" }, // otra escena del mismo clip
    { role: "body", jobId: "genjutsu", path: "/c/clip-3.mp4" },
  ];

  it("con el audio de la referencia: las escenas que Seedance se inventa llevan su sonido; la réplica sincronizada no", () => {
    expect(ownAudioPlan(clips, seedance, { song: false, referenceAudio: true, kind: "replicar" })).toEqual({ paths: ["/c/clip-1.mp4"], mode: "sustituir" });
  });

  it("con canción elegida, todos los de Seedance van debajo de la canción", () => {
    expect(ownAudioPlan(clips, seedance, { song: true, referenceAudio: false, kind: "replicar" })).toEqual({ paths: ["/c/clip-0.mp4", "/c/clip-1.mp4"], mode: "debajo" });
  });

  it("sin canción ni audio de la referencia (montaje mudo): el sonido de todos los de Seedance", () => {
    expect(ownAudioPlan(clips, seedance, { song: false, referenceAudio: false, kind: "replicar" })?.mode).toBe("sustituir");
  });

  it("Genjutsu y «Desde cero» no pasan por aquí", () => {
    expect(ownAudioPlan([clips[3]], seedance, { song: false, referenceAudio: true, kind: "replicar" })).toBeNull();
    expect(ownAudioPlan(clips, seedance, { song: true, referenceAudio: false, kind: "desde_cero" })).toBeNull();
  });

  it("las notas dicen qué se hizo en cada tramo y la comprobación del doblaje se salta esos tramos", () => {
    const r = { ok: true, cambiado: true, tramos: [
      { clip: "clip-1.mp4", desde: 4, hasta: 7.5, puesto: true, clip_db: -22.1, cancion_db: -16.3, ganancia_db: -2.2, salida_db: -15.9 },
      { clip: "clip-1.mp4", desde: 7.5, hasta: 9, puesto: false, motivo: "el clip no trae sonido (generado sin audio)" },
    ] };
    expect(describeOwnAudio(r, "debajo")).toBe("4–7.5 s: bajo la canción (-2.2 dB; canción -16.3 dB, clip -22.1 dB), suena a -15.9 dB · 7.5–9 s: se queda como estaba (el clip no trae sonido (generado sin audio))");
    expect(ownAudioWindows(r)).toEqual([[4, 7.5]]);
    expect(ownAudioWindows(null)).toEqual([]);
  });

  it("el selector de modelos ya no dice que Seedance va sin audio", () => {
    expect(CLIP_MODEL_HINT.seedance_2_5).not.toContain("sin audio");
  });
});
