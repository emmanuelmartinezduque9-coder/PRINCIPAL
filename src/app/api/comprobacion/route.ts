import { handle } from "@/server/http";
import { videoChecks } from "@/server/videos/comprobacion";

/** «Lo que pediste» frente a «Lo que se hizo»: `?video=<id>` o `?lote=<id>`. Solo lee. */
export async function GET(request: Request) {
  return handle(async (user) => {
    const params = new URL(request.url).searchParams;
    const videoId = Number(params.get("video")) || undefined;
    const batchId = Number(params.get("lote")) || undefined;
    return Response.json(await videoChecks(user!, { videoId, batchId }));
  });
}
