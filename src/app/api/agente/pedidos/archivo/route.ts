import { handle } from "@/server/http";
import { requireChat } from "@/server/chat-requests";
import { uploadChatFile } from "@/server/chat-files";
export async function PUT(request: Request) {
  return handle(
    async () => {
      await requireChat(request);
      return Response.json(await uploadChatFile(request, "chat"));
    },
    { public: true },
  );
}
