import "@/jobs/video-jobs"; // define `video.pinterest`
import { handle } from "@/server/http";
import { savePlacePhoto } from "@/server/videos/foto-sitio";

const parseId = (value: string) => (/^[1-9]\d{0,15}$/.test(value) ? Number(value) : Number.NaN);

/** La foto del sitio que no se encontró: `{ key, sha256 }` (la imagen se sube antes a `/api/referencias`). Solo quien creó el vídeo. */
export async function POST(request: Request, { params }: { params: Promise<{ videoId: string }> }) {
  return handle(async (user) => {
    const { videoId } = await params;
    const body = (await request.json().catch(() => null)) as { key?: unknown; sha256?: unknown } | null;
    await savePlacePhoto(user!, parseId(videoId), body ?? {});
    return Response.json({ ok: true });
  });
}
