import fs from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { getDb, schema } from "../src/db/client";
import { truncateAll } from "./helpers/global-setup";
import { hash, type Catalog } from "../src/server/concept-library/catalog";
import { conceptsForProduct, selectConceptSnapshot } from "../src/server/concept-library/selection";
import { addVideoToBatch, createBatch, duplicateBatchVideo } from "../src/server/videos/batches";
import { getVideoFor } from "../src/server/videos/videos";
import { makeProduct, makeUser } from "./helpers/fixtures";
import { importConceptCatalog, listConceptLibrary, seedConceptLibrary } from "../src/server/concept-library/store";
const catalog = JSON.parse(fs.readFileSync("reglas/biblioteca-conceptos.json", "utf8")) as Catalog;

beforeEach(truncateAll);
describe("biblioteca: PostgreSQL", () => {
  it("carga el JSON sin SSD y repetir/concurrir no duplica versiones", async () => {
    const counts = await Promise.all([seedConceptLibrary(), seedConceptLibrary()]);
    expect(counts.reduce((a, b) => a + b, 0)).toBe(catalog.versions.length);
    expect(await seedConceptLibrary()).toBe(0);
    const visible = await listConceptLibrary(1);
    expect(visible.every((v) => v.sourceAccount === null)).toBe(true);
  });
  it("mantiene una versión anterior cuando cambia el prompt e impide ver activos privados ajenos", async () => {
    await importConceptCatalog(catalog);
    const [owner, other] = await getDb().insert(schema.users).values([
      { email: "biblioteca-owner@example.test", name: "Dueño", passwordHash: "no-login", role: "dueno" },
      { email: "biblioteca-other@example.test", name: "Otro", passwordHash: "no-login", role: "dueno" },
    ]).returning();
    const privateVersion = catalog.versions.find((v) => v.sourceAccount)!;
    await getDb().update(schema.conceptTemplates).set({ ownerId: owner.id }).where(eq(schema.conceptTemplates.id, privateVersion.id));
    expect((await listConceptLibrary(owner.id)).some((v) => v.id === privateVersion.id)).toBe(true);
    expect((await listConceptLibrary(other.id)).some((v) => v.id === privateVersion.id)).toBe(false);
    const updated = structuredClone(catalog);
    const v = updated.versions[0];
    const oldId = v.id;
    v.originalPrompt += "\nCorrección de prueba";
    v.promptHash = hash(v.originalPrompt);
    v.id = v.version = hash(JSON.stringify({ family: v.family, promptHash: v.promptHash, sourceAccount: v.sourceAccount }));
    expect(await importConceptCatalog(updated)).toBe(1);
    const [old] = await getDb().select().from(schema.conceptTemplates).where(eq(schema.conceptTemplates.id, oldId));
    expect(old.originalPrompt).toBe(catalog.versions[0].originalPrompt);
    // La reimportación no borra la asignación privada existente.
    await importConceptCatalog(catalog);
    const [assigned] = await getDb().select().from(schema.conceptTemplates).where(eq(schema.conceptTemplates.id, privateVersion.id));
    expect(assigned.ownerId).toBe(owner.id);
  });
  it("congela la versión literal en el vídeo y su duplicado, sin referencia pendiente ni sustitución al cambiar catálogo", async () => {
    await importConceptCatalog(catalog);
    const owner = await makeUser("dueno");
    const product = await makeProduct(owner, { name: "EisWerk Alemania", language: "de", countries: ["DE"] });
    const batch = await createBatch(owner, "Biblioteca");
    const original = catalog.versions.find((v) => v.family === "1,2,3" && v.sourceAccount === null)!;
    const video = await addVideoToBatch(owner, batch.id, { productId: product.id, avatarPhotoId: null, avatarMode: "nadie", kind: "adaptacion_concepto", conceptVersion: original.version, conceptScope: "completo", note: "Una persona en casa.\nConservar variante exacta." });
    expect(video).toMatchObject({ referenceStatus: "not_required", clipModel: "muse_video_2_0", note: "Una persona en casa.\nConservar variante exacta.", conceptSnapshot: { template: original, scope: "completo" } });
    const hook = await addVideoToBatch(owner, batch.id, { productId: product.id, avatarPhotoId: null, avatarMode: "nadie", kind: "solo_gancho", hookSeconds: 6, conceptVersion: original.version, conceptScope: "solo_gancho" });
    expect(hook.kind).toBe("solo_gancho");
    expect(hook.conceptSnapshot?.scope).toBe("solo_gancho");
    const changed = { ...original, originalPrompt: "Cambio posterior ajeno al encargo" };
    await getDb().update(schema.conceptTemplates).set({ definition: changed }).where(eq(schema.conceptTemplates.id, original.id));
    expect((await getVideoFor(owner, video.id)).conceptSnapshot?.template.originalPrompt).toBe(original.originalPrompt);
    const duplicate = await duplicateBatchVideo(owner, batch.id, video.id);
    expect(duplicate.conceptSnapshot).toEqual(video.conceptSnapshot);
    expect(duplicate.referenceStatus).toBe("not_required");

  });
  it("autoriza el destino antes de listar o congelar y no permite usar versiones privadas de otro propietario", async () => {
    await importConceptCatalog(catalog);
    const owner = await makeUser("colaborador");
    const other = await makeUser("colaborador");
    const product = await makeProduct(owner);
    const otherProduct = await makeProduct(other);
    const privateVersion = catalog.versions.find((v) => v.sourceAccount)!;
    await getDb().update(schema.conceptTemplates).set({ ownerId: owner.id }).where(eq(schema.conceptTemplates.id, privateVersion.id));
    await expect(conceptsForProduct(other, product.id)).rejects.toMatchObject({ status: 404 });
    expect((await conceptsForProduct(other, otherProduct.id)).versions.some((v) => v.id === privateVersion.id)).toBe(false);
    await expect(selectConceptSnapshot(other, otherProduct.id, privateVersion.version, "completo")).rejects.toMatchObject({ status: 404 });
    const specialized = catalog.versions.find((v) => v.sourceAccount === null && v.compatibility.mode === "specialized")!;
    await expect(selectConceptSnapshot(owner, product.id, specialized.version, "completo")).rejects.toMatchObject({ status: 400 });
  });

});
