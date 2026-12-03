import { handle } from "@/server/http";
import { adaptationSource } from "@/server/videos/adaptacion-cuentas";

const parseId = (value: string) => (/^[1-9]\d{0,15}$/.test(value) ? Number(value) : Number.NaN);

/** Solo selección de tomas y resumen: el servidor vuelve a resolver la instantánea al crear el destino. */
export async function GET(_request: Request, { params }: { params: Promise<{ videoId: string }> }) {
  return handle(async (user) => {
    const { videoId } = await params;
    const source = await adaptationSource(user!, parseId(videoId));
    const result = source.analysis.result as Record<string, unknown> | null;
    return Response.json({ songId: source.songId, clipModel: source.tramos[0]?.model ?? null, snapshotSha256: source.snapshotSha256, tramos: source.tramos.map(({ kind, index }) => ({ kind, index })), mechanics: result?.mecanica ?? null });
  });
}
