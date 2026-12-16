import { handle } from "@/server/http";
import { getRequest } from "@/server/chat-requests";
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async (user) => {
    const id = Number((await params).id);
    return Response.json(await getRequest(id, user!));
  });
}
