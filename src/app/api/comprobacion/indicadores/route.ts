import { handle } from "@/server/http";
import { indicators } from "@/server/videos/comprobacion";

export async function GET() {
  return handle(async (user) => Response.json(await indicators(user!)));
}
