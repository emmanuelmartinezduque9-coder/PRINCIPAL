/**
 * Acceso completo de Muse a la app (07/12/2026, pedido de Emmanuel: «absolutamente todo el acceso de la app»).
 *
 * Muse no reimplementa nada: llama a las MISMAS rutas de la API que usa la web, en nombre del dueño, con una sesión
 * corta de servicio que nunca sale del servidor. Así aprobar, rechazar con «¿Qué corrijo?», rehacer desde la tarjeta,
 * editar la tarjeta o enviar un lote cumplen exactamente las reglas de siempre (un solo intento nuevo tras un rechazo,
 * flujo automático, doblaje solo con ElevenLabs…).
 *
 * Límites (orden del coordinador, 07/12/2026): nada de borrar (no existe DELETE), ni de tocar ajustes, claves, usuarios,
 * la conexión de Higgsfield, el Mac o los móviles, ni de escribir reglas.
 */
import crypto from "node:crypto";
import { createServiceSession, SESSION_COOKIE, type AuthUser } from "@/server/auth";
import { HttpError } from "@/server/http";
import { ENLACE_SEGUNDOS } from "./acceso";

export const METODOS = ["GET", "POST", "PUT", "PATCH"] as const;
export type Metodo = (typeof METODOS)[number];

const RUTA = /^\/api\/[A-Za-z0-9_\-/.]*$/;

/** Prefijos que Muse no puede tocar de ninguna forma (ni leer): sesiones, claves, conexiones y dispositivos. */
const NUNCA = ["/api/auth", "/api/muse", "/api/agente", "/api/mac", "/api/higgsfield", "/api/ajustes", "/api/health"];
/** Prefijos que puede leer pero no cambiar: usuarios, ajustes de gasto, reglas y preferencias del motor, móviles. */
const SOLO_LEER = ["/api/personas", "/api/gasto/tope", "/api/reglas", "/api/comprobacion/preferencias", "/api/moviles"];

const bajo = (ruta: string, prefijo: string) => ruta === prefijo || ruta.startsWith(`${prefijo}/`);

/** ¿Muse puede hacer esta llamada? `null` si sí; si no, el motivo legible. */
export function motivoProhibido(metodo: string, ruta: string): string | null {
  if (!(METODOS as readonly string[]).includes(metodo)) return "Muse no puede borrar nada ni usar ese método: solo GET, POST, PUT y PATCH.";
  if (!RUTA.test(ruta) || ruta.includes("..") || ruta.includes("//")) return "Ruta no válida: tiene que empezar por /api/ y no llevar «?» (los parámetros van en «consulta»).";
  if (NUNCA.some((p) => bajo(ruta, p))) return "Esa parte de la app (sesiones, claves, conexiones, Mac, ajustes) está fuera del alcance de Muse.";
  if (/\/contrasena$|\/higgsfield$/.test(ruta)) return "Contraseñas y conexiones de las personas están fuera del alcance de Muse.";
  if (metodo !== "GET" && SOLO_LEER.some((p) => bajo(ruta, p))) return "Muse puede leer esto pero no cambiarlo (usuarios, ajustes, reglas y móviles los cambia Emmanuel).";
  if (/doblaje|dubbing/i.test(ruta) && /higgsfield/i.test(ruta)) return "Nunca se dobla con Higgsfield: el doblaje va con ElevenLabs.";
  return null;
}

/** Dirección interna de la propia app (el mismo proceso de Next en Railway). */
export function urlInterna(env: NodeJS.ProcessEnv = process.env): string {
  return (env.MUSE_INTERNO_URL?.trim() || `http://127.0.0.1:${env.PORT ?? "3000"}`).replace(/\/+$/, "");
}

const sesiones = new Map<number, { token: string; expiresAt: Date }>();

async function sesionDe(user: AuthUser): Promise<string> {
  const actual = sesiones.get(user.id);
  if (actual && actual.expiresAt.getTime() - Date.now() > 5 * 60 * 1000) return actual.token;
  const nueva = await createServiceSession(user.id, 30);
  sesiones.set(user.id, nueva);
  return nueva.token;
}

export interface LlamadaApp {
  metodo: Metodo;
  ruta: string;
  consulta?: Record<string, string | number | boolean>;
  cuerpo?: unknown;
}

export interface RespuestaApp {
  estado: number;
  ok: boolean;
  datos?: unknown;
  texto?: string;
  /** Contenido binario (foto, clip, vídeo, audio): se da un enlace firmado para abrirlo. */
  archivo?: { tipo: string; enlace: string };
  recortado?: boolean;
}

type Fetch = (url: string, init: RequestInit) => Promise<Response>;

const MAX_TEXTO = 300_000;

function urlDe(ruta: string, consulta?: LlamadaApp["consulta"]): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(consulta ?? {})) q.set(k, String(v));
  const s = q.toString();
  return s ? `${ruta}?${s}` : ruta;
}

/** Llama a una ruta de la app como el dueño y devuelve lo mismo que vería la web. */
export async function llamarApp(
  user: AuthUser,
  llamada: LlamadaApp,
  ctx: { base: string; clave: string; fetch?: Fetch; interna?: string },
): Promise<RespuestaApp> {
  const prohibido = motivoProhibido(llamada.metodo, llamada.ruta);
  if (prohibido) throw new HttpError(403, prohibido);
  const destino = urlDe(llamada.ruta, llamada.consulta);
  const token = await sesionDe(user);
  const hay = llamada.cuerpo !== undefined && llamada.metodo !== "GET";
  const res = await (ctx.fetch ?? fetch)(`${ctx.interna ?? urlInterna()}${destino}`, {
    method: llamada.metodo,
    headers: { cookie: `${SESSION_COOKIE}=${token}`, accept: "application/json", ...(hay ? { "content-type": "application/json" } : {}) },
    body: hay ? JSON.stringify(llamada.cuerpo) : undefined,
    redirect: "manual",
  });
  const tipo = res.headers.get("content-type") ?? "";
  if (/json/.test(tipo)) {
    const texto = await res.text();
    if (texto.length > MAX_TEXTO) return { estado: res.status, ok: res.ok, texto: texto.slice(0, MAX_TEXTO), recortado: true };
    try {
      return { estado: res.status, ok: res.ok, datos: JSON.parse(texto) };
    } catch {
      return { estado: res.status, ok: res.ok, texto };
    }
  }
  if (/^text\//.test(tipo) || !tipo) {
    const texto = await res.text();
    return { estado: res.status, ok: res.ok, texto: texto.slice(0, MAX_TEXTO), ...(texto.length > MAX_TEXTO ? { recortado: true } : {}) };
  }
  await res.body?.cancel().catch(() => undefined);
  return { estado: res.status, ok: res.ok, archivo: { tipo, enlace: enlaceRuta(ctx.base, ctx.clave, destino).url } };
}

const firmaRuta = (clave: string, ruta: string, caduca: number) =>
  crypto.createHmac("sha256", clave).update(`muse-ruta:${ruta}:${caduca}`).digest("hex");

/** Enlace firmado para abrir sin sesión una ruta GET de la app (foto, miniatura, clip, montaje, canción…), 7 días. */
export function enlaceRuta(base: string, clave: string, ruta: string, now: Date = new Date()): { url: string; caduca: string } {
  const caduca = Math.floor(now.getTime() / 1000) + ENLACE_SEGUNDOS;
  const q = new URLSearchParams({ ruta, caduca: String(caduca), firma: firmaRuta(clave, ruta, caduca) });
  return { url: `${base.replace(/\/+$/, "")}/api/muse/abrir?${q.toString()}`, caduca: new Date(caduca * 1000).toISOString() };
}

export function firmaRutaValida(clave: string, ruta: unknown, caduca: unknown, firma: unknown, now: Date = new Date()): ruta is string {
  const c = Number(caduca);
  if (typeof ruta !== "string" || !Number.isSafeInteger(c) || c * 1000 < now.getTime() || typeof firma !== "string" || !/^[0-9a-f]{64}$/.test(firma)) return false;
  return crypto.timingSafeEqual(Buffer.from(firma, "hex"), Buffer.from(firmaRuta(clave, ruta, c), "hex"));
}

/** Abre una ruta GET firmada: la sirve tal cual (tipo y cuerpo) con la sesión del dueño. */
export async function abrirRuta(user: AuthUser, rutaConConsulta: string, fetcher: Fetch = fetch): Promise<Response> {
  const [ruta] = rutaConConsulta.split("?");
  const prohibido = motivoProhibido("GET", ruta);
  if (prohibido) return Response.json({ error: prohibido }, { status: 403 });
  const token = await sesionDe(user);
  const res = await fetcher(`${urlInterna()}${rutaConConsulta}`, { method: "GET", headers: { cookie: `${SESSION_COOKIE}=${token}` }, redirect: "manual" });
  const headers = new Headers();
  for (const h of ["content-type", "content-length", "content-disposition"]) {
    const v = res.headers.get(h);
    if (v) headers.set(h, v);
  }
  headers.set("cache-control", "private, no-store");
  return new Response(res.body, { status: res.status, headers });
}
