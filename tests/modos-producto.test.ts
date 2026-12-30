import { beforeEach, describe, expect, it } from "vitest";
import sharp from "sharp";
import { createGateway } from "@/llm/gateway";
import { addProductPhoto, listProductPhotos, setPhotoRole } from "@/server/photos";
import { getProductFor, setProductFacts, updateProduct } from "@/server/products";
import { makeProduct, makeUser } from "./helpers/fixtures";
import { fakeMessages } from "./helpers/fake-llm";
import { truncateAll } from "./helpers/global-setup";
import { twoModesParagraph, isWallLamp, modeTags, wallLampClip, wallLampImage } from "@/server/videos/lampara-pared";
import { ensureProductModes, litPhotos } from "@/server/videos/modos-producto";
import type { ManifestItem } from "@/server/videos/manifest";
import type { WorkMode } from "@/lib/product-physical-facts";

const product = (workMode: WorkMode, summary = "Un producto") => ({ name: "X", summary, physicalFacts: { lengthCm: null, widthCm: null, heightCm: null, comparisonObject: null, mountingPoint: null, source: null, workMode } });

describe("Productos con dos modos (Emmanuel, 30/12/2026)", () => {
  it("WappenSchatten: la encendida (477) pasa a su papel y la apagada (479) se queda como artículo", () => {
    expect(litPhotos([477, 479], { motivo: "", fotos: [{ numero: 1, estado: "encendido" }, { numero: 2, estado: "apagado" }] })).toEqual([477]);
  });

  it("nunca deja el producto sin foto de artículo ni toca uno de un solo aspecto", () => {
    expect(litPhotos([1, 2], { motivo: "", fotos: [{ numero: 1, estado: "encendido" }, { numero: 2, estado: "encendido" }] })).toEqual([]);
    expect(litPhotos([1, 2], { motivo: "", fotos: [{ numero: 1, estado: "no_se_distingue" }, { numero: 2, estado: "encendido" }] })).toEqual([]);
    expect(litPhotos([1, 2], { motivo: "", fotos: [{ numero: 1, estado: "apagado" }, { numero: 7, estado: "encendido" }] })).toEqual([]);
  });

  it("lo elegido en la ficha manda sobre el texto", () => {
    expect(isWallLamp(product("lampara_pared"))).toBe(true);
    expect(isWallLamp(product("normal", "Lámpara de pared con sombra"))).toBe(false);
  });

  it("el prompt dice con su número qué foto es la apagada y cuál la encendida", () => {
    const manifest = [
      { index: 1, tag: "image [1]", role: "imagen_aprobada", source: { kind: "approved_frame" } },
      { index: 2, tag: "image [2]", role: "articulo", source: { kind: "photo", photoId: 479 } },
      { index: 3, tag: "image [3]", role: "embalaje", source: { kind: "photo", photoId: 481 } },
      { index: 4, tag: "image [4]", role: "funcionamiento", source: { kind: "photo", photoId: 477 } },
    ] as ManifestItem[];
    const { tags, on } = modeTags(manifest);
    expect({ tags, on }).toEqual({ tags: ["image [2]", "image [4]"], on: ["image [4]"] });
    for (const text of [wallLampClip(tags, { on }), wallLampImage(tags, on)]) {
      expect(text).toContain("image [2] shows the lamp SWITCHED OFF and image [4] shows the same lamp SWITCHED ON");
      expect(text).toContain("The shadow is copied from image [4]:");
    }
    expect(twoModesParagraph(product("dos_modos"), tags, on)).toContain("image [4] shows the same product SWITCHED ON");
    expect(twoModesParagraph(product("normal"), tags, on)).toBe("");
  });
});

describe("ensureProductModes", () => {
  beforeEach(truncateAll);
  const picture = (background: string) => sharp({ create: { width: 64, height: 64, channels: 3, background } }).jpeg().toBuffer();

  it("separa las dos fotos una sola vez y respeta lo que la persona cambie después", async () => {
    const user = await makeUser("dueno");
    const { id } = await makeProduct(user);
    const lit = await addProductPhoto(user, id, await picture("#ffcc66"));
    const off = await addProductPhoto(user, id, await picture("#333333"));
    const fake = fakeMessages([{ text: JSON.stringify({ fotos: [{ numero: 1, estado: "encendido" }, { numero: 2, estado: "apagado" }], motivo: "La primera tiene luz." }) }]);
    const deps = { gateway: createGateway({ client: fake.client }) };
    expect(await ensureProductModes(user.id, id, deps)).toBe(true);
    expect((await listProductPhotos(user, id)).map((photo) => [photo.id, photo.role])).toEqual([[lit.id, "funcionamiento"], [off.id, "articulo"]]);
    expect((await getProductFor(user, id)).physicalFacts?.workMode).toBe("dos_modos");
    await setPhotoRole(user, lit.id, "articulo");
    expect(await ensureProductModes(user.id, id, deps)).toBe(false);
    expect(fake.calls).toHaveLength(1);
  });

  it("volver a analizar el producto no borra lo elegido en la ficha", async () => {
    const user = await makeUser("dueno");
    const { id } = await makeProduct(user);
    const facts = { lengthCm: 30, widthCm: null, heightCm: null, comparisonObject: null, mountingPoint: null, source: null };
    await updateProduct(user, id, { physicalFacts: { ...facts, workMode: "lampara_pared" } });
    await setProductFacts(id, { physicalFacts: { ...facts, lengthCm: 25 } });
    expect((await getProductFor(user, id)).physicalFacts).toEqual({ ...facts, lengthCm: 25, workMode: "lampara_pared" });
    await expect(updateProduct(user, id, { physicalFacts: { ...facts, workMode: "otra" } })).rejects.toMatchObject({ status: 400 });
  });
});
