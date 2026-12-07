/**
 * Del plan de Muse (`docs/prompt-maestro-muse.md`, paso 5) a un lote de PRINCIPAL: un vídeo por concepto.
 *
 * - El enlace del concepto es la referencia del vídeo (lo trae el Mac del dueño, como «Pegar enlace»).
 * - Réplica → tipo «Replicar» con el modelo de réplica por defecto de la app; gancho, texto en pantalla, tomas, audio,
 *   CTA y descripción van como «Cambios específicos» de la tarjeta.
 * - Concepto del nicho → «Desde cero» con esa referencia (ritmo y cortes); lo mismo va como «Tu idea».
 * - Quién sale: «Automático» (lo que pone la app por defecto). Canción: la de la biblioteca cuyo título coincida con
 *   el audio del concepto, si la hay; si no, la app hace su pregunta obligatoria.
 * - Después se envía el lote y sigue el flujo automático de siempre (`sendBatch`).
 */
import { z } from "zod";
import { getDb, schema } from "@/db/client";
import { linkOf } from "@/lib/links";
import { checkLinkRequest } from "@/server/agent";
import type { AuthUser } from "@/server/auth";
import { HttpError } from "@/server/http";
import { listProductsFor, productDisplayName, type Product } from "@/server/products";
import { listSongs } from "@/server/songs";
import { addVideoToBatch, createBatch } from "@/server/videos/batches";
import { MAX_ADAPTATION, MAX_NOTE } from "@/server/videos/brief";
import { sendBatch } from "@/server/videos/lote";
import { menciona } from "./cerebro";

const texto = (max: number) => z.string().trim().max(max).optional().nullable();

export const conceptoSchema = z.object({
  tipo: z.enum(["replica", "nicho"]).describe("replica = réplica 1:1 mejorada de un reel de la competencia; nicho = concepto del nicho adaptado («desde cero» con esa referencia)"),
  referencia: z.string().trim().min(1).describe("Enlace del reel de referencia (Instagram, TikTok, Facebook, YouTube)"),
  gancho: texto(600),
  texto_pantalla: texto(600),
  tomas: z.array(z.object({ segundos: z.number().positive().max(120), descripcion: z.string().trim().min(1).max(1500) })).max(40).optional().nullable(),
  audio: texto(300),
  cta_palabra: texto(80),
  descripcion_post: texto(2200),
  por_que: texto(1000).describe("Por qué funciona y por qué funcionará con este producto (opcional)"),
});
export type Concepto = z.infer<typeof conceptoSchema>;

export const planSchema = z.object({
  producto: z.string().trim().min(1).max(200).describe("Nombre del producto tal como está en PRINCIPAL (p. ej. «EisWerk»)"),
  producto_id: z.number().int().positive().optional().describe("Id del producto en PRINCIPAL, si se sabe (manda sobre el nombre)"),
  pais: z.string().trim().max(10).optional().nullable(),
  conceptos: z.array(conceptoSchema).min(1).max(20),
  doble_pedido: z.object({ cuenta: z.string().optional().nullable(), producto_barato: z.string().optional().nullable() }).partial().optional().nullable(),
});
export type Plan = z.infer<typeof planSchema>;

const fmtSeg = (s: number) => `${Number(s.toFixed(2)).toString().replace(".", ",")} s`;

/** El texto de la tarjeta de un concepto: lo que Muse escribió, ordenado y sin inventar nada. */
export function instruccionesDe(c: Concepto, tipo: "replica" | "nicho"): string {
  const partes: string[] = [];
  partes.push(tipo === "replica"
    ? "Concepto de Muse: réplica 1:1 del reel de referencia, mejorada y con mi producto en lugar del suyo."
    : "Concepto de Muse del nicho, adaptado a mi producto. La referencia marca los cortes y la duración de cada toma.");
  if (c.por_que) partes.push(`Por qué funciona: ${c.por_que}`);
  if (c.gancho) partes.push(`Gancho (3 primeros segundos): «${c.gancho}»`);
  if (c.texto_pantalla) partes.push(`Texto en pantalla: «${c.texto_pantalla}»`);
  if (c.tomas?.length) {
    partes.push(["Tomas:", ...c.tomas.map((t, i) => `${i + 1}. ${fmtSeg(t.segundos)}: ${t.descripcion}`)].join("\n"));
  }
  if (c.audio) partes.push(`Audio: ${c.audio}`);
  if (c.cta_palabra) partes.push(`CTA: Kommentiere „${c.cta_palabra}“`);
  if (c.descripcion_post) partes.push(`Descripción del post (solo para publicar, no se rotula en el vídeo): ${c.descripcion_post}`);
  return partes.join("\n\n");
}

/** El producto del plan entre los que ve quien pide: por id, o por nombre exacto (sin mayúsculas ni tildes) y, si no, por parecido único. */
export async function productoDelPlan(user: AuthUser, plan: Pick<Plan, "producto" | "producto_id">): Promise<Product> {
  const productos = await listProductsFor(user, "no");
  if (plan.producto_id) {
    const p = productos.find((x) => x.id === plan.producto_id);
    if (!p) throw new HttpError(404, `No hay ningún producto activo con id ${plan.producto_id}.`);
    return p;
  }
  const quiero = plan.producto.trim();
  const llano = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();
  const exactos = productos.filter((p) => llano(p.name) === llano(quiero) || llano(productDisplayName(p)) === llano(quiero));
  if (exactos.length === 1) return exactos[0];
  const parecidos = exactos.length ? exactos : productos.filter((p) => menciona(p.name, [quiero]) || menciona(quiero, [p.name]));
  if (parecidos.length === 1) return parecidos[0];
  const lista = (parecidos.length ? parecidos : productos).slice(0, 40).map((p) => `${p.name} (id ${p.id})`).join(", ");
  throw new HttpError(400, parecidos.length
    ? `Hay varios productos que encajan con «${quiero}»: ${lista}. Manda producto_id.`
    : `No encuentro el producto «${quiero}» en PRINCIPAL. Productos activos: ${lista}. Manda producto_id o el nombre exacto.`);
}

/** La canción de la biblioteca cuyo título coincide con el audio del concepto, si hay exactamente una. */
async function cancionDe(audio: string | null | undefined, canciones: Array<{ id: number; title: string | null }>): Promise<number | null> {
  const a = audio?.trim();
  if (!a) return null;
  const encajan = canciones.filter((c) => c.title && c.title.trim().length >= 3 && (menciona(a, [c.title]) || menciona(c.title, [a])));
  return encajan.length === 1 ? encajan[0].id : null;
}

export interface ResultadoPlan {
  lote: { id: number; nombre: string; estado: string; enviado: boolean };
  producto: { id: number; nombre: string };
  videos: Array<{ concepto: number; video_id: number; tipo: "replicar" | "desde_cero"; referencia: string; cancion: number | null }>;
  fallidos: Array<{ concepto: number; referencia: string; error: string }>;
  siguiente: string;
}

/**
 * Crea el lote del plan y, salvo `enviar: false`, lo envía. Los enlaces, el producto, Higgsfield y el Mac se
 * comprueban antes de crear nada; si después un concepto falla al crearse, los demás siguen y se dice cuál falló.
 */
export async function crearLoteDesdePlan(user: AuthUser, raw: unknown, opciones: { enviar?: boolean; nombre?: string } = {}, now: Date = new Date()): Promise<ResultadoPlan> {
  const parsed = planSchema.safeParse(raw);
  if (!parsed.success) {
    throw new HttpError(400, `El plan no tiene el formato del paso 5: ${parsed.error.issues.slice(0, 5).map((i) => `${i.path.join(".") || "plan"}: ${i.message}`).join("; ")}.`);
  }
  const plan = parsed.data;
  const malos = plan.conceptos.map((c, i) => ({ i: i + 1, ok: linkOf(c.referencia) !== null, url: c.referencia })).filter((x) => !x.ok);
  if (malos.length) {
    throw new HttpError(400, `Estos enlaces de referencia no los admite la app (Instagram, TikTok, Facebook o YouTube): ${malos.map((m) => `concepto ${m.i}: ${m.url}`).join("; ")}.`);
  }
  for (const [i, c] of plan.conceptos.entries()) {
    const largo = instruccionesDe(c, c.tipo).length;
    if (largo > (c.tipo === "replica" ? MAX_NOTE : MAX_ADAPTATION)) throw new HttpError(400, `El concepto ${i + 1} es demasiado largo para la tarjeta (${largo} caracteres). Resume las tomas.`);
  }
  const producto = await productoDelPlan(user, plan);
  // Higgsfield conectado y el Mac en línea, antes de crear nada (lo mismo que comprueba cada «Pegar enlace»).
  await checkLinkRequest(user, plan.conceptos[0].referencia, now);
  const fecha = new Intl.DateTimeFormat("es-ES", { timeZone: "Europe/Berlin", day: "2-digit", month: "2-digit" }).format(now);
  const nombre = (opciones.nombre?.trim() || `Muse · ${producto.name} · ${fecha}`).slice(0, 100);
  const lote = await createBatch(user, nombre);
  const canciones = await listSongs();
  const videos: ResultadoPlan["videos"] = [];
  const fallidos: ResultadoPlan["fallidos"] = [];
  for (const [i, c] of plan.conceptos.entries()) {
    const instrucciones = instruccionesDe(c, c.tipo);
    const desdeCero = c.tipo === "nicho";
    const songId = desdeCero ? await cancionDe(c.audio, canciones) : null;
    try {
      const video = await addVideoToBatch(user, lote.id, {
        productId: producto.id,
        avatarPhotoId: null,
        avatarMode: "automatico",
        kind: desdeCero ? "desde_cero" : "replicar",
        ...(desdeCero ? { adaptation: instrucciones } : { note: instrucciones }),
        linkUrl: linkOf(c.referencia),
        ...(songId !== null ? { songId } : {}),
      });
      await getDb().insert(schema.museConceptos).values({ videoId: video.id, batchId: lote.id, concepto: { ...c, numero: i + 1 }, descripcionPost: c.descripcion_post?.trim() || null });
      videos.push({ concepto: i + 1, video_id: video.id, tipo: desdeCero ? "desde_cero" : "replicar", referencia: c.referencia, cancion: songId });
    } catch (error) {
      if (!(error instanceof HttpError)) throw error;
      fallidos.push({ concepto: i + 1, referencia: c.referencia, error: error.message });
    }
  }
  if (videos.length === 0) {
    throw new HttpError(409, `No se pudo crear ningún vídeo (el lote ${lote.id} quedó vacío en borrador): ${fallidos[0]?.error ?? "sin motivo"}`);
  }
  let estado = lote.status;
  const enviar = opciones.enviar !== false;
  if (enviar) estado = (await sendBatch(user, lote.id)).status;
  return {
    lote: { id: lote.id, nombre, estado, enviado: enviar },
    producto: { id: producto.id, nombre: producto.name },
    videos,
    fallidos,
    siguiente: enviar
      ? "El lote sigue solo: desglose → imagen (Emmanuel la mira en la app) → clip → montaje. Consulta estado_lote y, cuando haya montados, videos_listos."
      : "Lote creado sin enviar (enviar: false). Se envía desde la app con «Enviar lote».",
  };
}
