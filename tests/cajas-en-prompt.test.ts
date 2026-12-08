import { describe, expect, it } from "vitest";
import { describesBoxes, OWNER_BOX_SENTENCE, packagingPlan } from "@/server/videos/pinterest";

// PlusterMaler, vídeo 4 del lote 39 (03/12/2026): el prompt describía «closed product boxes» pero
// packagingVisible=false, así que no se adjuntó la caja real y salieron cartones genéricos.
describe("cajas en el prompt escrito", () => {
  it("detecta cajas descritas en la composición", () => {
    expect(describesBoxes({ composition: "its top packed edge to edge with neat rows of closed product boxes lying lid up", product: "" })).toBe(true);
    expect(describesBoxes({ composition: "", product: "the retail packaging stays sealed" })).toBe(true);
  });
  it("no salta sin cajas en la toma", () => {
    expect(describesBoxes({ composition: "a woman sits on a sofa holding a mug", product: "the exact selected product rests on her knee" })).toBe(false);
  });
});

// Vídeo 312 (MuffelGrün, 08/12/2026, rechazado dos veces: «ESA NO ES LA PUTA CAJA DE MI PRODUCTO»): el redactor
// describía la caja de la referencia («plain green cardboard window box… no brand names») y decía que la caja no se
// veía, así que la foto de la caja no se adjuntaba. Ahora lo decide el desglose, no el redactor.
describe("la caja del producto va siempre que hay cajas (vídeo 312)", () => {
  const written312 = {
    packagingVisible: false,
    composition: "Use image 1 ONLY for the exact opening action: both hands lift a plain green cardboard window box toward the camera.",
    product: "The green plush inside the plain green cardboard window box, no brand names.",
  };
  it("con cajas en la escena del desglose la foto de la caja se adjunta aunque el redactor diga que no se ve", () => {
    const plan = packagingPlan({ isSong: false, sceneBoxes: true, hasPackagingPhoto: true, written: { packagingVisible: false, composition: "a woman on a sofa", product: "the exact selected product of image {ARTICLE}" } });
    expect(plan.hidden).toBe(false);
  });
  it("el texto que describe la caja de la referencia sin citar image {PACKAGING} recibe la frase de la caja real", () => {
    const plan = packagingPlan({ isSong: false, sceneBoxes: true, hasPackagingPhoto: true, written: written312 });
    expect(plan).toEqual({ rewrite: true, sentence: true, hidden: false });
    expect(OWNER_BOX_SENTENCE).toContain("image {PACKAGING}");
  });
  it("si ya cita la caja real no se añade nada", () => {
    const plan = packagingPlan({ isSong: false, sceneBoxes: true, hasPackagingPhoto: true, written: { packagingVisible: true, composition: written312.composition, product: "image {PACKAGING} is its exact retail packaging" } });
    expect(plan).toEqual({ rewrite: false, sentence: false, hidden: false });
  });
  it("sin cajas en la escena ni en el texto, y con la caja oculta, no se adjunta", () => {
    expect(packagingPlan({ isSong: false, sceneBoxes: false, hasPackagingPhoto: true, written: { packagingVisible: false, composition: "a woman on a sofa", product: "the product rests on her knee" } }).hidden).toBe(true);
  });
  it("una canción nunca lleva caja", () => {
    expect(packagingPlan({ isSong: true, sceneBoxes: true, hasPackagingPhoto: true, written: written312 })).toEqual({ rewrite: false, sentence: false, hidden: true });
  });
});
