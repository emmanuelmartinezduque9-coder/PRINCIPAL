import { describe, expect, it } from "vitest";
import { SEEDANCE } from "@/lib/clip-models";
import { briefOf, checkKindInput, isVideoKind } from "@/server/videos/brief";
import { desdeCeroInstructions, desdeCeroSchema, resolvePlaceholders, shotKind, parseShotKind, toAnalysis } from "@/server/videos/desde-cero";
import { MARKETS } from "@/server/videos/localization";
import { PHONE_LOOK, withPinterestRoles } from "@/server/videos/pinterest";
import type { ManifestItem } from "@/server/videos/manifest";
import { normalizeShots, shotClipSeconds, shotsOf } from "@/server/videos/tomas";

/**
 * «Desde cero» (orden de Emmanuel, 28/11/2026): la idea del dueño, toma a toma, sobre el ritmo de la referencia; una
 * imagen, un clip de Seedance 2.5 y un Topaz por toma, empalmados en el montaje.
 */

const baseVideo = {
  kind: "desde_cero",
  avatarMode: "automatico",
  note: null,
  adaptation: "Dos ciclistas en una tienda de bicis quitan la manta.",
  hookSeconds: 4,
  productNotes: null,
  answers: null,
  clipModel: "hf_mult_motion_control",
  segmentDurationMs: 12_000,
};

const shot = (startS: number, extra: Record<string, unknown> = {}) => ({
  startS,
  endS: startS + 1,
  description: `toma ${startS}`,
  place: "bike shop in Germany",
  action: "acción",
  keepObjects: [],
  peopleIds: [] as string[],
  productVisible: true,
  packagingVisible: false,
  workingVisible: false,
  search: "tienda de bicicletas en Alemania",
  imagePrompt: "Photo of {ARTICLE}.",
  videoPrompt: "{START} then the hand lifts {ARTICLE}.",
  speech: "",
  speakers: [] as string[],
  ...extra,
});

describe("Desde cero: el tipo", () => {
  it("es un tipo de vídeo, usa «Tu idea» (adaptation) y siempre Seedance 2.5", () => {
    expect(isVideoKind("desde_cero")).toBe(true);
    const brief = briefOf(baseVideo);
    expect(brief.adaptation).toBe(baseVideo.adaptation);
    expect(brief.clipModel).toBe(SEEDANCE);
    expect(checkKindInput({ kind: "desde_cero", adaptation: "Mi idea" })).toEqual({ kind: "desde_cero", adaptation: "Mi idea" });
  });
});

describe("Desde cero: las tomas", () => {
  it("cubren el vídeo entero sin huecos y caen en los cortes de la referencia", () => {
    const shots = normalizeShots([shot(0.3), shot(2.1), shot(5.9), shot(9.2)], 12_000, [2_000, 6_000, 9_000]);
    expect(shots.map((s) => [s.startS, s.endS])).toEqual([[0, 2], [2, 6], [6, 9], [9, 12]]);
  });

  it("junta con la anterior una toma demasiado corta", () => {
    const shots = normalizeShots([shot(0), shot(3), shot(3.2)], 6_000);
    expect(shots.map((s) => [s.startS, s.endS])).toEqual([[0, 3], [3, 6]]);
  });

  it("pide a Seedance al menos 4 s y nunca menos de lo que dura la toma", () => {
    expect(shotClipSeconds(1_200)).toBe(4);
    expect(shotClipSeconds(4_400)).toBe(5);
    expect(shotClipSeconds(40_000)).toBe(15);
  });

  it("los tipos de generación de cada toma", () => {
    expect(shotKind("frame", 0)).toBe("frame");
    expect(shotKind("clip", 3)).toBe("clip:3");
    expect(parseShotKind("upscale:2")).toEqual({ base: "upscale", index: 2 });
  });
});

describe("Desde cero: el desglose", () => {
  const answer = desdeCeroSchema.parse({
    conceptLogic: "La revelación con la manta engancha.",
    shots: [
      shot(0, { peopleIds: ["p1", "p2"], packagingVisible: true, speech: "Eins, zwei, drei – mal sehen, wie es aussieht!", speakers: ["p1", "p2", "nadie"] }),
      shot(3, { peopleIds: [] }),
      shot(6, { peopleIds: ["p1"], workingVisible: true }),
    ],
    people: [
      { id: "p1", gender: "hombre", approxAge: 30, notes: "ciclista atlético con ropa de ciclismo" },
      { id: "p2", gender: "mujer", approxAge: 28, notes: "ciclista atlética con ropa de ciclismo" },
    ],
    angleAudience: null,
    localization: [],
    editTexts: { main: "Endlich sichtbar 🚴", cta: "Kommentiere „ReifenGlanz“, wenn du auch eine willst! 🔥" },
  });

  it("se guarda con la forma de siempre: tomas en places, la primera en los prompts y las personas con sus tomas", () => {
    const analysis = toAnalysis(answer, 9_000, [3_000, 6_000]);
    expect(analysis.places).toHaveLength(3);
    expect(analysis.imagePrompt).toBe(analysis.places![0].imagePrompt);
    expect(analysis.frameUse).toBe("start_image");
    expect(analysis.people!.map((p) => [p.id, p.opening, p.appearances.map((a) => a.shot)])).toEqual([
      ["p1", true, [1, 3]],
      ["p2", true, [1]],
    ]);
    expect(analysis.risks).toEqual([]);
    // La frase va ya en el idioma del anuncio, con quién la dice (solo personas que existen).
    expect((analysis.places![0] as { speech?: string; speakers?: string[] }).speech).toBe("Eins, zwei, drei – mal sehen, wie es aussieht!");
    expect((analysis.places![0] as { speakers?: string[] }).speakers).toEqual(["p1", "p2"]);
    expect(analysis.questions).toEqual([]);
    expect(shotsOf(analysis as unknown as Record<string, unknown>, 9_000)).toHaveLength(3);
  });

  it("las instrucciones: la idea manda tal cual, la referencia solo da el ritmo y las personas son reales", () => {
    const text = desdeCeroInstructions(briefOf(baseVideo), MARKETS.DE);
    expect(text).toContain("se cumple TAL CUAL");
    expect(text).toContain("solo aporta el ritmo y la edición");
    expect(text).toContain("nunca una cara inventada");
    expect(text).toContain("{PERSON:<id>}");
    expect(text).not.toMatch(/Higgsfield|créditos/);
    expect(text).toContain("TRADUCIDO al idioma del anuncio");
    expect(text).toContain("iPhone 17 Pro Max");
  });
});

describe("Desde cero: los marcadores", () => {
  const manifest = [
    { index: 1, tag: "image 1", source: { kind: "avatar", avatarId: 4 }, role: "avatar", person: { id: "p1" } },
    { index: 2, tag: "image 2", source: { kind: "photo", photoId: 9 }, role: "articulo" },
    { index: 3, tag: "image 3", source: { kind: "photo", photoId: 10 }, role: "articulo" },
    { index: 4, tag: "image 4", source: { kind: "pinterest", sha256: "abc" }, role: "pinterest" },
  ] as unknown as ManifestItem[];
  const people = new Map([["p1", "image 1"]]);

  it("se cambian por la etiqueta real de cada foto", () => {
    const text = resolvePlaceholders("{PERSON:p1} holds {ARTICLE}. All views: {ARTICLES}. The shop comes from {PLACE}.", manifest, people);
    expect(text).toBe("image 1 holds image 2. All views: image 2 and image 3. The shop comes from image 4.");
  });

  it("una frase con un marcador sin foto se quita entera (nunca «image ?»)", () => {
    const text = resolvePlaceholders("{PERSON:p1} holds {ARTICLE}. The box {PACKAGING} sits on the counter. {PERSON:p9} waves.", manifest, people);
    expect(text).toBe("image 1 holds image 2.");
  });
});

describe("Desde cero: tomas largas", () => {
  it("una toma de más de 15 s se parte para que el empalme dure lo mismo que la referencia", () => {
    const shots = normalizeShots([shot(0), shot(20)], 30_000);
    expect(shots.map((s) => [s.startS, s.endS])).toEqual([[0, 10], [10, 20], [20, 30]]);
    expect(shots.every((s) => (s.endS - s.startS) * 1000 <= 15_000)).toBe(true);
  });
});

describe("Imagen con aspecto de iPhone 17 Pro Max (29/11/2026)", () => {
  it("toda imagen con fotos de Pinterest pide colores fieles, balance neutro y el sitio de la foto", () => {
    const manifest = [{ index: 1, tag: "image 1", source: { kind: "reference_frame" }, role: "composicion" }, { index: 2, tag: "image 2", source: { kind: "pinterest", sha256: "a" }, role: "pinterest" }] as unknown as ManifestItem[];
    const text = withPinterestRoles("Base prompt.", manifest);
    expect(text).toContain(PHONE_LOOK);
    expect(text).toContain("The place IS the place in image 2");
    expect(PHONE_LOOK).toMatch(/neutral white balance/);
    expect(PHONE_LOOK).toMatch(/no yellow/);
  });
});

describe("Desde cero: UNA sola imagen por vídeo (orden de Emmanuel, 29/11/2026)", () => {
  it("todas las tomas cuelgan de la imagen de apertura aprobada; ninguna tiene imagen propia", async () => {
    const { shotVideo } = await import("@/server/videos/desde-cero");
    const video = { id: 1, kind: "desde_cero", approvedFrameResultId: 77, approvedClipResultId: null, tramoApprovals: { "frame:2": 99 } } as unknown as Parameters<typeof shotVideo>[0];
    const shots = normalizeShots([shot(0), shot(3), shot(6)].map((s) => ({ ...s, ownerEnvironment: false })), 9_000);
    expect([0, 1, 2].map((i) => shotVideo(video, shots, i).approvedFrameResultId)).toEqual([77, 77, 77]);
  });

  it("el desglose escribe un solo prompt de imagen y describe las demás tomas en su clip", () => {
    const text = desdeCeroInstructions(briefOf(baseVideo), MARKETS.DE);
    expect(text).toContain("SOLO en la primera toma");
    expect(text).toContain("NO tienen imagen propia");
  });
});

describe("Solo gancho con el resto generado (orden de Emmanuel, 29/11/2026, vídeo 125)", () => {
  const body = (durationS: number, description: string) => ({
    durationS, description, place: "German country road at night", action: "rueda", keepObjects: [], peopleIds: [],
    productVisible: true, packagingVisible: false, workingVisible: true, search: "carretera alemana de noche", videoPrompt: "{ARTICLE} glows.",
  });

  it("el gancho es la toma 0 y el cuerpo va detrás, cada toma con su duración", async () => {
    const { bodyShotsOf, multiShotsOf } = await import("@/server/videos/tomas");
    const result = { generatedBody: [body(3, "saca de la caja"), body(3, "la pone en la bici"), body(2.5, "amarillo"), body(2.5, "azul"), body(2.5, "rojo")] };
    const shots = bodyShotsOf(result, 4_000)!;
    expect(shots).toHaveLength(6);
    expect(shots.map((s) => [s.startS, s.endS])).toEqual([[0, 4], [4, 7], [7, 10], [10, 12.5], [12.5, 15], [15, 17.5]]);
    expect(shots[3].description).toBe("amarillo");
    expect(multiShotsOf("solo_gancho", result, 4_000)).toHaveLength(6);
    expect(multiShotsOf("solo_gancho", { generatedBody: null }, 4_000)).toBeNull();
    // Desde el 29/11/2026 (vídeos 143 y 144) una réplica o adaptación también puede llevar el resto generado.
    expect(multiShotsOf("replicar", result, 4_000)).toHaveLength(6);
    expect(multiShotsOf("replicar", {}, 4_000)).toBeNull();
  });

  it("el desglose de un «Solo gancho» sabe cuándo generar el cuerpo y cumplirlo tal cual", async () => {
    const { analysisInstructions, GENERATED_BODY } = await import("@/server/videos/analysis");
    const text = analysisInstructions(briefOf({ ...baseVideo, kind: "solo_gancho", adaptation: null, clipModel: "hf_mult_motion_control", segmentDurationMs: 4_000 }));
    expect(text).toContain(GENERATED_BODY);
    expect(GENERATED_BODY).toContain("amarillo, luego azul y luego rojo");
    expect(GENERATED_BODY).toContain("NO tienen imagen propia");
    expect(analysisInstructions(briefOf({ ...baseVideo, kind: "replicar", adaptation: null }))).toContain(GENERATED_BODY);
  });
});

describe("Plan de producción: «los N primeros clips» se calcula con los cortes (vídeo 144, 29/11/2026)", () => {
  it("lee cuántos planos del principio se replican", async () => {
    const { firstPlanesOf } = await import("@/server/videos/analysis");
    expect(firstPlanesOf("replica los dos primeros clips con gentjutsu motion transfer")).toBe(2);
    expect(firstPlanesOf("replica los 3 primeros planos")).toBe(3);
    expect(firstPlanesOf("replica las primeras dos tomas")).toBe(2);
    expect(firstPlanesOf("replica el primer clip con Genjutsu")).toBe(1);
    expect(firstPlanesOf("replica el vídeo entero")).toBeNull();
  });

  it("la adaptación de concepto también puede llevar el resto generado", async () => {
    const { analysisInstructions, GENERATED_BODY } = await import("@/server/videos/analysis");
    expect(analysisInstructions(briefOf({ ...baseVideo, kind: "adaptacion_concepto", clipModel: "hf_mult_motion_control" }))).toContain(GENERATED_BODY);
    expect(GENERATED_BODY).toContain("replica los dos primeros clips con Genjutsu");
  });
});
