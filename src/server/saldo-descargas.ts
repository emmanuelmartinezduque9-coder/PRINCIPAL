import { ErrorScrapeCreators, saldo, scrapeCreatorsReady } from "@/connectors/scrapecreators/client";
import { getSetting, setSetting, schema, type Db } from "@/db/client";

const clave = "scrapecreators.saldo";

export async function apuntarError(error: unknown, db: Pick<Db, "insert">) {
  if (!(error instanceof ErrorScrapeCreators) || !["clave", "sin_saldo"].includes(error.motivo)) return;
  const value = { mensaje: error.message, fecha: Date.now() };
  await db.insert(schema.settings).values({ key: clave, value })
    .onConflictDoUpdate({ target: schema.settings.key, set: { value, updatedAt: new Date() } });
}

export async function estadoDescargas() {
  if (!scrapeCreatorsReady()) return "Falta la clave de ScrapeCreators";
  const ultimo = await getSetting<{ mensaje: string; fecha: number }>(clave);
  if (ultimo && Date.now() - ultimo.fecha < 600_000) return ultimo.mensaje;
  let mensaje;
  try {
    const quedan = await saldo();
    mensaje = quedan ? `Conectado · quedan ${quedan} descargas` : new ErrorScrapeCreators("sin_saldo").message;
  } catch (error) {
    mensaje = error instanceof ErrorScrapeCreators && error.motivo !== "no_disponible" ? error.message : "No se pudo consultar el saldo.";
  }
  await setSetting(clave, { mensaje, fecha: Date.now() });
  return mensaje;
}
