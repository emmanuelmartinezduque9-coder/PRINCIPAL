import fs from "node:fs/promises";
import path from "node:path";
import { readSourceCatalog } from "../src/server/concept-library/import-sources";

// Sin --db solo genera el artefacto versionado: nunca toca producción implícitamente.
const rootArg = process.argv.find((arg) => arg.startsWith("--root="))?.slice(7);
const catalog = await readSourceCatalog(rootArg);
const output = path.resolve("reglas/biblioteca-conceptos.json");
const temporary = `${output}.tmp`;
await fs.writeFile(temporary, JSON.stringify(catalog, null, 2) + "\n", "utf8");
await fs.rename(temporary, output);
if (process.argv.includes("--db")) {
  const { importConceptCatalog } = await import("../src/server/concept-library/store");
  await importConceptCatalog(catalog);
  const { getPool } = await import("../src/db/client");
  await getPool().end();
}
console.log(JSON.stringify({ output, versions: catalog.versions.length, families: new Set(catalog.versions.map((v) => v.family)).size, privateVersions: catalog.versions.filter((v) => v.sourceAccount !== null).length }));
