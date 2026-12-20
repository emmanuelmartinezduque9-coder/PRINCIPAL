import { handle } from "@/server/http";
import { entregas, servir } from "@/server/panel/descargas";

export function GET(request: Request) {
  return handle(async user => new URL(request.url).searchParams.has("video")
    ? servir(user!, request) : Response.json(await entregas(user!)));
}

export function POST(request: Request) {
  return handle(async user => servir(user!, request));
}
