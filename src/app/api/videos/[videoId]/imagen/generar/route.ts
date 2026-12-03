import "@/jobs/video-jobs"; // define `video.enviar`, que encola pedir la generación
import "@/server/videos/frame"; // registra cómo se construye la petición de la imagen
import { handle } from "@/server/http";
import { requestGeneration } from "@/server/videos/generations";

const parseId = (value: string) => (/^[1-9]\d{0,15}$/.test(value) ? Number(value) : Number.NaN);

/** Encola directamente, sin cotizar. */
export async function POST(request: Request, { params }: { params: Promise<{ videoId: string }> }) {
  return handle(async (user) => {
    const { videoId } = await params;
    return Response.json(await requestGeneration(user!, parseId(videoId), "frame", {}), { status: 202 });
  });
}
