import "@/jobs/video-jobs"; // `crear_lote_desde_plan` envía el lote: define `video.desglose` y `lote.avanzar`
import { claveConector, claveValida, urlPublica, usuarioMuse } from "@/server/muse/acceso";
import { atenderPeticion } from "@/server/muse/mcp";

/**
 * Conector MCP remoto de Muse (Streamable HTTP, sin sesión, respuestas JSON). Muse lo añade como conector
 * personalizado con esta URL y la cabecera `x-api-key: <MUSE_CONECTOR_CLAVE>` (variable de Railway, nunca en el
 * repositorio). Actúa en nombre del dueño. Diseño: `docs/conector-muse.md`.
 */
export async function POST(request: Request) {
  const clave = claveConector();
  if (!clave) return Response.json({ error: "El conector de Muse está apagado: falta MUSE_CONECTOR_CLAVE (mínimo 24 caracteres) en el servidor." }, { status: 503 });
  if (!claveValida(request.headers, clave)) return Response.json({ error: "Falta la cabecera x-api-key correcta." }, { status: 401 });
  const user = await usuarioMuse();
  if (!user) return Response.json({ error: "No hay ningún dueño activo en PRINCIPAL para el conector." }, { status: 503 });
  return atenderPeticion(request, { user, base: urlPublica(request), clave });
}

const soloPost = () => Response.json({ jsonrpc: "2.0", error: { code: -32000, message: "Usa POST (modo sin sesión)." }, id: null }, { status: 405 });
export const GET = soloPost;
export const DELETE = soloPost;
