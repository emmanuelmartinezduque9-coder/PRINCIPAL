import { describe, expect, it, vi } from "vitest";
import { refineCuts, referenceTimeline, type SceneScore } from "@/server/videos/tomas";
import { textBandsIn, withoutCardPlan, withoutClipLength, wanClipSeconds, wanTimedAction } from "@/server/videos/desde-cero";
import { wanMethodClips } from "@/server/videos/edits";
import { blurBandsFilter } from "@/server/media/ffmpeg";

// Vídeo 80 de EisWerk (08/12/2026): «desde cero» con Wan y una referencia de 13,075 s que salió de 21,5 s, con el gancho
// cortado antes de coger la caja, cortes en la rejilla de 0,5 s y los rótulos de la referencia copiados en un clip.

// Cambios por fotograma medidos con ffmpeg en la referencia del vídeo 80.
const SCORES: SceneScore[] = [
  { ms: 2000, score: 0.08 }, { ms: 2833, score: 0.096 }, { ms: 3833, score: 0.576 }, { ms: 4375, score: 0.165 },
  { ms: 5167, score: 0.472 }, { ms: 6167, score: 0.286 }, { ms: 7000, score: 0.241 }, { ms: 7042, score: 0.082 },
  { ms: 7583, score: 0.091 }, { ms: 8333, score: 0.216 }, { ms: 9292, score: 0.151 }, { ms: 10625, score: 0.24 },
];

describe("Cortes exactos de la referencia", () => {
  it("cada corte de la verificación va al cambio de plano real más cercano, no a la rejilla de 0,5 s", () => {
    expect(refineCuts([3833, 5167, 6000, 6500, 8000, 9000, 10500], SCORES, 13075)).toEqual([3833, 5167, 6167, 7000, 8333, 9292, 10625]);
  });
  it("sin cambio claro cerca, el corte se queda donde lo puso la verificación", () => {
    expect(refineCuts([1500], SCORES, 13075)).toEqual([1500]);
  });
  it("las tomas salen con los segundos reales y sus franjas de rótulos", () => {
    const grid = [0, 3833, 5167, 6000, 6500, 8000, 9000, 10500];
    const takes = grid.map((ms, i) => ({ desdeS: ms / 1000, hastaS: (grid[i + 1] ?? 13075) / 1000, duracionS: 1, queSeVe: `toma ${i + 1}`, camara: "c", rotulos: i === 6 ? [{ top: 0.19, bottom: 0.29 }] : [] }));
    const timeline = referenceTimeline(takes, 13075, Array.from({ length: 27 }, (_, i) => i * 500), SCORES);
    expect(timeline.map((t) => Math.round(t.duracionS * 1000))).toEqual([3833, 1334, 1000, 833, 1333, 959, 1333, 2450]);
    expect(timeline.map((t) => t.queSeVe)).toEqual(grid.map((_, i) => `toma ${i + 1}`));
    expect(timeline[6].rotulos).toEqual([{ top: 0.19, bottom: 0.29 }]);
    expect(timeline[0].rotulos).toBeUndefined();
  });
  it("sin medidas de ffmpeg sigue como antes (rejilla de fotogramas)", () => {
    const takes = [{ desdeS: 0, hastaS: 1.2, duracionS: 1.2, queSeVe: "a", camara: "c" }, { desdeS: 1.2, hastaS: 3, duracionS: 1.8, queSeVe: "b", camara: "c" }];
    expect(referenceTimeline(takes, 3000, [0, 500, 1000, 1500, 2000, 2500]).map((t) => t.desdeS)).toEqual([0, 1]);
  });
});

describe("Una sola duración para Wan", () => {
  it("el prompt dice la misma duración que se pide y la acción dura lo que su toma", () => {
    const clip = wanClipSeconds(3833);
    expect(clip).toBe(5);
    const text = wanTimedAction("She grabs a box.", 3.833, clip, true);
    expect(text).toContain("This clip lasts 5.0 s");
    expect(text).toContain("0–3.8 s:");
    expect(text).not.toMatch(/In this scene \(/);
  });
  it("se quitan del desglose otras duraciones de clip y rellenos", () => {
    expect(withoutClipLength("Cream pours into the base. The clip lasts 4 s; the visible action happens within the first 0.5 s and the rest continues the same steady pour. Nobody speaks.")).toBe("Cream pours into the base. Nobody speaks.");
  });
  it("cada clip lleva solo su toma: el plan con todas las tomas de los desgloses antiguos se quita", () => {
    expect(withoutCardPlan("Pour the cream.\nThis scene only, local action window 0–0.5 s.\n\nPLAN DE LA TARJETA — ÓRDENES OBLIGATORIAS (clip). 1. mismas 8 tomas\nSegment S1, 0–3.833s: …")).toBe("Pour the cream.\nThis scene only, local action window 0–0.5 s.");
  });
});

describe("Sin rótulos de la referencia en lo que recibe Wan", () => {
  const takes = [
    { desdeS: 8.333, hastaS: 9.292, duracionS: 0.959, queSeVe: "pepitas", camara: "c" },
    { desdeS: 9.292, hastaS: 10.625, duracionS: 1.333, queSeVe: "chocolate", camara: "c", rotulos: [{ top: 0.19, bottom: 0.29 }] },
  ];
  it("las franjas de las tomas que toca el tramo", () => {
    expect(textBandsIn(takes, { startMs: 9292, endMs: 10625 })).toEqual([{ top: 0.19, bottom: 0.29 }]);
    expect(textBandsIn(takes, { startMs: 8333, endMs: 9292 })).toEqual([]);
    expect(textBandsIn(undefined, { startMs: 0, endMs: 1000 })).toEqual([]);
  });
  it("el filtro difumina cada franja con margen y deja la salida pedida", () => {
    const filter = blurBandsFilter("vraw", "v", [{ top: 0.19, bottom: 0.29 }, { top: 0.8, bottom: 0.9 }]);
    expect(filter.startsWith("[vraw]split=2")).toBe(true);
    expect(filter).toContain("boxblur=");
    expect(filter).toContain("crop=iw:trunc(ih*0.1400/2)*2:0:trunc(ih*0.1700/2)*2");
    expect(filter.endsWith("[v]")).toBe(true);
  });
});

describe("El montaje recibe la duración de cada toma", () => {
  it("con referencia, cada clip lleva lo que dura su toma (y la suma si cubre varias)", async () => {
    const find = vi.fn(async (i: number) => ({ jobId: `job-${i}`, url: `https://x/${i}.mp4` }));
    const clips = await wanMethodClips([{ index: 0, durationMs: 3833 }, { index: 1, durationMs: 1334 }, { index: 2, sourceIndex: 1, durationMs: 1000 }], find, { referenceTakes: true });
    expect(clips.map((c) => [c.role, c.durationMs])).toEqual([["hook", 3833], ["body", 2334]]);
  });
  it("sin referencia, el método aprobado del 07/12 sigue igual (sin duraciones)", async () => {
    const find = vi.fn(async (i: number) => ({ jobId: `job-${i}`, url: `https://x/${i}.mp4` }));
    const clips = await wanMethodClips([{ index: 0, durationMs: 3833 }, { index: 1, durationMs: 1334 }], find);
    expect(clips.some((c) => "durationMs" in c)).toBe(false);
  });
});
