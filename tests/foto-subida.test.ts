import { beforeEach, describe, expect, it } from "vitest";
import sharp from "sharp";
import { createFakeHiggsfield, SAMPLE_IMAGE_URL, type FakeHiggsfield } from "@/connectors/higgsfield/fake";
import { getDb, schema } from "@/db/client";
import { createGateway } from "@/llm/gateway";
import type { AuthUser } from "@/server/auth";
import { reviewUploadedPhoto } from "@/server/foto-subida";
import { addProductPhoto, listProductPhotos } from "@/server/photos";
import { advanceBrandAssets, brandAssetsOf, OFF_PROMPT, requestOffPhoto } from "@/server/product-brand-assets";
import { getProductFor } from "@/server/products";
import { fakeMessages } from "./helpers/fake-llm";
import { makeProduct, makeUser } from "./helpers/fixtures";
import { truncateAll } from "./helpers/global-setup";

const PNG = Buffer.from(SAMPLE_IMAGE_URL.split(",")[1], "base64");
const picture = (background: string) => sharp({ create: { width: 64, height: 64, channels: 3, background } }).jpeg().toBuffer();
const says = (answer: object) => {
  const fake = fakeMessages([{ text: JSON.stringify({ motivo: "", ...answer }) }]);
  return { fake, deps: { gateway: createGateway({ client: fake.client }) } };
};

describe("la foto que sube la persona manda (RautenLicht, 30/12/2026)", () => {
  let dueno: AuthUser;
  let hf: FakeHiggsfield;
  beforeEach(async () => {
    await truncateAll();
    dueno = await makeUser("dueno");
    hf = createFakeHiggsfield();
  });
  const roles = async (id: number) => Object.fromEntries((await listProductPhotos(dueno, id)).map((photo) => [photo.id, photo.role]));
  const deps = () => ({ higgsfield: hf.port, download: async () => PNG, brief: async () => ({}) });
  const submits = () => hf.calls.filter((c) => c.method === "submitImages").map((c) => (c.args as { request: { prompt: string; medias: unknown[] } }).request);
  const finishAll = () => {
    for (const id of Object.keys(hf.state.jobs)) if (hf.state.jobs[id].status === "pending") hf.state.jobs[id] = { ...hf.state.jobs[id], status: "done", urls: [`https://cdn.example/${id}.png`] };
  };
  /** Un producto cuyo dibujo y caja hizo la app. */
  async function drawnProduct(intake: { status: string; mockupStatus: string } = { status: "listo", mockupStatus: "hecho" }) {
    const product = await makeProduct(dueno, { name: "LichtProbe", summary: "Lámpara de pared con sombra" });
    const mockup = await addProductPhoto(dueno, product.id, await picture("#0000ff"));
    const marca = await addProductPhoto(dueno, product.id, await picture("#00ff00"), "marca");
    const box = await addProductPhoto(dueno, product.id, await picture("#ff0000"), "embalaje");
    await getDb().insert(schema.productIntakes).values({ productId: product.id, url: "https://x.example/p", kind: "web", country: "DE", createdBy: dueno.id, mockupPhotoId: mockup.id, ...intake });
    await getDb().insert(schema.productBrandAssets).values([
      { productId: product.id, kind: "marca", status: "hecho", photoId: marca.id },
      { productId: product.id, kind: "logo_web", status: "hecho" },
      { productId: product.id, kind: "caja", status: "hecho", photoId: box.id },
    ]);
    return { id: product.id, mockup, box };
  }

  it("aparta el dibujo malo, genera la apagada desde su foto encendida y después rehace la caja", async () => {
    const { id, mockup, box } = await drawnProduct();
    const lit = await addProductPhoto(dueno, id, await picture("#ffcc66"));
    const { fake, deps: llm } = says({ estado: "encendido", otras: [{ numero: 1, mismoDiseno: false }, { numero: 2, mismoDiseno: false }] });
    await reviewUploadedPhoto(dueno.id, id, lit.id, llm);
    expect(fake.calls).toHaveLength(1);
    // Hasta tener la apagada, la suya sigue de artículo: el producto nunca se queda sin ninguno.
    expect(await roles(id)).toMatchObject({ [mockup.id]: "otro", [box.id]: "otro", [lit.id]: "articulo" });

    await advanceBrandAssets(id, deps());
    expect(submits().map((r) => [r.prompt, r.medias.length])).toEqual([[OFF_PROMPT, 1]]); // la caja espera
    finishAll();
    await advanceBrandAssets(id, deps());
    const off = (await brandAssetsOf(id)).find((row) => row.kind === "apagado")!;
    expect(await roles(id)).toMatchObject({ [off.photoId!]: "articulo", [lit.id]: "funcionamiento" });
    expect(submits()).toHaveLength(2);
    expect(submits()[1].prompt).toContain("retail carton");
    expect((await getProductFor(dueno, id)).physicalFacts?.workMode).toBe("lampara_pared");
  });

  it("si el dibujo de la app es el mismo diseño, no aparta ni gasta nada", async () => {
    const { id, mockup, box } = await drawnProduct();
    const other = await addProductPhoto(dueno, id, await picture("#222222"));
    // La segunda respuesta es la de los dos modos (apagada y apagada).
    const fake = fakeMessages([
      { text: JSON.stringify({ motivo: "", estado: "apagado", otras: [{ numero: 1, mismoDiseno: true }, { numero: 2, mismoDiseno: true }] }) },
      { text: JSON.stringify({ motivo: "", fotos: [{ numero: 1, estado: "apagado" }, { numero: 2, estado: "apagado" }] }) },
    ]);
    await reviewUploadedPhoto(dueno.id, id, other.id, { gateway: createGateway({ client: fake.client }) });
    expect(await roles(id)).toMatchObject({ [mockup.id]: "articulo", [box.id]: "embalaje", [other.id]: "articulo" });
    await advanceBrandAssets(id, deps());
    expect(submits()).toHaveLength(0);
  });

  it("nunca aparta una foto que subió la persona, y las del alta en marcha las usa el alta", async () => {
    const { id } = await drawnProduct({ status: "analizando", mockupStatus: "pendiente" });
    const lit = await addProductPhoto(dueno, id, await picture("#ffcc66"));
    const { fake, deps: llm } = says({ estado: "encendido", otras: [] });
    await reviewUploadedPhoto(dueno.id, id, lit.id, llm);
    expect(fake.calls).toHaveLength(0);

    const manual = await makeProduct(dueno, { name: "A mano" });
    const first = await addProductPhoto(dueno, manual.id, await picture("#111111"));
    const second = await addProductPhoto(dueno, manual.id, await picture("#ffcc66"));
    const two = fakeMessages([
      { text: JSON.stringify({ motivo: "", estado: "encendido", otras: [{ numero: 1, mismoDiseno: false }] }) },
      { text: JSON.stringify({ motivo: "", fotos: [{ numero: 1, estado: "apagado" }, { numero: 2, estado: "encendido" }] }) },
    ]);
    await reviewUploadedPhoto(dueno.id, manual.id, second.id, { gateway: createGateway({ client: two.client }) });
    expect(await roles(manual.id)).toEqual({ [first.id]: "articulo", [second.id]: "funcionamiento" });
    expect(await brandAssetsOf(manual.id)).toEqual([]);
  });

  it("pedir la apagada dos veces no la paga dos veces", async () => {
    const product = await makeProduct(dueno);
    await addProductPhoto(dueno, product.id, PNG);
    await requestOffPhoto(product.id);
    await advanceBrandAssets(product.id, deps());
    await requestOffPhoto(product.id);
    await advanceBrandAssets(product.id, deps());
    expect(submits()).toHaveLength(1);
  });
});
