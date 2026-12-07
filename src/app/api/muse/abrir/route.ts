import { claveConector, usuarioMuse } from "@/server/muse/acceso";
import { abrirRuta, firmaRutaValida } from "@/server/muse/app";

/**
 * Abre sin sesión una ruta GET de la app (foto de producto, miniatura, clip, montaje, canción…) con el enlace firmado
 * que dan las herramientas de Muse (`enlace_descarga`, `llamar_app`). La firma (HMAC con la clave del conector, 7 días)
 * es el permiso y solo vale para esa ruta exacta.
 */
export async function GET(request: Request) {
  const clave = claveConector();
  const q = new URL(request.url).searchParams;
  const ruta = q.get("ruta");
  if (!clave || !firmaRutaValida(clave, ruta, q.get("caduca"), q.get("firma"))) {
    return Response.json({ error: "Enlace no válido o caducado. Pide otro a Muse con enlace_descarga." }, { status: 403 });
  }
  const user = await usuarioMuse();
  if (!user) return Response.json({ error: "No hay un dueño activo para el conector." }, { status: 503 });
  return abrirRuta(user, ruta);
}
