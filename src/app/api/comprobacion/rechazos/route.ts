import { handle } from "@/server/http";
import { rejectionUses } from "@/server/videos/comprobacion";

export async function GET() {
  return handle(async (user) => Response.json(await rejectionUses(user!)));
}
