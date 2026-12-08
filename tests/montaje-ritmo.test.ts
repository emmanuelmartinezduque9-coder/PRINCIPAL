import { describe, expect, it } from "vitest";
import { changesNothing, ctaInLastTwo, resolveSongRequest, songLabel } from "@/server/videos/cambio-montaje";
import { generatedOpeningMs, replicaTimeline } from "@/server/videos/edits";
import { MIN_SHOT_MS, normalizeShots, referenceTimeline, withoutMicroTakes, type ReferenceTake } from "@/server/videos/tomas";

// Frente «montaje, ritmo y canciones» (auditoría del 08/12/2026). Los datos son los de los vídeos reales que fallaron.

const take = (desdeS: number, hastaS: number, queSeVe = `toma ${desdeS}`): ReferenceTake =>
  ({ desdeS, hastaS, duracionS: Math.round((hastaS - desdeS) * 1000) / 1000, queSeVe, camara: "fija" });

describe("tomas de la referencia de menos de 0,6 s (vídeos 265, 293 y 301)", () => {
  it("una toma de 0,033 s se une a la anterior", () => {
    const out = withoutMicroTakes([take(0, 2.5), take(2.5, 2.533, "parpadeo"), take(2.533, 6)]);
    expect(out.map((t) => [t.desdeS, t.hastaS])).toEqual([[0, 2.533], [2.533, 6]]);
    expect(out[0].queSeVe).toBe("toma 0");
  });

  it("un gancho de 0,33 s se une a la toma siguiente", () => {
    const out = withoutMicroTakes([take(0, 0.33, "gancho"), take(0.33, 3), take(3, 7)]);
    expect(out.map((t) => [t.desdeS, t.hastaS])).toEqual([[0, 3], [3, 7]]);
    expect(out.every((t) => (t.hastaS - t.desdeS) * 1000 >= MIN_SHOT_MS)).toBe(true);
  });

  it("referenceTimeline ya no devuelve tomas cortas aunque el verificador las vea", () => {
    const frames = Array.from({ length: 300 }, (_, i) => Math.round(i * 1000 / 30));
    const out = referenceTimeline([take(0, 2.5), take(2.5, 2.533), take(2.533, 6)], 6000, frames);
    expect(out.length).toBe(2);
    expect(Math.min(...out.map((t) => t.duracionS))).toBeGreaterThanOrEqual(MIN_SHOT_MS / 1000);
  });

  it("con más planos que escenas, la frase se dice una vez y no en cada plano seguido", () => {
    const shots = [{ startS: 0, endS: 3, speech: "Eins, zwei, drei!", speakers: ["mujer"] }, { startS: 3, endS: 6, speech: "Wow!", speakers: ["mujer"] }];
    const out = normalizeShots(shots, 6000, [], [take(0, 1.5), take(1.5, 3), take(3, 4.5), take(4.5, 6)]);
    expect(out.map((s) => s.speech)).toEqual(["Eins, zwei, drei!", "", "Wow!", ""]);
  });
});

// La biblioteca como está: ref interna y nº que él ve no coinciden, y hay títulos repetidos.
const SONGS = [
  { id: 1, number: 2, title: "navideña1" },
  { id: 5, number: 6, title: "Rockin' Around the Christmas Tree" },
  { id: 6, number: 5, title: "navideña3" },
  { id: 7, number: 3, title: "navideña2" },
  { id: 18, number: 20, title: "navideña1" },
  { id: 40, number: 27, title: "navideña2" },
  { id: 69, number: null, title: "efecto" },
];

describe("«la canción navideña 5» es el nº que él ve (vídeo 299)", () => {
  it("se traduce al nº de la app, no a la ref interna", () => {
    expect(resolveSongRequest("pon la canción navideña 5", SONGS)).toEqual({ kind: "song", id: 6 });
    expect(resolveSongRequest("cambia a la canción nº 6", SONGS)).toEqual({ kind: "song", id: 5 });
  });

  it("si el número también es un título, se pregunta cuál", () => {
    const asked = resolveSongRequest("la canción navideña 2", SONGS);
    expect(asked.kind).toBe("question");
    if (asked.kind === "question") expect(asked.question).toMatch(/nº 2 · navideña1.*navideña2/);
  });

  it("un nº que no existe se pregunta; unos segundos no son una canción", () => {
    expect(resolveSongRequest("la canción 99", SONGS)).toMatchObject({ kind: "question" });
    expect(resolveSongRequest("que la canción 2 segundos antes", SONGS)).toEqual({ kind: "none" });
    expect(resolveSongRequest("más grande el rótulo", SONGS)).toEqual({ kind: "none" });
  });

  it("la lista para el modelo lleva el nº que él ve", () => {
    expect(songLabel(SONGS[2])).toBe("nº 5 · navideña3 (ref 6)");
    expect(songLabel(SONGS[6])).toBe("sin nº · efecto (ref 69)");
  });
});

describe("CTA en los dos últimos planos tras un cambio de montaje (vídeos 283, 302 y 303)", () => {
  it("un CTA en el último plano pasa al penúltimo", () => {
    const cues = [{ startS: 0, text: "EISWERK", cta: false, plano: 1 }, { startS: 9, text: "Kommentiere", cta: true, plano: -1 }];
    expect(ctaInLastTwo(cues).map((c) => c.plano)).toEqual([1, -2]);
  });

  it("si él pidió dónde va, o otro rótulo ocupa esos planos, se queda", () => {
    const pedido = [{ startS: 9, text: "Kommentiere", cta: true, plano: -1, posicionPedida: true }];
    expect(ctaInLastTwo(pedido)[0].plano).toBe(-1);
    const ocupado = [{ startS: 7, text: "Nur heute", cta: false, plano: -2 }, { startS: 9, text: "Kommentiere", cta: true, plano: -1 }];
    expect(ctaInLastTwo(ocupado)[1].plano).toBe(-1);
  });
});

describe("un cambio que no cambia nada no se marca aplicado (montaje 567, vídeo 299)", () => {
  const input = { cues: [{ startS: 0, text: "EISWERK", cta: false, source: "referencia", es: "EISWERK" }], texts: { main: "EISWERK", cta: "Kommentiere" } } as unknown as Parameters<typeof changesNothing>[0];
  const same = { cues: [{ startS: 0, text: "EISWERK", cta: false }], texts: { main: "EISWERK", cta: "Kommentiere" }, notApplied: [] } as never;
  it("misma ficha → no cambia nada", () => {
    expect(changesNothing(input, same)).toBe(true);
  });
  it("otra canción u otro texto → sí cambia", () => {
    expect(changesNothing(input, { ...(same as object), songId: 6 } as never)).toBe(false);
    expect(changesNothing(input, { ...(same as object), texts: { main: "EISWERK 😍", cta: "Kommentiere" } } as never)).toBe(false);
  });
});

describe("el gancho de Seedance sustituye su tramo (vídeos 286 y 287)", () => {
  const segments = (endS: number) => [
    { part: "opening", startS: 0, endS, prompt: "Gancho con Seedance 2.5", requirements: ["seedance"] },
    { part: "body", startS: endS, endS: 14.7, prompt: "Resto con Genjutsu" },
  ];

  it("vídeo 287: 2,6 s generados acaban en el corte de 2,567 s", () => {
    expect(generatedOpeningMs({ segments: segments(2.6), scenes: [{ description: "Escena" }], generatedS: 2.6, segmentMs: 14700, cutsMs: [2567, 5100, 9000], replicaLimited: false })).toBe(2567);
  });

  it("vídeo 286: dos escenas (4,5 s) en el corte de 4,467 s", () => {
    expect(generatedOpeningMs({ segments: segments(4.5), scenes: [{ description: "Escena 1" }, { description: "Escena 2" }], generatedS: 4.5, segmentMs: 12000, cutsMs: [4467], replicaLimited: false })).toBe(4467);
  });

  it("con la réplica limitada por la tarjeta, lo generado sigue siendo el resto", () => {
    expect(generatedOpeningMs({ segments: segments(2.6), scenes: [{ description: "Escena" }], generatedS: 2.6, segmentMs: 14700, cutsMs: [2567], replicaLimited: true })).toBeNull();
  });

  it("sin tramo de apertura con Seedance ni escena de gancho, no se toca", () => {
    expect(generatedOpeningMs({ segments: [], scenes: [{ description: "Cierre con el producto" }], generatedS: 3, segmentMs: 14700, cutsMs: [], replicaLimited: false })).toBeNull();
  });
});

describe("la réplica con Wan dura y corta como la referencia (vídeo 304)", () => {
  it("duración y cortes de la referencia, hasta el límite de la tarjeta si lo hay", () => {
    expect(replicaTimeline(13084, [3833, 5167, 6000, 0, 13084], null)).toEqual({ duracionS: 13.084, cortesS: [3.833, 5.167, 6] });
    expect(replicaTimeline(13084, [3833, 5167, 6000], 5)).toEqual({ duracionS: 5, cortesS: [3.833] });
  });
});
