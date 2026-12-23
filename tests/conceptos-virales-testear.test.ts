import { beforeEach, describe, expect, it, vi } from "vitest";
import { HttpError } from "@/server/http";
import type { AuthUser } from "@/server/auth";

const mocks = vi.hoisted(() => ({
  list: vi.fn(), product: vi.fn(), variant: vi.fn(), batch: vi.fn(), add: vi.fn(),
}));
vi.mock("@/db/client", async () => ({
  schema: await import("@/db/schema"),
  getDb: () => ({ select: () => ({ from: () => ({ where: () => ({ orderBy: mocks.list }) }) }) }),
}));
vi.mock("@/server/products", () => ({ getProductFor: mocks.product }));
vi.mock("@/server/videos/videos", () => ({ checkVariantChoice: mocks.variant }));
vi.mock("@/server/videos/batches", () => ({ createBatch: mocks.batch, addVideoToBatch: mocks.add, discardEmptyBatch: async () => {} }));
import { testProduct } from "@/server/viral-concepts";

const user = { id: 8, role: "colaborador" } as AuthUser;
const concept = (id: number) => ({ id, name: `Concepto ${id}`, notes: "Conservar el final.", referenceUrls: [`https://www.instagram.com/reel/${id}/`, "https://www.instagram.com/reel/otro/"], active: true, position: id });

describe("testear producto con el flujo normal", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.product.mockResolvedValue({ id: 12, name: "Producto" });
    mocks.variant.mockResolvedValue(24);
    mocks.list.mockResolvedValue([concept(1), concept(2), concept(3)]);
    mocks.batch.mockResolvedValue({ id: 40 });
    mocks.add.mockResolvedValue({ id: 50 });
  });
  it("crea un vídeo por concepto con su primer enlace, producto y variante autorizados", async () => {
    const result = await testProduct(user, { productId: 12, variantId: 24, conceptIds: [3, 1], songId: 7 });
    expect(mocks.product).toHaveBeenCalledWith(user, 12);
    expect(mocks.variant).toHaveBeenCalledWith(user, 12, 24);
    expect(mocks.batch).toHaveBeenCalledWith(user, expect.stringMatching(/^Test Producto · \d{2}\/\d{2}\/\d{4}$/));
    expect(mocks.add).toHaveBeenCalledTimes(2);
    expect(mocks.add).toHaveBeenNthCalledWith(1, user, 40, expect.objectContaining({ productId: 12, variantId: 24, kind: "desde_cero", linkUrl: concept(1).referenceUrls[0], avatarMode: "automatico", avatarPhotoId: null, songId: 7, adaptation: expect.stringContaining("Conservar el final.") }));
    expect(result).toEqual({ batchId: 40, created: [{ conceptId: 1, videoId: 50 }, { conceptId: 3, videoId: 50 }], failed: [] });
  });
  it("sigue después de un error individual, incluido un 409 posterior al primero", async () => {
    mocks.add.mockRejectedValueOnce(new HttpError(400, "Enlace no válido.")).mockRejectedValueOnce(new HttpError(409, "Mac desconectado.")).mockResolvedValueOnce({ id: 53 });
    expect(await testProduct(user, { productId: 12 })).toEqual({ batchId: 40, created: [{ conceptId: 3, videoId: 53 }], failed: [{ conceptId: 1, name: "Concepto 1", error: "Enlace no válido." }, { conceptId: 2, name: "Concepto 2", error: "Mac desconectado." }] });
    expect(mocks.add).toHaveBeenCalledTimes(3);
  });
  it("propaga el primer 409 y detiene los demás conceptos", async () => {
    const error = new HttpError(409, "Mac desconectado.");
    mocks.add.mockRejectedValueOnce(error);
    await expect(testProduct(user, { productId: 12 })).rejects.toBe(error);
    expect(mocks.add).toHaveBeenCalledTimes(1);
  });
  it("rechaza productos o variantes ajenos antes de crear el lote", async () => {
    mocks.product.mockRejectedValueOnce(new HttpError(404, "Producto no encontrado."));
    await expect(testProduct(user, { productId: 12 })).rejects.toThrow("Producto no encontrado");
    expect(mocks.batch).not.toHaveBeenCalled();
    mocks.variant.mockRejectedValueOnce(new HttpError(400, "Variante no válida."));
    await expect(testProduct(user, { productId: 12, variantId: 99 })).rejects.toThrow("Variante no válida");
    expect(mocks.batch).not.toHaveBeenCalled();
  });
  it("sin conceptos no crea un lote vacío", async () => {
    mocks.list.mockResolvedValue([]);
    await expect(testProduct(user, { productId: 12 })).rejects.toThrow("Añade primero conceptos virales con sus enlaces.");
    expect(mocks.batch).not.toHaveBeenCalled();
  });
  it("respeta el máximo de nombre del lote con productos de 200 caracteres", async () => {
    mocks.product.mockResolvedValue({ id: 12, name: "a".repeat(200) });
    await testProduct(user, { productId: 12 });
    expect(mocks.batch.mock.calls[0][1].length).toBeLessThanOrEqual(100);
  });
});
