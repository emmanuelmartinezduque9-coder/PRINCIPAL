import { after } from "next/server";
import { handle } from "@/server/http";
import { archivo, cambiar, descargar, panel } from "@/server/panel/muro";

export function GET(request: Request) {
  return handle(async user => {
    const params = new URL(request.url).searchParams;
    if (params.has("id")) return archivo(user!, Number(params.get("id")), params.has("portada"));
    return Response.json(await panel(user!));
  });
}

export function POST(request: Request) {
  return handle(async user => {
    const datos = await request.json().catch(() => null);
    const fila = await cambiar(user!, datos);
    if (fila) after(() => descargar(fila, datos.accion === "reintentar"));
    return Response.json({ ok: true });
  });
}
