import { handle } from "@/server/http";
import { gastoPorCuenta, rangoDe, type Periodo } from "@/server/videos/gastos-higgsfield";

const PERIODOS: Periodo[] = ["hoy", "7d", "mes", "rango"];

/** Gasto real de cada cuenta de Higgsfield conectada, según su historial. Solo el dueño. */
export async function GET(request: Request) {
  return handle(async (user) => {
    const url = new URL(request.url);
    const pedido = url.searchParams.get("periodo") as Periodo | null;
    const periodo = pedido && PERIODOS.includes(pedido) ? pedido : "mes";
    const rango = rangoDe(periodo, new Date(), url.searchParams.get("desde"), url.searchParams.get("hasta"));
    return Response.json({ cuentas: await gastoPorCuenta(user!, rango) }, { headers: { "Cache-Control": "no-store" } });
  });
}
