import { beforeEach, describe, expect, it } from "vitest";
import { SAMPLE_IMAGE_URL } from "@/connectors/higgsfield/fake";
import { getDb, schema } from "@/db/client";
import { boxDesignClause, packagingRequest } from "@/server/packaging";
import { addProductPhoto } from "@/server/photos";
import { createProductFromLink, designClause, designNotesInstructions, parseDesignNotes, restartIntake } from "@/server/product-intake";
import { makeProduct, makeUser } from "./helpers/fixtures";
import { truncateAll } from "./helpers/global-setup";

const PNG = Buffer.from(SAMPLE_IMAGE_URL.split(",")[1], "base64");

beforeEach(truncateAll);

describe("especificaciones de diseño al crear un producto", () => {
  it("se limpian, se aceptan vacías y rechazan lo que no es texto o es demasiado largo", () => {
    expect(parseDesignNotes(undefined)).toBeNull();
    expect(parseDesignNotes("   ")).toBeNull();
    expect(parseDesignNotes("  Diseño de Gucci  ")).toBe("Diseño de Gucci");
    expect(() => parseDesignNotes(42)).toThrow();
    expect(() => parseDesignNotes("x".repeat(1501))).toThrow();
  });

  it("mandan en las instrucciones del alta, en el mockup y en la caja", () => {
    const sin = designNotesInstructions(null).join("\n");
    expect(sin).toContain("Sin especificaciones");
    const con = designNotesInstructions("El bolso con diseño de Gucci en vez de Louis Vuitton").join("\n");
    expect(con).toContain("Gucci en vez de Louis Vuitton");
    expect(con).toContain("mandan sobre la referencia");
    expect(con).toContain("cajaEstilo");
    expect(designClause(null)).toBe("");
    expect(designClause({ disenoPedido: "GG monogram canvas, green-red-green stripe" })).toContain("GG monogram canvas");
    expect(boxDesignClause({ notes: null, boxStyle: null })).toBe("");
    expect(boxDesignClause({ notes: "caja estilo Gucci", boxStyle: "Luxury beige box with green-red stripe" })).toContain("Luxury beige box");
  });

  it("se guardan con el alta, se conservan al volver a analizar y llegan al prompt de la caja", async () => {
    const user = await makeUser("dueno");
    const { product, intake } = await createProductFromLink(user, { url: "https://example.com/bolso", country: "DE", designNotes: "Diseño de Gucci, caja a juego" });
    expect(intake.designNotes).toBe("Diseño de Gucci, caja a juego");
    const again = await restartIntake(user, product.id);
    expect(again.designNotes).toBe("Diseño de Gucci, caja a juego");
    const cleared = await restartIntake(user, product.id, { designNotes: "" });
    expect(cleared.designNotes).toBeNull();

    const other = await makeProduct(user, { name: "TaschenGlanz", language: "de" });
    await getDb().insert(schema.productIntakes).values({ productId: other.id, url: "https://example.com/x", kind: "web", country: "DE", createdBy: user.id, status: "listo", designNotes: "Estilo Gucci", result: { cajaEstilo: "Luxury Gucci-style box" } });
    await addProductPhoto(user, other.id, Buffer.concat([PNG, Buffer.from("a")]), "articulo");
    await addProductPhoto(user, other.id, Buffer.concat([PNG, Buffer.from("b")]), "marca");
    const request = await packagingRequest(user, other, null);
    expect(request.prompt).toContain("Luxury Gucci-style box");
    expect(request.prompt).toContain("Estilo Gucci");
  });
});
