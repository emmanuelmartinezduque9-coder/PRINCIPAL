import { generateVariantPackaging } from "@/server/packaging";
import { beforeEach, describe, expect, it } from "vitest";
import { createFakeHiggsfield, SAMPLE_IMAGE_URL, type FakeHiggsfield } from "@/connectors/higgsfield/fake";
import { eq } from "drizzle-orm";
import { getDb, schema } from "@/db/client";
import type { AuthUser } from "@/server/auth";
import { addProductPhoto, listProductPhotos } from "@/server/photos";
import { advanceBrandAssets, brandAssetsOf, brandAssetsSweep, cajaPrompt, marcaPrompt, requestBrandAssets } from "@/server/product-brand-assets";
import { createVariant, listVariants } from "@/server/variants";
import { makeProduct, makeUser } from "./helpers/fixtures";
import { truncateAll } from "./helpers/global-setup";

const PNG = Buffer.from(SAMPLE_IMAGE_URL.split(",")[1], "base64");

describe("recursos de marca al crear un producto (logo, logo web y una caja por variante)", () => {
  let dueno: AuthUser;
  let hf: FakeHiggsfield;
  beforeEach(async () => {
    await truncateAll();
    dueno = await makeUser("dueno");
    hf = createFakeHiggsfield();
  });

  const deps = () => ({
    higgsfield: hf.port,
    download: async () => PNG,
    brief: async () => ({ idea: "A dark hood silhouette with a gold cross; midnight blue and gold", descriptor: "Hoodie mit integrierter Gesichtsmaske" }),
  });
  const finishAll = () => {
    for (const id of Object.keys(hf.state.jobs)) if (hf.state.jobs[id].status === "pending") hf.state.jobs[id] = { ...hf.state.jobs[id], status: "done", urls: [`https://cdn.example/${id}.png`] };
  };
  const submits = () => hf.calls.filter((c) => c.method === "submitImages").map((c) => (c.args as { request: { prompt: string; aspectRatio: string; medias: unknown[] } }).request);

  // BecherWacht (08/12/2026): la caja se quedaba «pendiente» para siempre porque necesitaba petición y aprobación, y el
  // lote preguntaba «Falta la caja del producto» en cada vídeo. Orden de Emmanuel: que se genere sola como la marca.
  it("primero la marca; después el logo vertical y, solas, una caja por variante que queda como su embalaje", async () => {
    const product = await makeProduct(dueno, { name: "KreuzKapuze", summary: "Sudadera con capucha" });
    const negro = await addProductPhoto(dueno, product.id, PNG, "articulo");
    const blanco = await addProductPhoto(dueno, product.id, Buffer.concat([PNG, Buffer.from([0])]), "articulo");
    const vNegro = await createVariant(dueno, product.id, { name: "Negro", articlePhotoIds: [negro.id] });
    const vBlanco = await createVariant(dueno, product.id, { name: "Blanco", articlePhotoIds: [blanco.id] });

    await requestBrandAssets(product.id, dueno.id);
    await requestBrandAssets(product.id, dueno.id); // repetirlo no duplica
    expect((await brandAssetsOf(product.id)).map((r) => [r.kind, r.variantId]).sort()).toEqual(
      [["caja", vBlanco.id], ["caja", vNegro.id], ["logo_web", null], ["marca", null]].sort(),
    );

    await advanceBrandAssets(product.id, deps());
    expect(submits()).toHaveLength(1);
    expect(submits()[0]).toMatchObject({ aspectRatio: "1:1", medias: [] });
    expect(submits()[0].prompt).toContain("circular brand emblem for KreuzKapuze");

    finishAll();
    // Sin pedir nada: con la marca hecha salen el logo vertical y las cajas.
    await advanceBrandAssets(product.id, deps());
    expect(submits()).toHaveLength(4);
    const [, logoWeb, ...cajas] = submits();
    expect(logoWeb).toMatchObject({ aspectRatio: "3:4" });
    expect(logoWeb.medias).toHaveLength(1);
    for (const caja of cajas) {
      expect(caja.medias).toHaveLength(2);
      expect(caja.prompt).toContain("German");
      expect(caja.prompt).toContain("No product outside the box");
    }
    expect(cajas.map((c) => /variant «/.test(c.prompt))).toEqual([true, true]);

    finishAll();
    await advanceBrandAssets(product.id, deps());
    const rows = await brandAssetsOf(product.id);
    expect(rows.every((r) => r.status === "hecho" && r.photoId)).toBe(true);
    // Sin paso de aprobación: ya son el embalaje de cada variante.
    const roles = (await listProductPhotos(dueno, product.id)).map((p) => p.role).sort();
    expect(roles).toEqual(["articulo", "articulo", "embalaje", "embalaje", "logo_web", "marca"]);
    const variants = await listVariants(dueno, product.id);
    for (const v of variants) expect(v.packagingPhotoId).toBe(rows.find((r) => r.kind === "caja" && r.variantId === v.id)!.photoId);
    // Él puede corregirla después desde la ficha, como hasta ahora.
    const corregida = await generateVariantPackaging(dueno, product.id, vNegro.id, "Caja negra mate");
    expect(corregida).toMatchObject({ status: "pendiente", packagingReview: { correction: "Caja negra mate" } });
  });

  it("producto sin variantes: la caja espera a la foto del artículo subida después y la tarea la envía sola", async () => {
    const product = await makeProduct(dueno, { name: "BecherWacht" });
    await requestBrandAssets(product.id, dueno.id);
    await advanceBrandAssets(product.id, deps());
    finishAll();
    await brandAssetsSweep(deps());
    expect(submits()).toHaveLength(2); // marca y logo; la caja no tiene artículo
    expect((await brandAssetsOf(product.id)).find((r) => r.kind === "caja")).toMatchObject({ status: "pendiente", error: expect.stringContaining("artículo") });

    await addProductPhoto(dueno, product.id, PNG, "articulo");
    await brandAssetsSweep(deps());
    expect(submits()).toHaveLength(3);
    expect(submits()[2].prompt).toContain("realistic closed retail carton for BecherWacht");
    finishAll();
    await brandAssetsSweep(deps());
    const caja = (await brandAssetsOf(product.id)).find((r) => r.kind === "caja")!;
    expect(caja).toMatchObject({ status: "hecho", packagingReview: null });
    expect((await listProductPhotos(dueno, product.id)).find((p) => p.id === caja.photoId)?.role).toBe("embalaje");
  });

  it("con una caja real ya guardada no se genera otra sola (orden del 03/12/2026)", async () => {
    const product = await makeProduct(dueno);
    await addProductPhoto(dueno, product.id, PNG, "articulo");
    await addProductPhoto(dueno, product.id, Buffer.concat([PNG, Buffer.from("caja")]), "embalaje");
    await requestBrandAssets(product.id, dueno.id);
    await advanceBrandAssets(product.id, deps());
    finishAll();
    await advanceBrandAssets(product.id, deps());
    await advanceBrandAssets(product.id, deps());
    expect(submits()).toHaveLength(2);
    expect((await brandAssetsOf(product.id)).find((r) => r.kind === "caja")?.status).toBe("pendiente");
  });

  it("un envío que se quedó sin número de trabajo (reinicio) se repite pasados 10 minutos", async () => {
    const product = await makeProduct(dueno);
    await addProductPhoto(dueno, product.id, PNG, "articulo");
    await requestBrandAssets(product.id, dueno.id);
    const [marca] = (await brandAssetsOf(product.id)).filter((r) => r.kind === "marca");
    await getDb().update(schema.productBrandAssets).set({ status: "enviado", jobId: null, updatedAt: new Date(Date.now() - 11 * 60_000) }).where(eq(schema.productBrandAssets.id, marca.id));
    await advanceBrandAssets(product.id, deps());
    expect(submits()).toHaveLength(1);
    expect((await brandAssetsOf(product.id)).find((r) => r.kind === "marca")?.status).toBe("enviado");
  });

  it("un corte pasajero al subir (Higgsfield no responde) se reintenta; no se queda fallido (ZielAlarm, 24/11/2026)", async () => {
    const product = await makeProduct(dueno);
    await addProductPhoto(dueno, product.id, PNG, "articulo");
    await requestBrandAssets(product.id, dueno.id);
    hf.failNext("quoteImages", new Error("Higgsfield no responde. Inténtalo dentro de unos minutos."));
    await advanceBrandAssets(product.id, deps());
    const marca = (await brandAssetsOf(product.id)).find((r) => r.kind === "marca");
    expect(marca).toMatchObject({ status: "pendiente", attempts: 1 });
    await advanceBrandAssets(product.id, deps());
    expect((await brandAssetsOf(product.id)).find((r) => r.kind === "marca")?.status).toBe("enviado");
  });

  it("una variante nueva recibe su caja sola", async () => {
    const product = await makeProduct(dueno);
    const foto = await addProductPhoto(dueno, product.id, PNG, "articulo");
    await requestBrandAssets(product.id, dueno.id);
    expect((await brandAssetsOf(product.id)).filter((r) => r.kind === "caja").map((r) => r.variantId)).toEqual([null]);
    const v = await createVariant(dueno, product.id, { name: "Rojo", articlePhotoIds: [foto.id] });
    await brandAssetsSweep(deps());
    expect((await brandAssetsOf(product.id)).filter((r) => r.kind === "caja").map((r) => r.variantId)).toEqual([v.id]);
  });

  it("los prompts son los de Codex: solo el nombre en el logo; la caja con el texto en el idioma del país", () => {
    const product = { name: "KreuzKapuze", summary: "Sudadera", niche: "Streetwear cristiano", language: "de" };
    expect(marcaPrompt(product, {})).toContain("Exactly one text: KreuzKapuze. No slogan, no descriptor");
    expect(cajaPrompt(product, { descriptor: "Hoodie" }, "Blanco")).toContain("small German descriptor «Hoodie»");
    expect(cajaPrompt(product, {}, null)).not.toContain("descriptor «");
  });
});
