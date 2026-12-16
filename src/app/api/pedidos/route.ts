import { handle } from "@/server/http";
import { listRequests, createRequest } from "@/server/chat-requests";
export async function GET() {
  return handle(async (user) => {
    return Response.json(await listRequests(user!));
  });
}
export async function POST(request: Request) {
  return handle(async (user) => {
    const body = await request.json().catch(() => null);
    return Response.json(await createRequest(user!, body), { status: 201 });
  });
}
