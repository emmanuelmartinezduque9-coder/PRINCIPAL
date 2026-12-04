import fs from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { getDb, schema } from "../src/db/client";
import { truncateAll } from "./helpers/global-setup";
import { hash, type Catalog } from "../src/server/concept-library/catalog";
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
});
