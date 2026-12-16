import { handle } from "@/server/http";
import { changeRequest } from "@/server/chat-requests";
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async (user) => {
    const id = Number((await params).id);
    return Response.json(await changeRequest(id, { user: user!, cancel: true }));
  });
}
