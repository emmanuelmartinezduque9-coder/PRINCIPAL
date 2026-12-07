import { HttpError } from "@/server/http";
import { claveConector, firmaValida } from "@/server/muse/acceso";
import { montajeParaDescarga } from "@/server/muse/lotes";
import { openEditStream } from "@/server/videos/edits";

/**
 * Descarga de un vídeo montado con el enlace firmado que da `videos_listos` (válido 7 días). Sin sesión: la firma
 * (HMAC con la clave del conector) es el permiso, y solo vale para ese montaje.
 */
export async function GET(request: Request, { params }: { params: Promise<{ editId: string }> }) {
  const clave = claveConector();
  const raw = (await params).editId;
  const editId = /^[1-9]\d{0,15}$/.test(raw) ? Number(raw) : Number.NaN;
  const url = new URL(request.url);
  if (!clave || !Number.isSafeInteger(editId) || !firmaValida(clave, editId, url.searchParams.get("caduca"), url.searchParams.get("firma"))) {
    return Response.json({ error: "Enlace no válido o caducado. Pide otro con videos_listos." }, { status: 403 });
  }
  const edit = await montajeParaDescarga(editId);
  if (!edit) return Response.json({ error: "Vídeo no encontrado." }, { status: 404 });
  let body: ReadableStream<Uint8Array>;
  try {
    body = await openEditStream(edit);
  } catch (error) {
    if (error instanceof HttpError) return Response.json({ error: error.message }, { status: error.status });
    throw error;
  }
  return new Response(body, {
    headers: {
      "Content-Type": "video/mp4",
      "Content-Length": String(edit.size),
      "Content-Disposition": `attachment; filename="video-${edit.videoId}-${edit.id}.mp4"`,
      "Cache-Control": "private, no-store",
    },
  });
}
