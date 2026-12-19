/**
 * Del plan de Muse (`docs/prompt-maestro-muse.md`, paso 5) a un lote de PRINCIPAL: un vídeo por concepto.
 *
 * - El enlace del concepto es la referencia del vídeo (lo trae el Mac del dueño, como «Pegar enlace»).
 * - kind y clipModel son elecciones independientes y explícitas. Los alias antiguos replica/nicho siguen valiendo.
 * - Gancho, texto en pantalla, tomas, audio,
 *   CTA y descripción van como «Cambios específicos» de la tarjeta.
 * - Concepto del nicho → «Desde cero» con esa referencia (ritmo y cortes); lo mismo va como «Tu idea».
 * - Quién sale: «Automático» (lo que pone la app por defecto). Canción: la de la biblioteca cuyo título coincida con
 *   el audio del concepto, si la hay; si no, la app hace su pregunta obligatoria.
 * - Después se envía el lote y sigue el flujo automático de siempre (`sendBatch`).
 */
import { NO_SONG } from "@/lib/sin-cancion";
import { porTomas } from "@/lib/video-por-tomas";
import { z } from "zod";
import { getDb, schema } from "@/db/client";
import { linkOf } from "@/lib/links";
import { checkLinkRequest } from "@/server/agent";
import type { AuthUser } from "@/server/auth";
import { HttpError } from "@/server/http";
import { listProductsFor, productDisplayName, type Product } from "@/server/products";
import { listSongs } from "@/server/songs";
import { standardCta } from "@/server/videos/edits";
import { addVideoToBatch, createBatch } from "@/server/videos/batches";
import { tarjetaSchema, normalizarAudio } from "./choices";
import { updateVideoChoices, setVideoSong } from "@/server/videos/videos";
import { checkPromptInput, updatePrompts } from "@/server/videos/analysis";
import { MAX_ADAPTATION, MAX_NOTE, usesAdaptation, type VideoKind } from "@/server/videos/brief";
import { sendBatch } from "@/server/videos/lote";
import { menciona } from "./cerebro";

const texto = (max: number) => z.string().trim().max(max).optional().nullable();

export const conceptoSchema = tarjetaSchema.extend({
  tipo: z.enum(["replica", "nicho"]).optional().describe("replica = réplica 1:1 mejorada de un reel de la competencia; nicho = concepto del nicho adaptado («desde cero» con esa referencia)"),
  source: z.object({ type: z.literal("scratch") }).optional(),
  references: z.array(z.object({ sha256: z.string(), role: z.string() })).optional(),
  regenerateFrom: z.number().int().positive().optional(),
  adaptFrom: z.number().int().positive().optional(),
  adaptationTramos: z.unknown().optional(), adaptationShots: z.unknown().optional(),
  adaptationSnapshotSha256: z.string().optional(), adaptationOperation: z.unknown().optional(),
  preserveSourceSong: z.boolean().optional(), conceptVersion: z.unknown().optional(), conceptScope: z.unknown().optional(),
  referencia: z.string().trim().min(1).optional().describe("Enlace del reel de referencia (Instagram, TikTok, Facebook, YouTube)"),
  gancho: texto(600),
  texto_pantalla: texto(600),
  tomas: z.array(z.object({ segundos: z.number().positive().max(120), descripcion: z.string().trim().min(1).max(1500) })).max(40).optional().nullable(),
  audio: texto(300),
  cta_palabra: texto(80),
  descripcion_post: texto(2200),
  por_que: texto(1000).describe("Por qué funciona y por qué funcionará con este producto (opcional)"),
}).strip();
export type Concepto = z.infer<typeof conceptoSchema>;

export const planSchema = z.object({
  producto: z.string().trim().min(1).max(200).describe("Nombre del producto tal como está en PRINCIPAL (p. ej. «EisWerk»)"),
  producto_id: z.number().int().positive().optional().describe("Id del producto en PRINCIPAL, si se sabe (manda sobre el nombre)"),
  pais: z.string().trim().max(10).optional().nullable(),
  conceptos: z.array(conceptoSchema).min(1).max(20),
  frame_count: z.number().int().min(1).max(4).optional(),
  auto_analyze: z.boolean().optional(),
  dub_dialogue: z.boolean().optional(),
  auto_confirm: z.boolean().optional(),
  budget: z.number().int().nonnegative().nullable().optional(),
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
  // El CTA de siempre del dueño, completo (lote 74 de MuffelGrün: «Kommentiere „Grinch“» a secas salía cortado en el montaje).
  if (c.cta_palabra) partes.push(`CTA: ${standardCta(c.cta_palabra, "de")}`);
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
  videos: Array<{ concepto: number; video_id: number; tipo: VideoKind; referencia: string; cancion: number | null }>;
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
  const malos = plan.conceptos.map((c, i) => ({ i: i + 1, ok: c.referencia ? linkOf(c.referencia) !== null : c.source?.type === "scratch" || c.regenerateFrom !== undefined || c.adaptFrom !== undefined || c.conceptVersion !== undefined, url: c.referencia })).filter((x) => !x.ok);
  if (malos.length) {
    throw new HttpError(400, `Estos enlaces de referencia no los admite la app (Instagram, TikTok, Facebook o YouTube): ${malos.map((m) => `concepto ${m.i}: ${m.url}`).join("; ")}.`);
  }
  for (const [i, c] of plan.conceptos.entries()) {
    normalizarAudio(c);
    checkPromptInput(c);
    const kind = c.kind ?? (c.tipo === "replica" ? "replicar" : "desde_cero");
    const largo = (usesAdaptation(kind) ? c.adaptation : c.note ?? c.instrucciones) == null
      ? instruccionesDe(c, c.tipo ?? (kind === "replicar" ? "replica" : "nicho")).length : 0;
    if (largo > (usesAdaptation(kind) ? MAX_ADAPTATION : MAX_NOTE)) throw new HttpError(400, `El concepto ${i + 1} es demasiado largo para la tarjeta (${largo} caracteres). Resume las tomas.`);
  }
  const producto = await productoDelPlan(user, plan);
  // Higgsfield conectado y el Mac en línea, antes de crear nada (lo mismo que comprueba cada «Pegar enlace»).
  for (const c of plan.conceptos) if (c.referencia) await checkLinkRequest(user, c.referencia, now);
  const fecha = new Intl.DateTimeFormat("es-ES", { timeZone: "Europe/Berlin", day: "2-digit", month: "2-digit" }).format(now);
  const nombre = (opciones.nombre?.trim() || `Muse · ${producto.name} · ${fecha}`).slice(0, 100);
  const lote = await createBatch(user, nombre, { frameCount: plan.frame_count, autoAnalyze: plan.auto_analyze, dubDialogue: plan.dub_dialogue, autoConfirm: plan.auto_confirm, budgetCredits: plan.budget });
  const canciones = await listSongs();
  const videos: ResultadoPlan["videos"] = [];
  const fallidos: ResultadoPlan["fallidos"] = [];
  for (const [i, c] of plan.conceptos.entries()) {
    const instrucciones = instruccionesDe(c, c.tipo ?? (c.kind === "replicar" ? "replica" : "nicho"));
    const kind = c.kind ?? (c.tipo === "replica" ? "replicar" : "desde_cero");
    const desdeCero = usesAdaptation(kind);
    const choices = normalizarAudio(c);
    const songId = choices.songId !== undefined ? choices.songId : desdeCero ? await cancionDe(c.audio, canciones) : null;
    try {
      // Se rechaza antes de crear el vídeo: si no, quedaría en el lote aunque se diga que falló.
      if (c.audioMode === NO_SONG && !porTomas(kind)) throw new HttpError(400, "«Sin canción» solo vale en «Desde cero» y «Adaptar referencia».");
      const video = await addVideoToBatch(user, lote.id, {
        productId: producto.id,
        ...choices,
        avatarPhotoId: c.avatarPhotoId ?? null,
        avatarMode: c.avatarMode ?? (c.avatarLibraryId ? "biblioteca" : c.avatarPhotoId ? "elegido" : "automatico"),
        kind,
        ...(desdeCero ? { adaptation: c.adaptation ?? instrucciones } : { note: choices.note ?? instrucciones }),
        linkUrl: c.referencia ? linkOf(c.referencia) : undefined,
        ...(songId !== null ? { songId } : {}),
      });
      const card = normalizarAudio(tarjetaSchema.parse(Object.fromEntries(Object.entries(c).filter(([key]) => key in tarjetaSchema.shape))));
      await updateVideoChoices(user, video.id, card);
      if (songId !== null) await setVideoSong(user, video.id, songId);
      if (c.imagePrompt !== undefined || c.videoPrompt !== undefined || c.frameUse !== undefined) {
        await updatePrompts(user, video.id, checkPromptInput(c));
      }
      await getDb().insert(schema.museConceptos).values({ videoId: video.id, batchId: lote.id, concepto: { ...c, numero: i + 1 }, descripcionPost: c.descripcion_post?.trim() || null });
      videos.push({ concepto: i + 1, video_id: video.id, tipo: kind, referencia: c.referencia ?? "", cancion: songId });
    } catch (error) {
      if (!(error instanceof HttpError)) throw error;
      fallidos.push({ concepto: i + 1, referencia: c.referencia ?? "", error: error.message });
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
