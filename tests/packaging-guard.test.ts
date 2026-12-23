import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AuthUser } from "@/server/auth";
import type { Video } from "@/server/videos/videos";

const mocks = vi.hoisted(() => ({ product: vi.fn(), refs: vi.fn(), analysis: vi.fn(), variants: vi.fn(), photos: vi.fn() }));
vi.mock("@/server/photos", () => ({ listProductPhotos: mocks.photos }));
vi.mock("@/server/products", () => ({ getProductFor: mocks.product, getVideoProduct: mocks.product }));
vi.mock("@/server/variants", () => ({ listVariants: mocks.variants }));
vi.mock("@/server/videos/videos", () => ({ manifestRefsFor: mocks.refs, latestDoneAnalysis: mocks.analysis }));
import { packagingPhotosChanged, videoMissingPackaging } from "@/server/videos/packaging";

const user = { id: 1 } as AuthUser;
const video = { id: 1, productId: 2, variantId: null } as Video;
const box = { shots: [{ seen: "Abre la caja del artículo" }] };

beforeEach(() => {
  vi.clearAllMocks();
  mocks.product.mockResolvedValue({ kind: "producto" });
  mocks.analysis.mockResolvedValue({ result: box });
  mocks.variants.mockResolvedValue([{ id: 3, name: "Blanco" }]);
  mocks.photos.mockResolvedValue([]);
});

describe("protección de caja ausente", () => {
  // MuffelGrün (08/12/2026): sin variantes ni caja guardada, la imagen se inventaba la caja. Orden de Emmanuel:
  // «tiene que mantener las referencias de las cajas de los productos… que no se vuelva a repetir este error».
  it("sin variante y sin foto de embalaje, una escena con caja pregunta por la caja del producto", async () => {
    mocks.refs.mockResolvedValue({ variant: null, variantId: null, photos: [] });
    expect(await videoMissingPackaging(user, video)).toMatchObject({ variantId: null, name: "del producto" });
  });

  it("sin variante pero con foto de embalaje del producto, sigue con esa caja", async () => {
    mocks.refs.mockResolvedValue({ variant: null, variantId: null, photos: [] });
    mocks.photos.mockResolvedValue([{ id: 9, role: "embalaje" }]);
    expect(await videoMissingPackaging(user, video)).toBeNull();
  });

  it.each([null, 3])("solo bloquea una variante sin caja: selección %s", async (variantId) => {
    // Una foto genérica de embalaje no sustituye la caja de esta variante.
    mocks.refs.mockResolvedValue({ variant: { articlePhotoIds: [4], packagingPhotoId: null }, variantId: 3, photos: [{ role: "embalaje" }] });
    expect(await videoMissingPackaging(user, { ...video, variantId })).toMatchObject({ variantId: 3, name: "Blanco" });
  });

  it("una variante con caja sigue con normalidad", async () => {
    mocks.refs.mockResolvedValue({ variant: { packagingPhotoId: 5 }, variantId: 3 });
    expect(await videoMissingPackaging(user, video)).toBeNull();
  });

  it.each([null, { shots: [{ seen: "Mujer con rizador", action: "Se peina" }] }])("sin escena con caja no consulta las referencias: %j", async (result) => {
    expect(await videoMissingPackaging(user, video, result)).toBeNull();
    expect(mocks.refs).not.toHaveBeenCalled();
    expect(mocks.analysis).not.toHaveBeenCalled();
  });

  it("una canción no requiere caja", async () => {
    mocks.product.mockResolvedValue({ kind: "cancion" });
    expect(await videoMissingPackaging(user, video)).toBeNull();
    expect(mocks.refs).not.toHaveBeenCalled();
  });

  it("una foto sin variante no añade respuestas internas ni toca vídeos", async () => {
    await expect(packagingPhotosChanged(2, null, 5, {} as Parameters<typeof packagingPhotosChanged>[3])).resolves.toBeUndefined();
  });
});
