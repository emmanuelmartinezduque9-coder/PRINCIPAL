import { handle } from "@/server/http";
import { uploadChatFile } from "@/server/chat-files";
export async function PUT(request: Request) {
  return handle(async (user) => {
    return Response.json(await uploadChatFile(request, user!.id));
  });
}
