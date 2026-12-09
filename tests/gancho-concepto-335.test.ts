import { describe, expect, it } from "vitest";
import { analysisInstructions, type Analysis } from "@/server/videos/analysis";
import { briefOf } from "@/server/videos/brief";
import { namedConceptInstructions } from "@/server/videos/named-concepts";
import { openingPlaceProblem, placeType } from "@/server/videos/opening-place";
import { type CardPlan } from "@/server/videos/card-plan";

const note = "el gancho hazlo con seedance 2.5 con el concepto del 1,2,3 y el resto normal con gentjutsu motion transfer y la lata de pepsi cambiala por una lata de cocacola";
const preference = "En cada uno de los vídeos, cambiar el interior del coche con marcas de coche diferentes y colores de interiores diferentes";
const brief = briefOf({ kind: "replicar", clipModel: "hf_mult_motion_control", avatarMode: "automatico", note, adaptation: null, answers: null, productNotes: null, hookSeconds: 4 });
const plan = { version: 1, bodySource: "reference", orders: [], segments: [{ part: "opening", requestedModel: "seedance_2_5", startS: 0, endS: 3.467 }] } as unknown as CardPlan;
const result = (place: string) => ({
  shots: [
    { startS: 0, endS: 3.467, seen: "Cafetería Starbucks en EE. UU.: barista con delantal verde sostiene una toalla verde con logo y descubre el producto", action: "Destapa", onScreenText: "" },
    { startS: 3.467, endS: 12.75, seen: "Interior de un coche", action: "Demuestra el producto", onScreenText: "" },
  ],
  places: [{ startS: 0, endS: 3.467, place }, { startS: 3.467, endS: 12.75, place: "VW Golf car interior" }],
  generatedBody: null, cardPlan: plan,
}) as unknown as Analysis;

describe("vídeo 335, lote 73, BecherWacht", () => {
  it("inyecta la definición y plantillas literales de 1,2,3 en las instrucciones reales", () => {
    const instructions = analysisInstructions(brief);
    expect(instructions).toContain("CONCEPTO DE BIBLIOTECA «1,2,3»");
    expect(instructions).toContain("documented_template");
    expect(instructions).toContain("tres movimientos");
    expect(instructions).toContain("El producto no se ve antes del reveal");
    expect(instructions).toContain("barista-avatar");
  });
  it.each(["1-2-3", "uno dos tres", "eins zwei drei", "cuenta atrás"])("reconoce el alias %s", alias => {
    expect(namedConceptInstructions({ note: alias, adaptation: null, answers: null })).toContain("«1,2,3»");
  });
  it("coincide por nombre general en respuestas y no por subcadenas", () => {
    expect(namedConceptInstructions({ note: null, adaptation: null, answers: "COGER LA CAJA DEL ESTANTE" })).toContain("«COGER LA CAJA DEL ESTANTE»");
    expect(namedConceptInstructions({ note: "11,2,30", adaptation: null, answers: null })).toBe("");
  });
  it("pide rehacer el gancho incorrecto en el Golf y acepta Starbucks localizado", () => {
    expect(openingPlaceProblem(result("VW Golf car interior"), brief)).toContain("Rehaz el desglose");
    expect(openingPlaceProblem(result("Starbucks café in Germany"), brief)).toBeNull();
  });
  it("comprueba también el gancho descrito en generatedBody", () => {
    const wrong = result("Starbucks café in Germany");
    wrong.generatedBody = [{ description: "Gancho 1,2,3", place: "car interior" }] as Analysis["generatedBody"];
    expect(openingPlaceProblem(wrong, brief)).toContain("coche");
  });
  it("respeta otro sitio expreso para el gancho y no valida otros modelos", () => {
    expect(openingPlaceProblem(result("car interior"), { ...brief, note: "El gancho en un coche" })).toBeNull();
    expect(openingPlaceProblem({ ...result("car interior"), cardPlan: { ...plan, segments: [] } }, brief)).toBeNull();
  });
  it("la preferencia «en cada vídeo» no se convierte en «cada clip»", () => {
    expect(analysisInstructions(brief)).toContain("nunca significa en cada clip");
  });
  it("con los textos reales del desglose de producción: el gancho en el Golf se detecta y el vaso de Starbucks no engaña", () => {
    const real = result("Volkswagen Golf cabin, light grey cloth interior, centre console");
    expect(openingPlaceProblem(real, brief)).toContain("coche");
    const body = result("Starbucks café in Berlin, Germany");
    body.generatedBody = [{ description: "Gancho 1,2,3 en un VW Golf con interior gris claro: 1, la mano mete el vaso de Starbucks en el producto", place: "Volkswagen Golf cabin with light grey cloth seats, centre console, parked in a German car park" }] as Analysis["generatedBody"];
    expect(openingPlaceProblem(body, brief)).toContain("coche");
    expect(placeType("Volkswagen Golf cabin, Starbucks takeaway cup with lid")).toBe("coche");
    expect(placeType("Cafetería Starbucks con pizarras de menú, bolsas de café y una bandera de EE. UU.")).toBe("cafetería");
  });
  it.each([["kitchen", "cocina"], ["living room", "salón"], ["bathroom", "baño"], ["bedroom", "dormitorio"], ["office", "oficina"], ["street", "calle"], ["supermarket store", "tienda"]])("reconoce %s", (text, expected) => expect(placeType(text)).toBe(expected));
});
