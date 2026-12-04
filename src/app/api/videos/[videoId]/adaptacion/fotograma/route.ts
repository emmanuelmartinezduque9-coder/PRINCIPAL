import { handle } from "@/server/http";
import { readAdaptationShotFrame } from "@/server/videos/adaptation-reference";

export async function GET(request: Request, { params }: { params: Promise<{ videoId: string }> }) {
  return handle(async (user) => {
    const { videoId } = await params;
    const query = new URL(request.url).searchParams;
    const data = await readAdaptationShotFrame(user!, Number(videoId), Number(query.get("version")), Number(query.get("ms")));
    return new Response(new Uint8Array(data), { headers: { "Content-Type": "image/jpeg", "Cache-Control": "private, max-age=3600" } });
  });
}
