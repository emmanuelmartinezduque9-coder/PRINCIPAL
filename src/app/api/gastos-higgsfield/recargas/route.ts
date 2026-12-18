import { handle } from "@/server/http";
import { gastoPorRecargas } from "@/server/videos/gastos-higgsfield";

/** Gasto de una cuenta de Higgsfield repartido por recargas, con las generaciones de cada una. Solo el dueño. */
export async function GET(request: Request) {
  return handle(async (user) => {
    const cuenta = new URL(request.url).searchParams.get("cuenta") ?? "";
    return Response.json({ recargas: await gastoPorRecargas(user!, cuenta) }, { headers: { "Cache-Control": "no-store" } });
  });
}
