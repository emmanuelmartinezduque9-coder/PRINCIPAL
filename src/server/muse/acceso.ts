/**
 * Acceso del conector de Muse: la clave propia (`MUSE_CONECTOR_CLAVE`, solo en las variables de Railway), la persona
 * en cuyo nombre trabaja (el dueño) y los enlaces firmados de los vídeos montados, que Muse puede abrir sin sesión.
 */
import crypto from "node:crypto";
import { and, asc, eq, isNull } from "drizzle-orm";
import { getDb, schema } from "@/db/client";
import { publicOrigin } from "@/lib/cloud-env";
import { getActiveUserByEmail, type AuthUser } from "@/server/auth";

export const MIN_CLAVE = 24;
/** Cuánto vale un enlace de vídeo: una semana, para que Muse lo descargue y lo suba con calma. */
export const ENLACE_SEGUNDOS = 7 * 24 * 60 * 60;

export function claveConector(env: NodeJS.ProcessEnv = process.env): string | null {
  const clave = env.MUSE_CONECTOR_CLAVE?.trim() ?? "";
  return clave.length >= MIN_CLAVE ? clave : null;
}

/** ¿La petición trae la clave? En `x-api-key` o como `Authorization: Bearer …`. Comparación de tiempo constante. */
export function claveValida(headers: Headers, clave: string): boolean {
  const dada = headers.get("x-api-key") ?? headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  const a = crypto.createHash("sha256").update(dada).digest();
  const b = crypto.createHash("sha256").update(clave).digest();
  return crypto.timingSafeEqual(a, b) && dada.length === clave.length;
}

/**
 * El dueño en cuyo nombre actúa Muse: `MUSE_USUARIO_EMAIL` si está puesta; si no, el primer dueño activo.
 * Muse es el agente de Emmanuel, así que ve y crea lo mismo que él en la app.
 */
export async function usuarioMuse(env: NodeJS.ProcessEnv = process.env): Promise<AuthUser | null> {
  const email = env.MUSE_USUARIO_EMAIL?.trim();
  if (email) {
    const user = await getActiveUserByEmail(email);
    return user?.role === "dueno" ? user : null;
  }
  const [row] = await getDb()
    .select({ id: schema.users.id, email: schema.users.email, name: schema.users.name, role: schema.users.role })
    .from(schema.users)
    .where(and(eq(schema.users.role, "dueno"), isNull(schema.users.disabledAt)))
    .orderBy(asc(schema.users.id))
    .limit(1);
  return row ? { id: row.id, email: row.email, name: row.name, role: "dueno" } : null;
}

const firmaDe = (clave: string, editId: number, caduca: number) =>
  crypto.createHmac("sha256", clave).update(`muse-video:${editId}:${caduca}`).digest("hex");

/** Enlace firmado de un montaje, válido `ENLACE_SEGUNDOS`. */
export function enlaceVideo(base: string, clave: string, editId: number, now: Date = new Date()): { url: string; caduca: string } {
  const caduca = Math.floor(now.getTime() / 1000) + ENLACE_SEGUNDOS;
  const url = `${base.replace(/\/+$/, "")}/api/muse/videos/${editId}?caduca=${caduca}&firma=${firmaDe(clave, editId, caduca)}`;
  return { url, caduca: new Date(caduca * 1000).toISOString() };
}

/** ¿La firma vale para ese montaje y no ha caducado? */
export function firmaValida(clave: string, editId: number, caduca: unknown, firma: unknown, now: Date = new Date()): boolean {
  const c = Number(caduca);
  if (!Number.isSafeInteger(c) || c * 1000 < now.getTime() || typeof firma !== "string" || !/^[0-9a-f]{64}$/.test(firma)) return false;
  return crypto.timingSafeEqual(Buffer.from(firma, "hex"), Buffer.from(firmaDe(clave, editId, c), "hex"));
}

/** La URL pública de la app, para los enlaces: `PUBLIC_URL` (la de siempre en Railway) o la de la petición. */
export function urlPublica(request: Request, env: NodeJS.ProcessEnv = process.env): string {
  return publicOrigin(request, env);
}
