import { handle } from "@/server/http";
import { macSessionWarning } from "@/server/claude-mac";

export async function GET() {
  return handle(async (user) => Response.json({ warning: await macSessionWarning(user!) }), { role: "dueno" });
}
