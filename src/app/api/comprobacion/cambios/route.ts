import { handle } from "@/server/http";
import { appliedChanges } from "@/server/videos/comprobacion";

export async function GET() {
  return handle(async (user) => Response.json(await appliedChanges(user!)));
}
