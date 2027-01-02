import { handle } from "@/server/http";
import { listar, pedir } from "@/server/pilares";

export function GET() {
  return handle(async user => Response.json(await listar(user!)));
}

export function POST(request: Request) {
  return handle(async user => Response.json(await pedir(user!, await request.json().catch(() => null)), { status: 202 }));
}
