import { handle } from "@/server/http";
import { rangoDe, resumenGastos, type Periodo } from "@/server/videos/gastos-higgsfield";

const PERIODOS: Periodo[] = ["hoy", "7d", "mes", "rango"];

/** «Gastos Higgsfield»: totales del periodo, tabla por vídeo e imágenes de producto. Solo el dueño. */
export async function GET(request: Request) {
  return handle(async (user) => {
    const url = new URL(request.url);
    const pedido = url.searchParams.get("periodo") as Periodo | null;
    const periodo = pedido && PERIODOS.includes(pedido) ? pedido : "mes";
    const rango = rangoDe(periodo, new Date(), url.searchParams.get("desde"), url.searchParams.get("hasta"));
    return Response.json(await resumenGastos(user!, rango), { headers: { "Cache-Control": "no-store" } });
  });
}
