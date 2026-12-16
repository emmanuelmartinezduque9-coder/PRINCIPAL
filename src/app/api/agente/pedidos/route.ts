import { handle } from "@/server/http";
import { requireChat, pendingRequests } from "@/server/chat-requests";
export async function GET(request: Request) {
  return handle(
    async () => {
      await requireChat(request);
      return Response.json(await pendingRequests());
    },
    { public: true },
  );
}
