import { describe, expect, it } from "vitest";
import { correctionAboutProduct, productCorrectionSentence, productFirstParagraph, productScaleSentence } from "@/server/videos/producto-fiel";

const muffel = { lengthCm: null, widthCm: null, heightCm: null, comparisonObject: "Mano adulta: en la miniatura 2 se sostiene entera con una sola mano", mountingPoint: null, source: "reels" };

describe("producto fiel en la imagen de cada escena (MuffelGrün vídeo 22)", () => {
  it("manda copiar el producto 1:1 de sus fotos y que las fotos ganan al texto", () => {
    const text = productFirstParagraph(["image 1", "image 2"], muffel);
    expect(text).toMatch(/^THE PRODUCT COMES FIRST\. image 1 and image 2 are photos/);
    expect(text).toContain("the photos win");
    expect(text).toMatch(/Never make it chubbier/);
  });

  it("da el tamaño con objetos de la escena aunque no haya mano", () => {
    expect(productScaleSentence(muffel)).toMatch(/twice as tall as a coffee mug/);
    expect(productScaleSentence(muffel)).toMatch(/also when no hand is visible/);
  });

  it("con medidas reales usa los centímetros y no inventa nada sin datos", () => {
    expect(productScaleSentence({ ...muffel, heightCm: 18 })).toMatch(/about 18 cm/);
    expect(productScaleSentence(null)).toBe("");
    expect(productScaleSentence({ ...muffel, comparisonObject: null })).toBe("");
  });

  it("sin fotos del producto no añade nada", () => {
    expect(productFirstParagraph([], muffel)).toBe("");
  });

  it("traduce la corrección del dueño sobre el producto a una orden concreta", () => {
    expect(correctionAboutProduct("corige el tamañao y el diseño para que saea el mismo que estoy vendiendo")).toBe(true);
    expect(correctionAboutProduct("no es el diseño ni el tamaño de mi producto")).toBe(true);
    expect(correctionAboutProduct("que la mujer sonría más")).toBe(false);
    expect(productCorrectionSentence("no es el diseño ni el tamaño de mi producto", ["image 1"], muffel)).toMatch(/exact 1:1 copy of image 1/);
    expect(productCorrectionSentence("que la mujer sonría más", ["image 1"], muffel)).toBe("");
  });
});
