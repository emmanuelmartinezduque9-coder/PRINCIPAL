import { handle } from "@/server/http";
import { requireChat, getRequest } from "@/server/chat-requests";
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(
    async () => {
      await requireChat(request);
      const id = Number((await params).id);
      return Response.json(await getRequest(id));
    },
    { public: true },
  );
}
