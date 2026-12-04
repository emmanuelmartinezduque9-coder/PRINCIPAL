import fs from "node:fs/promises";
import path from "node:path";
import { and, eq, isNull, or } from "drizzle-orm";
import { getDb, type Db, schema } from "../../db/client";
import { validateCatalog, type Catalog } from "./catalog";

/** Importación transaccional e inmutable. Las versiones antiguas nunca se actualizan ni eliminan. */
export async function importConceptCatalog(catalog: Catalog, db: Db = getDb()): Promise<number> {
  validateCatalog(catalog);
  return db.transaction(async (tx) => {
    let inserted = 0;
    for (let i = 0; i < catalog.versions.length; i += 50) {
      const values = catalog.versions.slice(i, i + 50).map((v) => ({
        id: v.id, family: v.family, name: v.name, type: v.type, version: v.version,
        promptHash: v.promptHash, originalPrompt: v.originalPrompt, sourceAccount: v.sourceAccount,
        ownerId: null, definition: v,
      }));
      const added = await tx.insert(schema.conceptTemplates).values(values).onConflictDoNothing().returning({ id: schema.conceptTemplates.id });
      inserted += added.length;
    }
    return inserted;
  });
}

/** Producción no necesita el SSD: usa exclusivamente el artefacto del repositorio. */
export async function seedConceptLibrary(db: Db = getDb()): Promise<number> {
  const catalog = JSON.parse(await fs.readFile(path.resolve(process.cwd(), "reglas/biblioteca-conceptos.json"), "utf8")) as Catalog;
  return importConceptCatalog(catalog, db);
}

/** ownerId procede del producto autorizado; 0 es el usuario local sin sesión. Nunca del cuerpo HTTP. */
export async function listConceptLibrary(ownerId: number, db: Db = getDb()) {
  if (!Number.isSafeInteger(ownerId) || ownerId < 0) throw new Error("Propietario obligatorio");
  const t = schema.conceptTemplates;
  return db.select().from(t).where(or(
    and(isNull(t.sourceAccount), isNull(t.ownerId)),
    eq(t.ownerId, ownerId),
  )).orderBy(t.family, t.name, t.version);
}
