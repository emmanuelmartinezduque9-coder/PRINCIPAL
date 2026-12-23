import { describe, expect, it } from "vitest";
import { emptyDraft, parseDraft, serializeDraft } from "@/components/batches/draft";
import { enMercado, mercadoDe, MERCADOS } from "@/lib/mercados";
import { COUNTRY_LANGUAGE } from "@/server/product-intake";
import { COUNTRIES } from "@/server/products";
import { marketOf } from "@/server/videos/localization";
import { targetPlace } from "@/server/videos/edicion-referencia";
import { standardCta } from "@/server/videos/edits";

const aleman = { name: "WimpernSchwung", language: "de", countries: ["DE", "AT", "CH"] };

describe("«Traducción» del lote a varios países (Emmanuel, 23/12/2026)", () => {
  it("se puede elegir cualquier país de la app, cada uno con su idioma", () => {
    expect(MERCADOS.map((m) => m.pais).sort()).toEqual([...COUNTRIES].sort());
    for (const mercado of MERCADOS) expect(mercado.idioma).toBe(COUNTRY_LANGUAGE[mercado.pais]);
    expect(mercadoDe("XX")).toBeUndefined();
  });
  it("un producto alemán llevado a Francia o Italia sale en ese idioma y ese país", () => {
    const francia = enMercado(aleman, "FR");
    expect(francia).toMatchObject({ language: "fr", countries: ["FR"], name: "WimpernSchwung" });
    expect(marketOf(francia).city).toBe("Paris");
    expect(targetPlace("", francia.countries, francia.language)).toBe("Paris");
    expect(standardCta(francia.name, francia.language)).toContain("Commente");
    const italia = enMercado(aleman, "IT");
    expect(marketOf(italia).city).toBe("Roma");
    expect(standardCta(italia.name, italia.language)).toContain("Commenta");
  });
  it("sin elegir país, el producto no cambia", () => {
    expect(enMercado(aleman, null)).toBe(aleman);
  });
  it("el borrador recuerda el país y descarta uno que no existe", () => {
    const draft = { ...emptyDraft(), name: "Francia", dubDialogue: true, targetCountry: "FR" };
    expect(parseDraft(JSON.parse(JSON.stringify(serializeDraft(draft))))?.targetCountry).toBe("FR");
    expect(parseDraft(JSON.parse(JSON.stringify(serializeDraft({ ...draft, targetCountry: "XX" }))))?.targetCountry).toBeUndefined();
  });
});
