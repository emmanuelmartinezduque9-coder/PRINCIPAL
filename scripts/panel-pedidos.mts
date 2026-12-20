import { eq } from "drizzle-orm";
import { getDb, getPool, schema } from "../src/db/client";

const p = schema.panelPedidos;
try {
  const [accion, id, estado] = process.argv.slice(2);
  if (!accion) {
    const lista = await getDb().select().from(p).where(eq(p.estado, "nuevo")).orderBy(p.id);
    console.log(JSON.stringify(lista, null, 2));
  } else {
    if (accion !== "--estado" || !Number.isSafeInteger(Number(id)) || !["nuevo", "en_marcha", "entregado", "cancelado"].includes(estado)) throw new Error();
    const [fila] = await getDb().update(p).set({ estado, updatedAt: new Date() }).where(eq(p.id, Number(id))).returning({ id: p.id, estado: p.estado });
    if (!fila) throw new Error();
    console.log(JSON.stringify(fila));
  }
} catch {
  console.error("No se pudieron consultar o cambiar los pedidos. Uso opcional --estado <id> <nuevo|en_marcha|entregado|cancelado>.");
  process.exitCode = 1;
} finally {
  if (process.env.DATABASE_URL) await getPool().end();
}
