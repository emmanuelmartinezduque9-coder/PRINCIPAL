import { handle } from "@/server/http";
import { requestFile } from "@/server/chat-requests";

/** El archivo desde esta misma web: «Guardar en Fotos» del iPhone no puede leerlo del almacén. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string; messageId: string; n: string }> }) {
  return handle(async (user) => {
    const { id, messageId, n } = await params;
    const file = await requestFile(user!, Number(id), Number(messageId), Number(n));
    const source = await fetch(new URL(file.url, _request.url));
    if (!source.ok || !source.body) return Response.json({ error: "No se pudo leer el archivo." }, { status: 502 });
    return new Response(source.body, {
      headers: { "content-type": file.mime, "content-length": String(file.size), "cache-control": "private, no-store", "x-content-type-options": "nosniff" },
    });
  });
}
