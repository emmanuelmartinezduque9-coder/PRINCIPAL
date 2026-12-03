import { beforeEach, describe, expect, it } from "vitest";
import { createFakeHiggsfield, SAMPLE_IMAGE_URL } from "@/connectors/higgsfield/fake";
import { approveVariantPackaging, generateVariantPackaging, missingPackaging, packagingOf, packagingRequest, sceneShowsPackaging } from "@/server/packaging";
import { advanceBrandAssets } from "@/server/product-brand-assets";
import { addProductPhoto, listProductPhotos } from "@/server/photos";
import { createVariant, getVariantFor } from "@/server/variants";
import { makeProduct, makeUser } from "./helpers/fixtures";
import { truncateAll } from "./helpers/global-setup";

const PNG = Buffer.from(SAMPLE_IMAGE_URL.split(",")[1], "base64");
const image = (tag: string) => Buffer.concat([PNG, Buffer.from(tag)]);

beforeEach(truncateAll);
describe("cajas de variantes", () => {
  async function fixture() {
    const user = await makeUser("dueno");
    const product = await makeProduct(user, { name: "HaarZauber", language: "de" });
    const article = await addProductPhoto(user, product.id, image("white"), "articulo");
    const other = await addProductPhoto(user, product.id, image("black"), "articulo");
    const brand = await addProductPhoto(user, product.id, image("brand"), "marca");
    const design = await addProductPhoto(user, product.id, image("black box"), "embalaje");
    const variant = await createVariant(user, product.id, { name: "Mini rizador blanco", articlePhotoIds: [article.id] });
    await createVariant(user, product.id, { name: "Mini rizador negro", articlePhotoIds: [other.id], packagingPhotoId: design.id });
    return { user, product, article, brand, design, variant };
  }

  it("lista variantes sin caja aunque otra tenga una, y productos sin embalaje", async () => {
    const { user, product, variant } = await fixture();
    const empty = await makeProduct(user, { name: "FrostNacht" });
    const hidden = await makeUser("colaborador");
    await makeProduct(hidden, { name: "Ajeno" });
    expect(await missingPackaging(user)).toEqual(expect.arrayContaining([
      expect.objectContaining({ productId: product.id, variantId: variant.id }),
      expect.objectContaining({ productId: empty.id, variantId: null }),
    ]));
    expect(await missingPackaging(hidden)).toHaveLength(1);
  });

  it("pide UNA imagen con artículo, marca y diseño; solo aprobar la convierte en embalaje", async () => {
    const { user, product, article, brand, design, variant } = await fixture();
    const request = await packagingRequest(user, product, variant.id);
    expect(request.refs).toEqual([article.id, brand.id, design.id]);
    expect(request.prompt).toContain("NEVER for article or box colour");
    expect(request.prompt).toContain("Do not recolour");
    expect(request.prompt).toContain("German");
    const hf = createFakeHiggsfield();
    const deps = { higgsfield: hf.port, download: async () => PNG };
    await Promise.all([generateVariantPackaging(user, product.id, variant.id), generateVariantPackaging(user, product.id, variant.id)]);
    await advanceBrandAssets(product.id, deps);
    const calls = hf.calls.filter((c) => c.method === "submitImages");
    expect(calls).toHaveLength(1);
    expect(calls[0].args).toMatchObject({ count: 1, request: { model: "nano_banana_pro", medias: expect.any(Array) } });
    for (const job of Object.values(hf.state.jobs)) { job.status = "done"; job.urls = ["https://cdn.test/box.png"]; }
    await advanceBrandAssets(product.id, deps);
    const [candidate] = await packagingOf(user, product.id);
    expect((await getVariantFor(user, product.id, variant.id)).packagingPhotoId).toBeNull();
    expect((await listProductPhotos(user, product.id)).find((p) => p.id === candidate.photoId)?.role).toBe("otro");
    await expect(generateVariantPackaging(user, product.id, variant.id)).rejects.toMatchObject({ status: 409 });
    await generateVariantPackaging(user, product.id, variant.id, "El artículo impreso debe ser blanco");
    await advanceBrandAssets(product.id, deps);
    expect(hf.calls.filter((c) => c.method === "submitImages")).toHaveLength(2);
    for (const job of Object.values(hf.state.jobs)) { job.status = "done"; job.urls = ["https://cdn.test/corrected.png"]; }
    // El nuevo intento debe aprobarse con la identidad de su propia candidata.
    await advanceBrandAssets(product.id, { ...deps, download: async () => image("corrected") });
    const [corrected] = await packagingOf(user, product.id);
    await expect(approveVariantPackaging(user, product.id, variant.id, candidate.id, candidate.photoId!)).rejects.toMatchObject({ status: 409 });
    await approveVariantPackaging(user, product.id, variant.id, corrected.id, corrected.photoId!);
    expect((await getVariantFor(user, product.id, variant.id)).packagingPhotoId).toBe(corrected.photoId);
    expect((await listProductPhotos(user, product.id)).find((p) => p.id === corrected.photoId)?.role).toBe("embalaje");
  });

  it("rechazar exige corrección y crea un solo intento nuevo; respeta el saldo y el tope", async () => {
    const { user, product, variant } = await fixture();
    const hf = createFakeHiggsfield();
    await generateVariantPackaging(user, product.id, variant.id, "Conservar el artículo blanco");
    await advanceBrandAssets(product.id, { higgsfield: hf.port });
    expect(hf.calls.filter((c) => c.method === "submitImages")[0].args).toMatchObject({ count: 1, request: { prompt: expect.stringContaining("Conservar el artículo blanco") } });
    const second = await fixture();
    const noBalance = { ...hf.port, balance: async () => ({ credits: 0, plan: null }) };
    await generateVariantPackaging(second.user, second.product.id, second.variant.id);
    await advanceBrandAssets(second.product.id, { higgsfield: noBalance });
    expect(hf.calls.filter((c) => c.method === "submitImages")).toHaveLength(1);
    expect((await packagingOf(second.user, second.product.id))[0].error).toContain("saldo");
    await generateVariantPackaging(second.user, second.product.id, second.variant.id);
    await advanceBrandAssets(second.product.id, { higgsfield: { ...hf.port, quoteImages: async () => ({ credits: 7, quoteRef: null }) } });
    expect(hf.calls.filter((c) => c.method === "submitImages")).toHaveLength(1);
    expect((await packagingOf(second.user, second.product.id))[0].error).toContain("más de lo normal");
  });

  it("detecta cajas observadas y packagingVisible, sin bloquear escenas sin caja", () => {
    expect(sceneShowsPackaging({ shots: [{ seen: "Dos cajas Curlier" }] })).toBe(true);
    expect(sceneShowsPackaging({ generatedBody: [{ packagingVisible: true }] })).toBe(true);
    expect(sceneShowsPackaging({ shots: [{ seen: "Mujer con rizador" }], imagePrompt: "Generic packaging instructions" })).toBe(false);
  });
});
