import { describe, expect, it } from "vitest";
import { cardAsksDubbing, dubDialogueOf } from "@/server/videos/doblaje";
import { coverageGaps, productionPlanOf } from "@/server/videos/tomas";

/**
 * Orden de Emmanuel (29/11/2026, lote 17): las acciones que enumera la tarjeta no se pierden (cada toma dice qué frase
 * de la tarjeta cubre y una acción sin toma se pregunta) y, si la tarjeta pide el diálogo en un idioma, «Traducción» se
 * activa sola (ElevenLabs). Textos reales de los vídeos 143 y 144.
 */
const nota144 = "replica los dos primeros clips con gentjutsu motion transfer, El resto lo coincida en 2.5 para que se vea la utilidad, pero de mi producto. Luego, después de replicar los dos primeros clips con Genjutsu Motion Transfer, coincidan en 2.5. Quiero que hagas poniendo el producto en la bicicleta y mostrando como al hombre pasando por el mismo lugar por el que casi tiene el accidente con el camión, pero esta vez con el producto puesto y mostrando que el camión ya pasa por el lado de él, pero sin atravesarse en el camino del ciclista, ya que lo nota por el producto que tiene puesto. Luego, después de esa primera toma, después de haber puesto el producto en la bicicleta, quiero que hagas otras dos más mostrando ya el producto de lado, mostrando cómo alumbran las ruedas bien. La primera toma que las ruedas estén de color azul y la última de color amarillo.";
const nota143 = "Quiero que tomes la idea de este video y que repliques la idea al principio comenzando con 2 policías alemanes preguntándole a una ciclista mujer qué es lo que tiene en la bicicleta. La mujer no dice nada y con un botón, le da el botón, coge como un aparato del bolsillo, le da el botón y se encienden las luces de la rueda. Después el segundo clip es sacando el producto de la caja, poniéndoselo en la bicicleta y 3 tomas en diferentes lugares mostrando el producto en funcionamiento de ciclistas usándolo en la carretera, mostrando cómo alumbra las ruedas. El primer clip con la rueda de color verde, el segundo rojo y el tercero amarillo, que sean 3 lugares diferentes. Obviamente el diálogo de los policías tiene que ser en alemán.";

const toma = (description: string) => ({ durationS: 4, description, place: "p", action: description, keepObjects: [], peopleIds: [], productVisible: true, packagingVisible: false, workingVisible: true, search: "s", videoPrompt: description });

describe("Trazabilidad: cada acción de la tarjeta en una toma (vídeo 144)", () => {
  const result = {
    replicarHastaS: 4.667,
    generatedBody: [toma("pone el producto en la bicicleta"), toma("el camión pasa a su lado sin cruzarse"), toma("de lado en azul"), toma("de lado en amarillo")],
    cardCoverage: [
      { phrase: "poniendo el producto en la bicicleta", shot: 1 },
      { phrase: "el camión ya pasa por el lado de él", shot: 2 },
      { phrase: "las ruedas estén de color azul", shot: 3 },
      { phrase: "la última de color amarillo", shot: 4 },
      { phrase: "replica los dos primeros clips", shot: 0 },
    ],
  };
  const video = { kind: "adaptacion_concepto", clipModel: "hf_mult_motion_control", segmentDurationMs: 13_075, cutsMs: [3375, 4667, 5458, 6250, 11417] };

  it("el plan dice qué frase de la tarjeta cubre cada escena del único clip de Seedance, en orden", () => {
    const plan = productionPlanOf(video, result, "hf_mult_motion_control");
    expect(plan.generated).toHaveLength(1);
    expect(plan.generated[0].scenes!.map((scene) => scene.covers)).toEqual([
      ["poniendo el producto en la bicicleta"], ["el camión ya pasa por el lado de él"], ["las ruedas estén de color azul"], ["la última de color amarillo"],
    ]);
    expect(plan.replicatedCovers).toEqual(["replica los dos primeros clips"]);
    expect(plan.uncovered).toEqual([]);
    expect(coverageGaps(result.cardCoverage, 5, nota144)).toEqual([]);
  });

  it("una acción pedida sin toma (o con una toma que no existe) sale para preguntarla; lo inventado no cuenta", () => {
    const lost = [...result.cardCoverage, { phrase: "poniendo el producto en la bicicleta", shot: null }, { phrase: "mostrando cómo alumbran las ruedas bien", shot: 7 }, { phrase: "una frase que no está en la tarjeta", shot: null }];
    expect(coverageGaps(lost, 5, nota144)).toEqual(["poniendo el producto en la bicicleta", "mostrando cómo alumbran las ruedas bien"]);
    expect(productionPlanOf(video, { ...result, cardCoverage: lost }, "hf_mult_motion_control").uncovered).toEqual(["poniendo el producto en la bicicleta", "mostrando cómo alumbran las ruedas bien", "una frase que no está en la tarjeta"]);
  });
});

describe("«Traducción» sola cuando la tarjeta pide el diálogo en un idioma (vídeo 143)", () => {
  it("lo detecta en el texto real del 143 y no en los que no lo piden", async () => {
    expect(cardAsksDubbing([nota143])).toBe(true);
    expect(cardAsksDubbing([nota144])).toBe(false);
    expect(cardAsksDubbing(["Que hablen en italiano"])).toBe(true);
    expect(cardAsksDubbing(["La voz en alemán, por favor"])).toBe(true);
    expect(cardAsksDubbing(["Tradúcelo al alemán"])).toBe(true);
    expect(cardAsksDubbing(["Rótulos en alemán y el coche es un Mercedes"])).toBe(false);
    expect(cardAsksDubbing([null, undefined])).toBe(false);
  });

  it("se activa sin tocar el interruptor; sin la orden, sigue como esté el interruptor", async () => {
    expect(await dubDialogueOf({ dubDialogue: null, kind: "adaptacion_concepto", adaptation: nota143, note: null })).toBe(true);
    expect(await dubDialogueOf({ dubDialogue: false, kind: "replicar", note: "El diálogo tiene que ser en alemán", adaptation: null })).toBe(true);
    expect(await dubDialogueOf({ dubDialogue: null, kind: "adaptacion_concepto", adaptation: nota144, note: null })).toBe(false);
    expect(await dubDialogueOf({ dubDialogue: true, kind: "replicar", note: null, adaptation: null })).toBe(true);
    // Una adaptación guardada y oculta (el vídeo pasó a «Replicar») no es una orden.
    expect(await dubDialogueOf({ dubDialogue: null, kind: "replicar", adaptation: nota143, note: null })).toBe(false);
  });
});

describe("Un clip de Seedance con varias escenas, recortadas al ritmo de la referencia (29/11/2026)", () => {
  it("el prompt sigue el formato de varios planos de la regla de Seedance, en orden y con sus tiempos", async () => {
    const { multiShotPrompt, MULTI_SHOT_BLOCK } = await import("@/server/videos/desde-cero");
    const { bodyScenesOf } = await import("@/server/videos/tomas");
    const scenes = bodyScenesOf({ generatedBody: [toma("pone el producto"), toma("el camión pasa"), toma("azul"), toma("amarillo")].map((s, i) => ({ ...s, durationS: [3, 4, 3, 3][i], videoPrompt: `scene ${i + 1}` })) })!.scenes;
    const prompt = multiShotPrompt(scenes, [], new Map());
    expect(prompt.startsWith(MULTI_SHOT_BLOCK)).toBe(true);
    expect(prompt).toContain("13.0 seconds and 4 shots, with hard cuts at 3.0 s, 7.0 s, 10.0 s");
    expect(prompt.indexOf("Shot 1, 0.0–3.0 s: scene 1")).toBeLessThan(prompt.indexOf("Shot 4, 10.0–13.0 s: scene 4"));
  });

  it("si piden más de lo que dura una generación, las escenas se acortan en proporción y se dice cuánto sobraba", async () => {
    const { bodyScenesOf } = await import("@/server/videos/tomas");
    const body = bodyScenesOf({ generatedBody: Array.from({ length: 5 }, (_, i) => ({ ...toma(`e${i}`), durationS: 4 })) })!;
    expect(body.totalS).toBeLessThanOrEqual(15);
    expect(body.overflowS).toBe(5);
  });

  it("cada escena entra al ritmo de los planos de la referencia tras la parte replicada, sin alargar nada (144)", async () => {
    const { sceneTrims } = await import("@/server/videos/tomas");
    const scenes = [{ startS: 0, endS: 3 }, { startS: 3, endS: 7 }, { startS: 7, endS: 10 }, { startS: 10, endS: 13 }];
    const trims = sceneTrims(scenes, [3375, 4667, 5458, 6250, 11417], 13_075, 4.667);
    // Planos de la referencia tras 4,667 s: 0,79 · 0,79 · 5,17 · 1,66 → mínimo legible 1,2 s y nunca más que la escena.
    expect(trims.map((t) => Math.round((t.toS - t.fromS) * 100) / 100)).toEqual([1.2, 1.2, 2.75, 1.66]);
    trims.forEach((t, i) => { expect(t.fromS).toBeGreaterThanOrEqual(scenes[i].startS); expect(t.toS).toBeLessThanOrEqual(scenes[i].endS); });
  });

  it("el montaje lleva cada escena a su corte real detectado sin cambiar lo que dura", async () => {
    const { shiftToCut } = await import("@/server/videos/montaje-nube");
    expect(shiftToCut({ fromS: 3.25, toS: 4.45 }, 3, [2.6, 6.9], 13)).toEqual({ fromS: 2.85, toS: 4.05 });
    expect(shiftToCut({ fromS: 3.25, toS: 4.45 }, 3, [5], 13)).toEqual({ fromS: 3.25, toS: 4.45 });
  });
});

describe("La numeración de un grupo de tomas es la de ese grupo (vídeo 143)", () => {
  it("verde, rojo y amarillo son las tres tomas de carretera, no la réplica ni la de la caja", async () => {
    const { GENERATED_BODY } = await import("@/server/videos/analysis");
    expect(GENERATED_BODY).toContain("esa numeración es la de ESE grupo");
    expect(GENERATED_BODY).toContain("la primera verde, la segunda roja y la tercera amarilla");
  });
});

describe("Colores pedidos por toma: comprobación determinista antes de gastar (vídeo 143)", () => {
  it("lee la secuencia que enumera la tarjeta (143, 125 y 144)", async () => {
    const { requestedColors } = await import("@/server/videos/tomas");
    expect(requestedColors(nota143)).toEqual(["verde", "rojo", "amarillo"]);
    expect(requestedColors("Uno, digamos, el primer clip con el color del producto en amarillo, luego azul y luego rojo.")).toEqual(["amarillo", "azul", "rojo"]);
    // Lote 35, vídeo 194: la enumeración repartida en dos frases y el último color repetido.
    const nota194 = "Quiero que en el primer clip en funcionamiento, en uno de los paisajes, la luz sea color roja. En el segundo amarillo y en la otra azul, en la última azul.";
    expect(requestedColors(nota194)).toEqual(["rojo", "amarillo", "azul", "azul"]);
    const { colorMismatch } = await import("@/server/videos/tomas");
    expect(colorMismatch(nota194, [{ lightColor: "rojo" }, { lightColor: "amarillo" }, { lightColor: "azul" }])).toBeNull();
    expect(colorMismatch(nota194, [{ lightColor: "amarillo" }, { lightColor: "azul" }, { lightColor: "azul" }])).not.toBeNull();
    expect(requestedColors(nota144)).toEqual(["azul", "amarillo"]);
    expect(requestedColors("Que se vea la luz de colores de noche")).toBeNull();
  });

  // Descripciones reales de dos pasadas contra producción (29/11/2026).
  const real144 = [
    "Plano cercano lateral de la rueda delantera: el joven enrosca la luz de válvula ReifenGlanz en la válvula.",
    "Mismo carril bici rojo del casi accidente, ahora con aro de luz en la rueda y el camión pasando por su lado sin cruzarse.",
    "Plano lateral de la bici con las dos ruedas iluminadas en azul.",
    "Segundo plano lateral con las ruedas en amarillo en otro lugar.",
  ];
  const bad143 = ["coloca el producto", "Berlín, rueda roja", "Hamburgo, rueda amarilla", "Múnich, rueda amarilla"];

  it("con lightColor (el color de la luz por escena) solo cuenta ese campo, nunca el entorno: el 144 real da bien", async () => {
    const { colorMismatch } = await import("@/server/videos/tomas");
    const with144 = real144.map((description, i) => ({ description, lightColor: [null, null, "azul", "amarillo"][i] }));
    expect(colorMismatch(nota144, with144)).toBeNull();
    // Aunque el desglose ponga el color con mayúscula o en inglés.
    expect(colorMismatch(nota144, real144.map((description, i) => ({ description, lightColor: [null, null, "Blue", "amarillo"][i] })))).toBeNull();
    const with143 = bad143.map((description, i) => ({ description, lightColor: [null, "rojo", "amarillo", "amarillo"][i] }));
    expect(colorMismatch(nota143, with143)).toEqual({ expected: ["verde", "rojo", "amarillo"], got: ["rojo", "amarillo", "amarillo"] });
    const good143 = ["saca de la caja y lo pone en la bici", "Berlín", "Hamburgo", "Múnich"].map((description, i) => ({ description, lightColor: [null, "verde", "rojo", "amarillo"][i] }));
    expect(colorMismatch(nota143, good143)).toBeNull();
  });

  it("en un desglose anterior sin lightColor solo falla si lo pedido no aparece en orden en el texto (sin falsos positivos)", async () => {
    const { colorMismatch } = await import("@/server/videos/tomas");
    // «carril bici rojo» no cuenta como fallo: azul y amarillo aparecen en orden.
    expect(colorMismatch(nota144, real144.map((description) => ({ description })))).toBeNull();
    expect(colorMismatch(nota144, [{ description: "camión blanco a su lado" }, { description: "de lado, azul" }, { description: "de lado, amarillo" }])).toBeNull();
    // La pasada mala del 143 sí falla.
    expect(colorMismatch(nota143, bad143.map((description) => ({ description })))).not.toBeNull();
  });

});
