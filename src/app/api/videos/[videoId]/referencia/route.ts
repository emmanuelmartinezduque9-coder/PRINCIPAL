import { handle } from "@/server/http";
import { referenceUrlFor } from "@/server/videos/reference";

const parseId = (value: string) => (/^[1-9]\d{0,15}$/.test(value) ? Number(value) : Number.NaN);

/** Abre la referencia guardada tras comprobar el acceso al vídeo. */
export async function GET(_request: Request, { params }: { params: Promise<{ videoId: string }> }) {
  return handle(async (user) => {
    const { videoId } = await params;
    const location = await referenceUrlFor(user!, parseId(videoId));
    return new Response(null, { status: 302, headers: { Location: location, "Cache-Control": "private, no-store" } });
  });
}
