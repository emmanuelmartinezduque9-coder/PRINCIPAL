import { handle, HttpError } from "@/server/http";
import { marcarAvisados } from "@/server/videos/gastos-higgsfield";

/** Marca como vistos los avisos de gasto excesivo de esos vídeos (no vuelven a salir). */
export async function POST(request: Request) {
  return handle(async (user) => {
    const body = (await request.json().catch(() => null)) as { videoIds?: unknown } | null;
    if (!body || !Array.isArray(body.videoIds)) throw new HttpError(400, "Faltan los vídeos");
    await marcarAvisados(user!, body.videoIds.map(Number));
    return Response.json({ ok: true });
  });
}
