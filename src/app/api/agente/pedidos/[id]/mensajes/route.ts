import { handle } from "@/server/http";
import { requireChat, changeRequest } from "@/server/chat-requests";
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(
    async () => {
      await requireChat(request);
      const id = Number((await params).id);
      const body = await request.json().catch(() => null);
      return Response.json(await changeRequest(id, { chat: body }));
    },
    { public: true },
  );
}
