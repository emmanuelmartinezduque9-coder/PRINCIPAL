import { getPool } from "../src/db/client";
import { importar } from "../src/server/panel/importar";

try {
  const i = process.argv.indexOf("--carpeta");
  if (i < 0 || !process.argv[i + 1] || !process.env.DATABASE_URL) throw new Error();
  console.log(JSON.stringify(await importar(process.argv[i + 1], process.argv.includes("--ver"))));
} catch {
  console.error("No se completó la importación. Revisa DATABASE_URL, el dueño, --carpeta, los archivos y el almacén.");
  process.exitCode = 1;
} finally {
  if (process.env.DATABASE_URL) await getPool().end();
}
