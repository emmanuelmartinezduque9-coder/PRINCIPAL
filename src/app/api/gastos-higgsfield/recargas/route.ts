import { handle } from "@/server/http";
import { cobrosDeRecarga, gastoPorRecargas } from "@/server/videos/gastos-higgsfield";

/**
 * Gasto de una cuenta de Higgsfield repartido por recargas. Con `recarga`, todos los cobros de esa recarga
 * (dentro y fuera de la app) con su enlace. Solo el dueño.
 */
export async function GET(request: Request) {
  return handle(async (user) => {
    const url = new URL(request.url);
    const cuenta = url.searchParams.get("cuenta") ?? "";
    const recarga = url.searchParams.get("recarga");
    const body = recarga ? { cobros: await cobrosDeRecarga(user!, cuenta, recarga) } : { recargas: await gastoPorRecargas(user!, cuenta) };
    return Response.json(body, { headers: { "Cache-Control": "no-store" } });
  });
}
