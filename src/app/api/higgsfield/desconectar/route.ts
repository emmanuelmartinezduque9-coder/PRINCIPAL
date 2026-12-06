import { handle } from "@/server/http";
import { disconnectHiggsfield, sharedSlotFrom } from "@/server/higgsfield";

/** Desconecta el Higgsfield de quien lo pide: revoca en Higgsfield si se puede y borra siempre aquí. */
export async function POST(request?: Request) {
  return handle(async (user) => {
    await disconnectHiggsfield(user!, sharedSlotFrom(request));
    return Response.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
  });
}
