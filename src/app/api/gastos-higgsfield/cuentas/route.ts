import { handle } from "@/server/http";
import { cuentasHiggsfield, gastoDeCuenta, rangoDe, type Periodo } from "@/server/videos/gastos-higgsfield";

const PERIODOS: Periodo[] = ["hoy", "7d", "mes", "rango"];

/** Las cuentas de Higgsfield conectadas. Con `cuenta`, lo gastado con ella en el periodo, cobro a cobro. Solo el dueño. */
export async function GET(request: Request) {
  return handle(async (user) => {
    const url = new URL(request.url);
    const cuenta = url.searchParams.get("cuenta");
    const headers = { "Cache-Control": "no-store" };
    if (!cuenta) return Response.json({ cuentas: await cuentasHiggsfield(user!) }, { headers });
    const pedido = url.searchParams.get("periodo") as Periodo | null;
    const periodo = pedido && PERIODOS.includes(pedido) ? pedido : "mes";
    const rango = rangoDe(periodo, new Date(), url.searchParams.get("desde"), url.searchParams.get("hasta"));
    return Response.json(await gastoDeCuenta(user!, cuenta, rango), { headers });
  });
}
