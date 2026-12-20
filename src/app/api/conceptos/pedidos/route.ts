import { handle } from "@/server/http";
import { pedir, pedidosVisibles, reintentar } from "@/server/panel/pedidos";

export function GET() {
  return handle(async user => Response.json(await pedidosVisibles(user!)));
}

export function POST(request: Request) {
  return handle(async user => {
    const datos = await request.json().catch(() => null);
    return Response.json(datos?.reintentar ? await reintentar(user!, datos.reintentar) : await pedir(user!, datos));
  });
}
