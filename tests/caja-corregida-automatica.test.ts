import { beforeEach, describe, expect, it } from "vitest";
import { createFakeHiggsfield, SAMPLE_IMAGE_URL } from "@/connectors/higgsfield/fake";
import { generateVariantPackaging, packagingOf, packagingRequest } from "@/server/packaging";
import { advanceBrandAssets } from "@/server/product-brand-assets";
import { addProductPhoto, listProductPhotos } from "@/server/photos";
import { createVariant, getVariantFor } from "@/server/variants";
import { getDb, schema } from "@/db/client";
import { makeProduct, makeUser } from "./helpers/fixtures";
import { truncateAll } from "./helpers/global-setup";

const PNG = Buffer.from(SAMPLE_IMAGE_URL.split(",")[1], "base64");
const image = (tag: string) => Buffer.concat([PNG, Buffer.from(tag)]);

beforeEach(truncateAll);

// Emmanuel, 05/12/2026 (EisWerk, lote 43): pidió cambiar la caja de cartón; la nueva quedó esperando una aprobación
// en la ficha, la otra variante azul que compartía esa caja no se rehízo, y un lote nuevo volvió a usar la de cartón.
describe("caja corregida por el dueño", () => {
  async function fixture() {
    const user = await makeUser("dueno");
    const product = await makeProduct(user, { name: "EisWerk", language: "de" });
    const menta = await addProductPhoto(user, product.id, image("menta"), "articulo");
    const turquesa = await addProductPhoto(user, product.id, image("turquesa"), "articulo");
    const rosa = await addProductPhoto(user, product.id, image("rosa"), "articulo");
    const carton = await addProductPhoto(user, product.id, image("carton"), "embalaje");
    const cajaRosa = await addProductPhoto(user, product.id, image("caja rosa"), "embalaje");
    const azul = await createVariant(user, product.id, { name: "Azul", articlePhotoIds: [menta.id], packagingPhotoId: carton.id });
    const azul2 = await createVariant(user, product.id, { name: "Variante azul", articlePhotoIds: [turquesa.id], packagingPhotoId: carton.id });
    const rosaV = await createVariant(user, product.id, { name: "Rosa", articlePhotoIds: [rosa.id], packagingPhotoId: cajaRosa.id });
    return { user, product, carton, cajaRosa, azul, azul2, rosaV };
  }

  it("se asigna sola al terminar y también se rehace la de las variantes que compartían la caja vieja", async () => {
    const { user, product, carton, cajaRosa, azul, azul2, rosaV } = await fixture();
    const hf = createFakeHiggsfield();
    let n = 0;
    const deps = { higgsfield: hf.port, download: async () => image(`nueva ${n++}`) };
    await generateVariantPackaging(user, product.id, azul.id, "Nunca cartón marrón: caja blanca impresa a todo color");
    const rows = await packagingOf(user, product.id);
    expect(rows.map((r) => r.variantId).sort()).toEqual([azul.id, azul2.id].sort()); // la rosa no compartía la caja
    await advanceBrandAssets(product.id, deps);
    expect(hf.calls.filter((c) => c.method === "submitImages")).toHaveLength(2);
    for (const job of Object.values(hf.state.jobs)) { job.status = "done"; job.urls = ["https://cdn.test/box.png"]; }
    await advanceBrandAssets(product.id, deps);

    const a = await getVariantFor(user, product.id, azul.id);
    const b = await getVariantFor(user, product.id, azul2.id);
    expect(a.packagingPhotoId).not.toBe(carton.id);
    expect(b.packagingPhotoId).not.toBe(carton.id);
    expect(a.packagingPhotoId).not.toBe(b.packagingPhotoId);
    const photos = await listProductPhotos(user, product.id);
    expect(photos.find((p) => p.id === a.packagingPhotoId)?.role).toBe("embalaje");
    expect((await getVariantFor(user, product.id, rosaV.id)).packagingPhotoId).toBe(cajaRosa.id);
    expect((await packagingOf(user, product.id)).every((r) => r.packagingReview?.approved)).toBe(true);
  });

  it("el logo sale de una caja real de la marca antes que del logo generado por la app", async () => {
    const { user, product, cajaRosa, azul } = await fixture();
    const generado = await addProductPhoto(user, product.id, image("logo inventado"), "marca");
    await getDb().insert(schema.productBrandAssets).values({ productId: product.id, variantId: null, kind: "marca", status: "hecho", photoId: generado.id });
    const request = await packagingRequest(user, product, azul.id);
    expect(request.refs[1]).toBe(cajaRosa.id);
    expect(request.refs).not.toContain(generado.id);
    // Una foto de marca subida por el dueño sí va primero.
    const suya = await addProductPhoto(user, product.id, image("logo del dueño"), "marca");
    expect((await packagingRequest(user, product, azul.id)).refs[1]).toBe(suya.id);
  });
});
