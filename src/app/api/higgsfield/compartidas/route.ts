import { handle } from "@/server/http";
import { sharedHiggsfieldStatuses } from "@/server/higgsfield";

export async function GET() {
  return handle(async owner => Response.json(await sharedHiggsfieldStatuses(owner!), {
    headers: { "Cache-Control": "no-store" },
  }), { role: "dueno" });
}
