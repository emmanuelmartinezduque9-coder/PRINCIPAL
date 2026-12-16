import { HiggsfieldOAuthError, isHiggsfieldError } from "@/connectors/higgsfield";
import { handle, HttpError } from "@/server/http";
import { higgsfieldOrigin, startConnection, sharedSlotFrom } from "@/server/higgsfield";

/** Empieza la conexión de Higgsfield de quien lo pide: devuelve la dirección de autorización. */
export async function POST(request: Request) {
  return handle(async (user) => {
    // En la nube, solo con PUBLIC_URL (503 si falta): nunca con la cabecera Host.
    const origin = higgsfieldOrigin(request);
    // `?cuenta=nueva` agrega otra cuenta compartida; `?cuenta=N` vuelve a conectar una que ya está.
    const isNew = new URL(request.url).searchParams.get("cuenta") === "nueva";
    try {
      const result = await startConnection(user!, origin, isNew ? "nueva" : sharedSlotFrom(request));
      return Response.json(result, { headers: { "Cache-Control": "no-store" } });
    } catch (error) {
      if (error instanceof HiggsfieldOAuthError) {
        throw new HttpError(502, `Higgsfield no aceptó la conexión${error.code ? ` (${error.code})` : ""}.`);
      }
      if (isHiggsfieldError(error)) throw new HttpError(503, error.message);
      throw error;
    }
  });
}
