import { describe, expect, it } from "vitest";
import { SEEDANCE } from "@/lib/clip-models";
import { briefOf, checkKindInput, isVideoKind } from "@/server/videos/brief";
import { desdeCeroInstructions, desdeCeroSchema, resolvePlaceholders, shotKind, parseShotKind, toAnalysis, shotOpeningReference, shotClipContract } from "@/server/videos/desde-cero";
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
  it("es un tipo de vídeo, usa «Tu idea» (adaptation) y Muse por defecto", () => {
    expect(isVideoKind("desde_cero")).toBe(true);
    const brief = briefOf(baseVideo);
    expect(brief.adaptation).toBe(baseVideo.adaptation);
    expect(brief.clipModel).toBe("muse_video_2_0");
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

describe("Desde cero: apertura antigua y escenas explícitas (05/12/2026)", () => {
  it("todas las tomas cuelgan de la imagen de apertura aprobada; ninguna tiene imagen propia", async () => {
    const { shotVideo } = await import("@/server/videos/desde-cero");
    const video = { id: 1, kind: "desde_cero", approvedFrameResultId: 77, approvedClipResultId: null, tramoApprovals: { "frame:2": 99 } } as unknown as Parameters<typeof shotVideo>[0];
    const shots = normalizeShots([shot(0), shot(3), shot(6)].map((s) => ({ ...s, ownerEnvironment: false })), 9_000);
    expect([0, 1, 2].map((i) => shotVideo(video, shots, i).approvedFrameResultId)).toEqual([77, 77, 77]);
  });

  it("el desglose escribe un prompt de imagen por escena y un prompt de clip por toma", () => {
    const text = desdeCeroInstructions(briefOf(baseVideo), MARKETS.DE);
    expect(text).toContain("SOLO en la primera toma");
    expect(text).toContain("una imagen por escenario");
    expect(text).toContain("sitio: OBLIGATORIO por toma");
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
    // Un clip por modelo y vídeo (29/11/2026): el gancho y UN clip de Seedance con las cinco escenas dentro.
    expect(shots).toHaveLength(2);
    expect(shots.map((s) => [s.startS, s.endS])).toEqual([[0, 4], [4, 17.5]]);
    expect(shots[1].scenes!.map((s) => [s.startS, s.endS])).toEqual([[0, 3], [3, 6], [6, 8.5], [8.5, 11], [11, 13.5]]);
    expect(shots[1].scenes![2].description).toBe("amarillo");
    expect(multiShotsOf("solo_gancho", result, 4_000)).toHaveLength(2);
    expect(multiShotsOf("solo_gancho", { generatedBody: null }, 4_000)).toBeNull();
    // Desde el 29/11/2026 (vídeos 143 y 144) una réplica o adaptación también puede llevar el resto generado.
    expect(multiShotsOf("replicar", result, 4_000)).toHaveLength(2);
    expect(multiShotsOf("replicar", {}, 4_000)).toBeNull();
  });

  it("el desglose de un «Solo gancho» sabe cuándo generar el cuerpo y cumplirlo tal cual", async () => {
    const { analysisInstructions, GENERATED_BODY } = await import("@/server/videos/analysis");
    const text = analysisInstructions(briefOf({ ...baseVideo, kind: "solo_gancho", adaptation: null, clipModel: "hf_mult_motion_control", segmentDurationMs: 4_000 }));
    expect(text).toContain(GENERATED_BODY);
    expect(GENERATED_BODY).toContain("amarillo, luego azul y luego rojo");
    expect(GENERATED_BODY).toContain("UN SOLO clip de Muse Video 2.0 por defecto con varias escenas dentro");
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

describe("La tarjeta es sagrada (Emmanuel, 29/11/2026): réplica recortada, sitio nombrado y tomas de Seedance con sus reglas", () => {
  const nota144 = "replica los dos primeros clips con gentjutsu motion transfer, El resto lo coincida en 2.5 para que se vea la utilidad, pero de mi producto. Luego, después de replicar los dos primeros clips con Genjutsu Motion Transfer, coincidan en 2.5. Quiero que hagas poniendo el producto en la bicicleta y mostrando como al hombre pasando por el mismo lugar por el que casi tiene el accidente con el camión, pero esta vez con el producto puesto y mostrando que el camión ya pasa por el lado de él, pero sin atravesarse en el camino del ciclista, ya que lo nota por el producto que tiene puesto. Luego, después de esa primera toma, después de haber puesto el producto en la bicicleta, quiero que hagas otras dos más mostrando ya el producto de lado, mostrando cómo alumbran las ruedas bien. La primera toma que las ruedas estén de color azul y la última de color amarillo.";
  const cuts144 = { cutsMs: [3375, 4667, 5458, 6250, 11417], segmentDurationMs: 13075 };

  it("(a) «los dos primeros clips» y «solo el primer clip» recortan la referencia en su corte antes de pedir nada", async () => {
    const { normalizeReplicaLimit } = await import("@/server/videos/analysis");
    const brief = (text: string) => ({ note: null, adaptation: text, productNotes: null, answers: null });
    type A = Parameters<typeof normalizeReplicaLimit>[0];
    // Aunque el desglose no marque nada (o marque el vídeo entero), manda la tarjeta.
    expect(normalizeReplicaLimit({} as A, cuts144, brief(nota144)).replicarHastaS).toBe(4.667);
    expect(normalizeReplicaLimit({ replicarHastaS: 13.075 } as A, cuts144, brief(nota144)).replicarHastaS).toBe(4.667);
    expect(normalizeReplicaLimit({} as A, cuts144, brief("Replica solo el primer clip y el resto hazlo con Seedance 2.5")).replicarHastaS).toBe(3.375);
    expect(normalizeReplicaLimit({} as A, cuts144, brief("Replica hasta el clip 3")).replicarHastaS).toBe(5.458);
    // Sin orden de alcance se replica entero, como antes.
    expect(normalizeReplicaLimit({} as A, cuts144, brief("Replica el vídeo con mi producto")).replicarHastaS).toBeUndefined();
  });

  it("(b) la tienda o el sitio que nombra la tarjeta se respeta tal cual en las tomas generadas", async () => {
    const { GENERATED_BODY } = await import("@/server/videos/analysis");
    expect(GENERATED_BODY).toContain("esa escena pasa EXACTAMENTE ahí, con su nombre");
    const { placeOf } = await import("@/server/videos/tramos");
    const { BODY_TRAMO_BASE, pinterestTramoOf } = await import("@/server/videos/tomas");
    const result = { replicarHastaS: 4.667, generatedBody: [{ durationS: 4, description: "en el Lidl", place: "inside a Lidl store in Germany", action: "compra", keepObjects: [], peopleIds: [], productVisible: true, packagingVisible: false, workingVisible: false, search: "interior de un Lidl en Alemania", videoPrompt: "x" }] };
    const place = placeOf(result, 13_075, pinterestTramoOf("adaptacion_concepto", 1), "adaptacion_concepto")!;
    expect(pinterestTramoOf("adaptacion_concepto", 1)).toBe(BODY_TRAMO_BASE + 1);
    expect(place.place).toContain("Lidl");
    expect(place.startMs).toBe(4_667);
  });

  it("(c) las tomas de Seedance se escriben con la regla de Seedance aunque la réplica vaya con Genjutsu, y con aspecto de iPhone", async () => {
    const { analysisRuleSlugs, GENERATED_BODY } = await import("@/server/videos/analysis");
    expect(analysisRuleSlugs("adaptacion_concepto", "hf_mult_motion_control")).toEqual(expect.arrayContaining(["video-seedance", "video-genjutsu", "imagen-nano-banana", "localizacion-por-pais"]));
    expect(analysisRuleSlugs("replicar", "hf_mult_motion_control")).toContain("video-seedance");
    expect(GENERATED_BODY).toContain("regla «Vídeo con Seedance 2.5»");
    expect(GENERATED_BODY).toContain("personas reales del país del producto");
    const { VIDEO_PHONE_LOOK } = await import("@/server/videos/desde-cero");
    expect(VIDEO_PHONE_LOOK).toContain("iPhone 17 Pro Max");
  });
});


describe("Desde cero sin referencia", () => {
  it("solo el estado explícito libera la referencia; una subida pendiente no lo hace", async () => {
    const { referenceReady, withoutReference } = await import("@/server/videos/reference-state");
    expect(referenceReady({ kind: "desde_cero", referenceStatus: "not_required" })).toBe(true);
    for (const referenceStatus of ["none", "uploading", "processing", "failed"]) expect(referenceReady({ kind: "desde_cero", referenceStatus })).toBe(false);
    expect(referenceReady({ kind: "replicar", referenceStatus: "not_required" })).toBe(false);
    expect(withoutReference({ kind: "desde_cero", referenceStatus: "ready" })).toBe(false);
  });

  it("conserva los tiempos elegidos por Claude, cierra huecos y permite duración explícita larga", async () => {
    const { ideaTimeline } = await import("@/server/videos/tomas");
    const timeline = ideaTimeline([shot(0, { endS: 1.4 }), shot(2, { endS: 3.8 }), shot(7, { endS: 8.2 })]);
    expect(timeline.segmentDurationMs).toBe(4400);
    expect(timeline.cutsMs).toEqual([1400, 3200]);
    expect(timeline.shots.map((s) => [s.startS, s.endS])).toEqual([[0, 1.4], [1.4, 3.2], [3.2, 4.4]]);
    const long = ideaTimeline([shot(0, { endS: 40 })]);
    expect(long.segmentDurationMs).toBe(40000);
    expect(long.shots.every((s) => s.endS - s.startS <= 15)).toBe(true);
    expect(() => ideaTimeline([shot(2, { endS: 1 })])).toThrow();
  });

  it("el desglose sin referencia no encaja las tomas en cortes ni en una duración anterior", () => {
    const answer = desdeCeroSchema.parse({ conceptLogic: "Demostración", shots: [shot(0, { endS: 2 }), shot(2, { endS: 4 })], people: [], angleAudience: null, localization: [], editTexts: { main: "Mira", cta: "Prueba" } });
    const analysis = toAnalysis(answer, null, [1800]);
    expect(analysis.places?.map((s) => [s.startS, s.endS])).toEqual([[0, 2], [2, 4]]);
    const prompt = desdeCeroInstructions(briefOf(baseVideo), MARKETS.DE, true);
    expect(prompt).toContain("NO HAY vídeo de referencia");
    expect(prompt).toContain("8–15 s");
    expect(prompt).not.toContain("Repártelas sobre el ritmo de la referencia");
  });
});

it("sin referencia no anuncia imágenes ni vídeos de referencia inexistentes en los manifiestos", async () => {
  const { imageManifest, clipManifest } = await import("@/server/videos/manifest");
  const video = { ...baseVideo, referenceStatus: "not_required", avatarPhotoId: null, avatarLibraryId: null, environmentPhotoId: null } as unknown as import("@/server/videos/videos").Video;
  expect(imageManifest(video, []).some((item) => item.source.kind === "reference_frame")).toBe(false);
  expect(clipManifest(video, [], true, SEEDANCE).some((item) => item.source.kind === "reference_video")).toBe(false);
});

it("la canción que falta es una pregunta visible para el dueño", async () => {
  const { isOwnerQuestion } = await import("@/server/videos/lote");
  expect(isOwnerQuestion({ kind: "cancion" })).toBe(true);
});


describe("Desde cero: aislamiento de tomas (PlusterMaler 233)", () => {
  const opening = { ...shot(0, { endS: 6.45, peopleIds: ["p1", "p2"], speech: "3, 2, 1, mal sehen wie es rauskommt" }), ownerEnvironment: false };
  const child = { ...shot(6.45, { endS: 8.2, place: "living room table in Germany", videoPrompt: "POV hands unpack markers and colour a drawing." }), ownerEnvironment: false };

  it("otro sitio y otras personas: sin apertura adjunta, sin voces ni texto y acción inmediata de 1,75 s", () => {
    const refs = shotOpeningReference(opening, child, 1);
    expect(refs).toEqual([]);
    const prompt = shotClipContract(child, new Map());
    expect(prompt).toContain("No speech, no voices, no dialogue, no countdown");
    expect(prompt).toContain("Only ambient sound");
    expect(prompt).toContain("No text, titles, captions, subtitles, emojis, UI");
    expect(prompt).toContain("starts immediately");
    expect(prompt).toContain("No transition from another scene");
    expect(prompt).toContain("first 1.75 seconds");
    expect(prompt).not.toContain(opening.speech);
  });

  it("mismas personas: apertura solo como referencia, nunca imagen inicial; frase exacta una vez", () => {
    const shared = { ...child, peopleIds: ["p1"], speech: "Schau mal!", speakers: ["p1"] };
    expect(shotOpeningReference(opening, shared, 1)).toEqual([
      { index: 1, tag: "@Image1", source: { kind: "approved_frame" }, role: "referencia" },
    ]);
    const prompt = shotClipContract(shared, new Map([["p1", "@Image2"]]));
    expect(prompt).toContain('@Image2 must say exactly once, with synchronized mouths: "Schau mal!"');
    expect(prompt.split("Schau mal!")).toHaveLength(2);
    expect(prompt).toContain("No text");
    expect(shotOpeningReference(opening, opening, 0)[0].role).toBe("imagen_aprobada");
  });
});

describe("Regla del dueño: referencia verificada antes del reparto (04/12/2026)", () => {
  const edges = [0, 2.68, 6.45, 10.82, 13.32, 16.05];
  const takes = edges.slice(0, -1).map((desdeS, i) => ({ desdeS, hastaS: edges[i+1], duracionS: edges[i+1]-desdeS, queSeVe: ["tienda", "sacar rotuladores", "pingüino", "casita", "arcoíris"][i], camara: "POV cenital, móvil fijo" }));
  const answer = desdeCeroSchema.parse({ conceptLogic: "Cinco escenas", shots: [0, 6.45, 8.2, 9.95, 13.32].map(s => shot(s)), people: [], angleAudience: null, localization: [], editTexts: { main: "Mira", cta: "Prueba" } });

  for (const cuts of [[2680, 6450, 10820, 13320], [6450, 13320]]) {
    it(`con candidatos ${cuts.join("/")} usa los cinco planos confirmados por visión`, async () => {
      const { referenceTimeline } = await import("@/server/videos/tomas");
      const verified = referenceTimeline(takes, 16050, [0, 2680, 6450, 10820, 13320]);
      const result = toAnalysis(answer, 16050, cuts, verified);
      expect(result.referenceTakes).toEqual(verified);
      const shots = shotsOf(result as unknown as Record<string, unknown>, 16050)!;
      expect(shots.map(s => [s.startS, s.endS])).toEqual(edges.slice(0,-1).map((s,i) => [s, edges[i+1]]));
      expect(shots.map(s => Math.round((s.endS-s.startS)*1000))).toEqual([2680,3770,4370,2500,2730]);
      expect(result.shots.map(s => s.seen)).toEqual(answer.shots.map(s => s.description));
    });
  }

  it("corrige determinísticamente tiempos inválidos y no crea cortes al faltar o sobrar escenas", () => {
    for (const count of [2, 5, 7]) {
      const shots = normalizeShots(Array.from({ length: count }, (_, i) => shot(100-i)), 16050, [6450,13320], takes);
      expect(shots.map(s => [s.startS,s.endS])).toEqual(edges.slice(0,-1).map((s,i) => [s,edges[i+1]]));
    }
  });

  it("visión quita falsos cortes y ajusta los añadidos al fotograma observado", async () => {
    const { referenceTimeline } = await import("@/server/videos/tomas");
    const verified = referenceTimeline([{ ...takes[0] }, { ...takes[1], desdeS: 2.7 }], 16050, [0, 2680, 3000, 6450]);
    expect(verified.map(t => [t.desdeS,t.hastaS])).toEqual([[0,2.68],[2.68,16.05]]);
  });
});
