import { handle } from "@/server/http";
import { detalleGastosVideo } from "@/server/videos/gastos-higgsfield";

/** Cada ronda y generación de un vídeo con su miniatura, modelo, estado y créditos. Solo el dueño. */
export async function GET(_request: Request, { params }: { params: Promise<{ videoId: string }> }) {
  return handle(async (user) => {
    const { videoId } = await params;
    const id = /^[1-9]\d{0,15}$/.test(videoId) ? Number(videoId) : Number.NaN;
    return Response.json({ generaciones: await detalleGastosVideo(user!, id) }, { headers: { "Cache-Control": "no-store" } });
  });
}
