import { handle } from "@/server/http";
import { updateCaseProposal } from "@/server/videos/aprendizaje/ejemplos";

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const input = await request.json().catch(() => null);
    await updateCaseProposal(Number((await params).id), input?.status);
    return Response.json({ ok: true });
  }, { role: "dueno" });
}
