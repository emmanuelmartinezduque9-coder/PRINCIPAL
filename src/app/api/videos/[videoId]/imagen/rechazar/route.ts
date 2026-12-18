import { porTomas } from "@/lib/video-por-tomas";
import { redoFromCard } from "@/server/videos/owner-redo";
import { getVideoFor } from "@/server/videos/videos";
import "@/jobs/video-jobs"; // define `lote.avanzar`
import { rejectFrame } from "@/server/videos/frame";
import { kickVideo } from "@/server/videos/autopilot";
import { handle, HttpError } from "@/server/http";
import { tramoKind, tramoParam } from "@/server/videos/tramos";

const parseId = (value: string) => (/^[1-9]\d{0,15}$/.test(value) ? Number(value) : Number.NaN);

/** Rechaza la última ronda de la imagen inicial con un motivo de una línea (`reason`). Con un clip ya enviado, 409. */
export async function POST(request: Request, { params }: { params: Promise<{ videoId: string }> }) {
  return handle(async (user) => {
    const { videoId } = await params;
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    // Con varios sitios en la referencia, `tramo` dice de qué sitio es la apertura (0 o nada: la inicial).
    const tramo = tramoParam(body?.tramo);
    if (Number.isNaN(tramo)) throw new HttpError(400, "Sitio no válido.");
    const current = await getVideoFor(user!, parseId(videoId));
    if (porTomas(current.kind)) {
      const { currentShots } = await import("@/server/videos/desde-cero");
      if ((await currentShots(current))?.some(s => s.sceneIndex !== undefined)) {
        await redoFromCard(user!, current.batchId, current.id, "frame", { sceneIndex: tramo, text: body?.reason });
        await kickVideo(current.id);
        return Response.json({ ok: true });
      }
    }
    if (body?.redo === true && tramo === 0) {
      const video = await getVideoFor(user!, parseId(videoId));
      await redoFromCard(user!, video.batchId, video.id, "frame", body.reason);
      return Response.json({ ok: true });
    }
    await rejectFrame(user!, parseId(videoId), typeof body?.reason === "string" ? body.reason : "", tramoKind("frame", tramo));
    // Si el vídeo es de un lote que va solo: con todas aprobadas empiezan los clips; un rechazo espera la corrección del dueño.
    await kickVideo(parseId(videoId));
    return Response.json({ ok: true });
  });
}
