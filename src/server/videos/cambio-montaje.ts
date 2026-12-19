import { porTomas } from "@/lib/video-por-tomas";
import { NO_SONG } from "@/lib/sin-cancion";
import { preferencesFor } from "@/server/videos/aprendizaje/preferencias";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema } from "@/db/client";
import { MAX_EDIT_TEXT, type EditOverride, type VoiceDirection } from "@/db/schema";
import { textPart } from "@/llm/content";
import { getGateway, type LlmGateway } from "@/llm/gateway";
import type { AuthUser } from "@/server/auth";
import { HttpError } from "@/server/http";
import { getProductFor } from "@/server/products";
import { listSongs, type SongInfo } from "@/server/songs";
import type { ReferenceCue } from "@/server/videos/edicion-referencia";
import { queueEdit } from "@/server/videos/edits";
import { createReport } from "@/server/videos/mejoras/reports";
import { audioColumns, getVideoFor, requireVideoOwner } from "@/server/videos/videos";
import type { GenDeps } from "@/server/videos/generations";
import { MAX_REPORT_CHARS } from "@/lib/mejoras";
import type { EditMap } from "@/server/videos/mapa-montaje";

/**
 * «¿Qué quieres cambiar?» en el diálogo del montaje (encargo del dueño, 24/11/2026): quien ve el vídeo escribe o
 * dicta un cambio pequeño («el primer rótulo que diga Berlin», «quita el emoji», «sin doblaje»…) y el vídeo se
 * vuelve a montar con él, sin preguntas ni confirmaciones (el montaje es barato).
 *
 * - Al pedirlo: el cambio queda en el vídeo (`edit_override.pendiente`), como reporte en «Mejoras» ligado a la
 *   versión que se vio (si es una corrección general, Mejoras la aprende para los demás) y el montaje a la cola.
 * - Si el cambio toca lo que se ve DENTRO del clip (textos quemados del original, personas, producto, entorno…) o lo
 *   fuerza «Volver a generar el vídeo con esta corrección», primero se vuelve a generar el clip (`redoFromCard`) y el
 *   montaje sale solo después con el cambio aún pendiente (orden de Emmanuel, 30/11/2026).
 * - En el montaje, después de leer los rótulos de la referencia: Claude (la pasarela: el Mac del dueño si está
 *   listo) aplica el cambio a la ficha (rótulos, orden y tiempos, emojis, CTA, música, doblaje) y solo a lo que
 *   pide. Los rótulos cambiados se guardan (`edit_override.rotulos`) para los montajes siguientes.
 */

/**
 * Sin límite práctico, como el motivo del rechazo (PR 19: 20 000 caracteres). Antes eran 2 000 y cortaba los cambios
 * largos dictados.
 */
export const MAX_CHANGE_CHARS = 20_000;

/**
 * Lo que solo se arregla volviendo a GENERAR el clip (orden de Emmanuel, 30/11/2026: «eso se tiene que organizar
 * desde la base, que es la generación de vídeo»): los textos quemados que copió de la referencia, las personas, los
 * objetos, el producto o el entorno de la imagen. Lo nuestro (rótulos, música, doblaje, tiempos) se arregla montando.
 */
export const CLIP_CHANGE_INSTRUCTIONS = `Decides si un cambio pedido sobre un anuncio en vídeo YA MONTADO se arregla montando otra vez o hay que volver a GENERAR el clip con IA.

Se arregla MONTANDO (regenerar_clip false): nuestros rótulos (el texto que pone el montaje encima), sus emojis, tiempos u orden, la llamada a la acción, la música, el doblaje o la voz, los cortes, la duración o el orden de los planos.

Hay que volver a GENERAR el clip (regenerar_clip true): lo que está DENTRO de la imagen generada: textos, subtítulos, rótulos o marcas de agua quemados que copió del vídeo original o de referencia; las personas (cara, pelo, ropa, gestos), los objetos, el producto (forma, color, variante, cómo se usa), el entorno o el sitio, la luz, los movimientos o la acción.

Si pide las dos cosas, regenerar_clip true. correccion_clip: solo la parte que toca el clip, en español y fiel a sus palabras (p. ej. «quita los textos del vídeo original»); null si regenerar_clip es false.
Responde solo con el JSON pedido.`;

const clipChangeSchema = z.object({ regenerar_clip: z.boolean(), correccion_clip: z.string().max(MAX_CHANGE_CHARS).nullable() });

/** Respaldo sin Claude: los textos quemados del original (el caso de Emmanuel), nunca nuestros rótulos. */
const BURNED_TEXT = /(textos?|r[oó]tulos?|subt[ií]tulos?|letras?|letreros?)\b[^.]{0,40}\b(quemad|del (v[ií]deo )?original|de la referencia|del v[ií]deo de referencia)|marcas? de agua/i;

export function clipChangeHint(text: string): boolean {
  return BURNED_TEXT.test(text);
}

/** ¿Hay que volver a generar el clip? La corrección para el clip, o `null` si basta con montar. */
export async function clipCorrectionFor(user: AuthUser, video: { id: number; productId: number }, text: string, key: string, gateway?: LlmGateway): Promise<string | null> {
  try {
    const answer = await (gateway ?? getGateway()).call<z.infer<typeof clipChangeSchema>>({
      tier: "small",
      stepKey: `montaje:${video.id}:clip-o-montaje:${key}`,
      userId: user.id,
      productId: video.productId,
      rules: [],
      instructions: CLIP_CHANGE_INSTRUCTIONS,
      content: [textPart(`El cambio que se pide:\n${text}`)],
      maxTokens: 800,
      schema: clipChangeSchema,
    });
    const data = clipChangeSchema.safeParse(answer.data);
    if (data.success) return data.data.regenerar_clip ? data.data.correccion_clip?.trim() || text : null;
  } catch (error) {
    console.warn(`[montaje] Vídeo ${video.id}: no se pudo decidir con Claude si el cambio toca el clip (${error instanceof Error ? error.message : error}); se mira el texto.`);
  }
  return clipChangeHint(text) ? text : null;
}

export interface EditChangeOptions {
  /** «Volver a generar el vídeo con esta corrección»: el clip se vuelve a generar aunque el cambio parezca de montaje. */
  regenerate?: boolean;
  gateway?: LlmGateway;
  deps?: GenDeps;
}

export interface EditChangeRequest {
  /** El montaje en cola; `null` si primero se vuelve a generar el clip (el montaje sale solo después). */
  runId: number | null;
  reportId: number;
  /** Se vuelve a generar el clip con esta corrección (y luego se monta conservando los rótulos y cambios). */
  regenerating: boolean;
}

/**
 * Pide el cambio. Si toca lo que se ve dentro del clip (o lo fuerza «Volver a generar el vídeo con esta corrección»),
 * se vuelve a generar el clip con esa corrección (`redoFromCard`, un intento, sus correcciones acumuladas) y el montaje
 * sale solo después, conservando rótulos, voz y cambios; si no, se vuelve a montar. Cualquiera que vea el vídeo puede
 * pedir un cambio de montaje; volver a generar es de quien creó el vídeo (como «Rehacer vídeo»). 409 si ya se está montando.
 */
export async function requestEditChange(user: AuthUser, videoId: number, instruction: unknown, now: Date = new Date(), options: EditChangeOptions = {}): Promise<EditChangeRequest> {
  const text = typeof instruction === "string" ? instruction.trim() : "";
  if (!text) throw new HttpError(400, "Escribe qué quieres cambiar.");
  if (text.length > MAX_CHANGE_CHARS) throw new HttpError(400, `Como mucho ${MAX_CHANGE_CHARS.toLocaleString("es-ES")} caracteres.`);
  assertSupportedEditChange(text);
  // «La canción navideña 5» es el nº 5 que él ve en la app (vídeo 299): se resuelve en código; si no está claro, se pregunta.
  const asked = resolveSongRequest(text, await listSongs());
  if (asked.kind === "question") throw new HttpError(409, asked.question);
  const video = await getVideoFor(user, videoId);
  if (video.editStatus === "en_marcha") throw new HttpError(409, "Ya se está montando este vídeo: espera a que termine.");
  // Volver a generar el clip es de quien creó el vídeo (se paga con su Higgsfield), dueño o colaborador.
  const owner = user.id === video.createdBy;
  if (options.regenerate) requireVideoOwner(user, video);
  const product = await getProductFor(user, video.productId);
  // El reporte primero: queda ligado a la versión que se vio (la última montada).
  const report = await createReport(user, { stage: "montaje", body: `Cambio pedido en el montaje: ${text}`.slice(0, MAX_REPORT_CHARS), videoId, page: `/videos/${videoId}` });
  // Volver a generar: lo pide a mano quien creó el vídeo o el cambio toca lo que se ve dentro del clip.
  // Pedir otro modo o modelo para todo el vídeo va tal cual a la corrección (allí se cambia como en la tarjeta).
  const { requestedModeChange, wholeVideoChange } = await import("@/server/videos/cambio-modo");
  const modeChange = owner && wholeVideoChange(video, requestedModeChange(text), text) !== null;
  const clip = options.regenerate || modeChange ? text : owner ? await clipCorrectionFor(user, video, text, String(report.id), options.gateway) : null;
  const previous = video.editOverride ?? null;
  const override: EditOverride = {
    ...(previous ?? {}),
    rotulos: previous?.rotulos ?? null,
    cambios: previous?.cambios ?? [],
    pendiente: { texto: text, por: user.id, reportId: report.id, at: now.toISOString(), ...(clip ? { clip } : {}) },
  };
  await getDb().update(schema.videos).set({ editOverride: override }).where(eq(schema.videos.id, videoId));
  try {
    if (clip) {
      // Un import tardío: owner-redo trae el lote, que ya depende del montaje.
      const { redoFromCard } = await import("@/server/videos/owner-redo");
      await redoFromCard(user, video.batchId, videoId, "clip", clip, options.deps);
      return { runId: null, reportId: report.id, regenerating: true };
    }
    const { runId } = await queueEdit({ ...video, editOverride: override }, product, user.id, now);
    return { runId, reportId: report.id, regenerating: false };
  } catch (error) {
    await getDb().update(schema.videos).set({ editOverride: previous }).where(eq(schema.videos.id, videoId));
    throw error;
  }
}

const answerSchema = z.object({
  rotulos: z
    .array(z.object({ desde_s: z.number().min(0), texto: z.string().min(1).max(300), cta: z.boolean(), fase: z.enum(["problem", "solution", "other"]).optional(), motivo: z.string().optional(), plano: z.number().int().nullable().optional() }))
    .max(12),
  texto_principal: z.string().min(1).max(MAX_EDIT_TEXT),
  cta: z.string().min(1).max(MAX_EDIT_TEXT),
  /** `true` solo si el cambio pide otra música. */
  cambia_cancion: z.boolean(),
  /** Con `cambia_cancion`: la ref de la canción de la lista, o `null` para el audio original de la referencia. */
  cancion_id: z.number().int().positive().nullable(),
  /** Con `cambia_cancion`: el nº que ve el dueño en la app (el que va delante en la lista); manda sobre `cancion_id`. */
  cancion_numero: z.number().int().positive().nullable().optional(),
  /** `true` solo si este cambio (o uno anterior) dice expresamente dónde va el CTA (en qué plano o segundo). */
  cta_posicion_pedida: z.boolean().optional(),
  doblar: z.enum(["igual", "si", "no"]),
  /** Rehacer la voz doblada con indicaciones (género, energía, notas) por hablante; `null` si el cambio no habla de la voz. */
  voz: z
    .object({
      indicaciones: z
        .array(
          z.object({
            hablante: z.enum(["mujer", "hombre", "todos"]),
            genero: z.enum(["mujer", "hombre"]).nullable(),
            energia: z.enum(["alta", "normal", "calma"]).nullable(),
            notas: z.string().max(300),
          }),
        )
        .min(1)
        .max(4),
    })
    .nullable(),
  /** `true` si dice que la música se distorsiona o que se oye el diálogo original debajo del doblaje: se rehace la mezcla. */
  separacion_fuerte: z.boolean().optional(),
  /** Doblar solo estas frases (n de la lista de frases de la referencia) y callar las demás; `[]` vuelve a doblar todas; `null`: igual. */
  doblar_solo: z.array(z.number().int().min(1)).max(20).nullable().optional(),
  /** Lo que el cambio pide y NO se puede hacer con lo que hay (una frase en español), o `null` si todo se aplicó. */
  no_aplicable: z.string().max(300).nullable(),
  resumen: z.string().min(1).max(400),
});
type Answer = z.infer<typeof answerSchema>;

export const EDIT_CHANGE_INSTRUCTIONS = `Eres el editor del montaje de un anuncio en vídeo (TikTok/Reels). Te paso la ficha del montaje actual y UN cambio que pide quien lo revisa. Aplica SOLO ese cambio y deja todo lo demás EXACTAMENTE igual: mismos textos carácter a carácter, mismos emojis, mismos saltos de línea (|), mismos tiempos y orden.

- Conserva fase y motivo de cada rótulo: el problema termina al aparecer producto/caja/solución; ningún cambio de música o doblaje puede prolongarlo sobre la solución.
- rotulos: los rótulos de la referencia, en orden, con desde_s (segundo desde el que se ven) y si son la llamada a la acción (cta). Cambia el texto, el orden, los tiempos, los emojis o quita/añade uno solo si el cambio lo pide. Si la ficha no trae rótulos de la referencia ni mapa del montaje, devuelve la lista vacía y el cambio va en texto_principal o cta.
- Mapa del montaje (si te lo paso): la duración del vídeo montado y sus planos (n, desde_s, hasta_s), tal como se ven. Con él, TODOS los rótulos que devuelves van en segundos del VÍDEO MONTADO (no de la referencia) y cada uno puede llevar plano: el plano en el que empieza (1 = el primero; −1 = el último, −3 = el antepenúltimo). «En los últimos 3 clips» → plano −3; «en el clip 2» → plano 2; «al final» → plano −1. Pon plano siempre que el cambio hable de clips o planos; si habla de segundos, plano null y desde_s exacto. El CTA va SIEMPRE en el penúltimo plano (plano −2, y sigue en el último) salvo que el cambio diga expresamente dónde va el CTA (regla aprobada del dueño, 07/12/2026: el CTA en los 2 últimos clips); entonces donde diga y cta_posicion_pedida true. desde_s es SIEMPRE el inicio de ese plano en el mapa (nunca 0 si el plano no es el primero). Cada frase que pide es un rótulo propio y el CTA va siempre solo en el suyo: «añade X y luego el CTA» son DOS rótulos seguidos (X en el plano anterior al del CTA), nunca uno con las dos frases. Si la ficha no trae rótulos, constrúyelos: el principal (texto_principal) desde el 0 y el CTA en el penúltimo plano, más los que pida el cambio. Los rótulos de la ficha que marco como «tiempos de la referencia» pásalos a segundos del vídeo montado (el principal sigue en el 0).
- texto_principal y cta: los rótulos de siempre del montaje (se usan si no hay rótulos de la referencia). Cámbialos solo si el cambio los pide o si no hay rótulos de la referencia.
- Los rótulos van en el idioma del anuncio, natural, aunque el cambio venga en español: «que diga que es en Berlín» → «…in Berlin…». El producto se nombra como en la ficha. Las marcas, tiendas y personajes de terceros se pueden nombrar (marketing orgánico): si el cambio pide una tienda o una marca, escríbela tal cual («que diga Lidl» → «…LIDL…», con las mayúsculas del rótulo), y una tienda nunca se cambia por el nombre del producto.
- Música: cambia_cancion true solo si el cambio pide otra música; entonces cancion_numero es el nº de la canción de la lista (el número que ve el dueño en la app y que va delante: «la canción 5» o «la navideña 5» es el nº 5, nunca la ref) y cancion_id su ref, o los dos null para el audio original de la referencia. Si no, cambia_cancion false y los dos null.
- doblar: «si» o «no» solo si el cambio pide doblar o no doblar el diálogo (o poner o quitar la voz original); si no, «igual». Poner «si» cuando ya se dobla NO cambia nada: no sirve para rehacer la voz.
- voz: si el cambio habla de cómo suena la voz doblada (de hombre o de mujer, susurrada, sin emoción, que imite a la referencia, más o menos energía…), devuelve las indicaciones por hablante: hablante es quién habla en la referencia («mujer», «hombre» o «todos» si no lo distingue); genero, la voz que tiene que tener el doblaje (null: la de la referencia); energia «alta» (emocionada, gritando de alegría), «normal» o «calma» (null: la de la referencia); notas, lo demás que pide, en una frase («que no susurre, que imite la emoción de la referencia»). La voz de esas frases se vuelve a generar con esas indicaciones. Si el cambio no habla de la voz, voz null. Solo se puede rehacer la voz si el diálogo se dobla.
- separacion_fuerte: true si el cambio dice que la música o la canción suena distorsionada, que no se separa bien la música del diálogo o que debajo del doblaje se oye la voz original; entonces se rehace la mezcla del doblaje con el separador fuerte (otra pasada sobre la música y sin saturar). Si no, false. Solo vale si el diálogo se dobla.
- doblar_solo: si el cambio dice QUÉ frases del diálogo se doblan («solo la cuenta atrás», «solo lo que dice el hombre al principio») o que a partir de un momento o de un plano no se oiga ninguna voz, devuelve los n de las frases de la referencia (te paso la lista con sus tiempos en la referencia) que SÍ se doblan y se oyen; todas las demás voces se callan (con canción elegida, sobre la canción solo suenan esas frases dobladas; sin canción, las demás frases se cambian por la música sin voz). «A partir del segundo clip ninguna voz» → solo las frases que empiezan antes de ese momento. Si lo que pide abarca varias frases de la lista (una oración que el oído partió en dos: «tres, dos, uno, vamos a ver cómo sale» son «Three, two, one.» y «Let's see how this turns out.»), elige TODAS: una frase pedida nunca se dobla a medias. Elige frases de habla, nunca la letra de una canción. Lista vacía si el cambio pide volver a doblar todo el diálogo; null si el cambio no habla de qué frases se doblan. Funciona también con una canción elegida: la voz doblada va encima de la canción. Implica doblar.
- no_aplicable: si el cambio pide algo que NO puedes hacer con estos campos (rótulos, textos, música, doblar sí/no, voz del doblaje, qué frases se doblan) —p. ej. cambiar la imagen, el clip, los cortes o la voz de un vídeo que no se dobla—, explícalo en una frase en español; si todo se puede aplicar, null. Nunca des por hecho algo que no está en estos campos.
- resumen: una frase en español con lo que has cambiado DE VERDAD en estos campos; nada que no hayas cambiado (si no cambias nada, dilo).
- Emojis de los rótulos que añades o cambias (una sola regla, orden de Emmanuel, 30/11/2026): si el cambio nombra un emoji concreto, ese; si no, cada emoji se queda si encaja con nuestro producto (te lo describo en la ficha) y con el mensaje, y si no encaja (alude a otro producto, otro color u otro tema: 🖤 en un producto rosa) se cambia por uno del producto o de su nicho. Los de emoción (😱 😍 😭) casi siempre encajan; una bandera de otro país pasa a la del país del anuncio. La descripción del producto (que_es) es solo para elegir emojis: no cambies palabras por ella. Esta regla vale también para los emojis que ya están en la ficha copiados de la referencia: si uno no encaja con nuestro producto (🖤 en una máquina rosa), cámbialo aunque el cambio no lo pida; los que pidió quien revisa (en este cambio o en los anteriores) no se tocan.
- Si te paso cambios que ya pidió antes, ya están en la ficha: se conservan TODOS tal cual (un cambio ya hecho no se pierde al pedir el siguiente). Solo si el cambio nuevo contradice uno anterior, manda el nuevo.
Responde solo con el JSON pedido.`;

export interface EditChangeInput {
  videoId: number;
  runId: number;
  /** Quien pidió el cambio (su tope de gasto; el dueño va al Mac). */
  userId: number;
  productId: number;
  product: { name: string; language: string; description?: string };
  instruction: string;
  cues: Array<ReferenceCue & { plano?: number | null; posicionPedida?: boolean }>;
  texts: { main: string; cta: string };
  song: { id: number; title: string } | null;
  dub: boolean;
  /** Los cambios que ya pidió antes en este vídeo (en orden), ya aplicados a la ficha: se conservan. */
  previous?: string[];
  /** Las frases que se oyen en la referencia (tiempos de la referencia), para `doblar_solo` (vídeo 166). */
  dialogue?: Array<{ desde: number; hasta: number; texto: string; tipo?: string }>;
  /** Las frases que ya se doblan solas (`dobladoSolo`), si las hay. */
  onlyPhrases?: Array<{ desde_s: number; hasta_s: number; texto: string }> | null;
  /** La parte del cambio que ya se hizo volviendo a generar el clip (no se da por no aplicable). */
  clipDone?: string | null;
  /** Los planos del último montaje (vídeo 172): con él los rótulos van en segundos del vídeo montado y por plano. */
  map?: EditMap | null;
  /** Si los tiempos de `cues` ya son del vídeo montado (rótulos fijados antes con el mapa) o de la referencia. */
  cuesInOutput?: boolean;
  /**
   * El cambio lo pide el revisor automático, no él: nunca cambia la canción ni el audio que eligió, ni cuenta como que él
   * pidió dónde va el CTA (vídeo 517: tomó la letra del audio original por habla y puso «Can Can»).
   */
  automatic?: boolean;
  gateway?: LlmGateway;
}

export interface EditChangeResult {
  cues: Array<ReferenceCue & { plano?: number | null; posicionPedida?: boolean }>;
  /** Los tiempos de `cues` son del vídeo montado (había mapa): el montador los respeta tal cual. */
  cuesInOutput: boolean;
  texts: { main: string; cta: string };
  /** `undefined`: la música no cambia; `null`: audio original; un id: esa canción. */
  songId: number | null | undefined;
  /** `undefined`: el doblaje no cambia. */
  dub: boolean | undefined;
  /** Indicaciones nuevas para rehacer la voz doblada; `undefined`: la voz no cambia. */
  voice: Array<Omit<VoiceDirection, "at">> | undefined;
  /** Rehacer la mezcla del doblaje con el separador fuerte (vídeo 165); `undefined`: no se pidió. */
  strongSeparation?: true;
  /** Doblar solo estas frases (vídeo 166); `null`: todas otra vez; `undefined`: no cambia. */
  onlyPhrases?: Array<{ desde_s: number; hasta_s: number; texto: string }> | null;
  /** Lo que se pidió y no se pudo aplicar (se le dice en una frase); `null`: todo aplicado. */
  notApplied: string | null;
  summary: string;
}

/** Claude aplica el cambio a la ficha. Lanza si no puede (sin Claude: `LlmCapReachedError`). */
export async function applyEditChange(input: EditChangeInput): Promise<EditChangeResult> {
  // Mover o quitar cortes no se puede aplicar aquí, pero ya no tumba el montaje (HaarZauber 48, 05/12/2026): se aplica
  // el resto del cambio y lo de los cortes queda anotado como no aplicado.
  const cutsNote = supportsEditChange(input.instruction) ? null : "Mover o quitar cortes del montaje todavía no se puede aplicar; se ha montado con los cortes de siempre.";
  const result = await applyEditChangeInner(input);
  return cutsNote ? { ...result, notApplied: [cutsNote, result.notApplied].filter(Boolean).join(" ") } : result;
}

async function applyEditChangeInner(input: EditChangeInput): Promise<EditChangeResult> {
  // Todas: con un tope, las canciones nuevas no se podían elegir (F5 de la auditoría de canciones).
  const songs = await listSongs();
  const asked = resolveSongRequest(input.instruction, songs);
  const ficha = {
    producto: input.product.name,
    ...(input.product.description ? { que_es: input.product.description } : {}),
    idioma: input.product.language,
    rotulos: input.cues.map((c) => ({ desde_s: c.startS, texto: c.text, cta: c.cta, fase: c.phase, motivo: c.reason, ...("plano" in c && c.plano != null ? { plano: c.plano } : {}) })),
    ...(input.map ? { tiempos_de_los_rotulos: input.cuesInOutput ? "vídeo montado" : "tiempos de la referencia (pásalos al vídeo montado)" } : {}),
    texto_principal: input.texts.main,
    cta: input.texts.cta,
    musica: input.song ? `canción ${songLabel(songs.find((s) => s.id === input.song!.id) ?? { ...input.song, number: null })}` : "audio original de la referencia",
    doblaje: input.dub ? "el diálogo se dobla al idioma del anuncio" : "sin doblar",
    ...(input.onlyPhrases?.length ? { doblado_solo: input.onlyPhrases.map((f) => `«${f.texto}» (${f.desde_s}–${f.hasta_s} s)`) } : {}),
  };
  const answer = await (input.gateway ?? getGateway()).call<Answer>({
    tier: "medium",
    stepKey: `montaje:${input.videoId}:cambio:${input.runId}`,
    userId: input.userId,
    productId: input.productId,
    rules: [],
    instructions: EDIT_CHANGE_INSTRUCTIONS + (await preferencesFor("montaje", { videoId: input.videoId, productId: input.productId })).text,
    content: [
      textPart(`Ficha del montaje actual:\n${JSON.stringify(ficha, null, 2)}`),
      ...(input.map
        ? [textPart(`Mapa del montaje actual (lo que se ve): dura ${input.map.duracionS} s y tiene ${input.map.planos.length} plano(s):\n${input.map.planos.map((p) => `plano ${p.n} (o ${p.n - input.map!.planos.length - 1}): ${p.desdeS}–${p.hastaS} s`).join("\n")}`)]
        : []),
      ...(input.dialogue?.length
        ? [textPart(`Frases que se oyen en la referencia (n: tiempos en la referencia, tipo, texto original):\n${input.dialogue.map((f, i) => `${i + 1}: ${f.desde}–${f.hasta} s, ${f.tipo ?? "?"}, «${f.texto}»`).join("\n")}`)]
        : []),
      textPart(`Canciones de la biblioteca (nº que ve el dueño · título (ref)):\n${songs.map(songLabel).join("\n") || "(ninguna)"}`),
      ...(input.previous?.length
        ? [textPart(`Cambios que ya pidió antes en este vídeo, en orden, y que YA están aplicados en la ficha (consérvalos todos; si el nuevo contradice uno, manda el nuevo):\n${input.previous.map((c, i) => `${i + 1}. ${c}`).join("\n")}`)]
        : []),
      textPart(`El cambio que se pide:\n${input.instruction}`),
      ...(input.automatic
        ? [textPart("Este cambio lo pide la revisión automática, no el dueño. La música es la que eligió él y NO se cambia: cambia_cancion false siempre, aunque el cambio proponga otra canción, quitarla o sustituir el audio (si lo propone, dilo en no_aplicable). El CTA va en el penúltimo plano aunque el cambio diga otro: cta_posicion_pedida false.")]
        : []),
      ...(input.clipDone
        ? [textPart(`La parte de este cambio que toca el vídeo generado («${input.clipDone}») YA se hizo: el clip se volvió a generar con esa corrección. No la pongas en no_aplicable ni en el resumen; aplica aquí solo lo que sea del montaje (si no queda nada, deja la ficha igual).`)]
        : []),
    ],
    maxTokens: 3_000,
    schema: answerSchema,
  });
  const data = answer.data;
  if (!data) throw new Error("Claude no devolvió la ficha cambiada.");
  const known = new Set(songs.map((s) => s.id));
  const byNumber = data.cancion_numero != null ? songs.find((s) => s.number === data.cancion_numero)?.id : undefined;
  const picked = byNumber ?? data.cancion_id;
  let songId = !data.cambia_cancion ? undefined : picked !== null && known.has(picked) ? picked : picked === null ? null : undefined;
  // Lo que pide con número o título lo traduce el código, no Claude (vídeo 299: «navideña 5» acabó en la ref 5 = nº 6).
  if (asked.kind === "song" && data.cambia_cancion) songId = asked.id;
  if (input.automatic) songId = undefined;
  const ctaRequested = (data.cta_posicion_pedida === true && !input.automatic) || input.cues.some((c) => c.cta && "posicionPedida" in c && c.posicionPedida === true);
  const withPlanes = !!input.map || !!input.cuesInOutput;
  const rows = withoutRepeatedCues([...data.rotulos].sort((a, b) => a.desde_s - b.desde_s), (row) => row.texto).map((row) => ({ startS: row.desde_s, source: "", text: row.texto.trim(), es: "", cta: row.cta, phase: row.fase ?? input.cues.find((c) => c.startS === row.desde_s)?.phase, reason: row.motivo ?? input.cues.find((c) => c.startS === row.desde_s)?.reason, plano: withPlanes && row.plano ? row.plano : null, ...(row.cta && ctaRequested ? { posicionPedida: true } : {}) }));
  const cues = withPlanes ? ctaInLastTwo(rows).map((c) => (c.cta && c.plano === -2 && input.map && input.map.planos.length >= 2 ? { ...c, startS: input.map.planos[input.map.planos.length - 2].desdeS } : c)).sort((a, b) => a.startS - b.startS) : rows;
  const result: EditChangeResult = {
    cues,
    // Sin mapa esta vez, los rótulos que ya estaban en tiempos del vídeo montado siguen en ellos (con sus planos).
    cuesInOutput: withPlanes && data.rotulos.length > 0,
    texts: { main: data.texto_principal.trim(), cta: data.cta.trim() },
    songId: songId === (input.song?.id ?? null) ? undefined : songId,
    dub: data.doblar === "igual" || (data.doblar === "si") === input.dub ? undefined : data.doblar === "si",
    ...voiceOf(data, input.dub),
    ...(data.separacion_fuerte && (data.doblar === "si" || (data.doblar === "igual" && input.dub)) ? { strongSeparation: true as const } : {}),
    ...onlyPhrasesOf(data, input),
    summary: data.resumen.trim(),
  };
  if (asked.kind === "question") result.notApplied = [result.notApplied, asked.question].filter(Boolean).join(" ");
  // Un cambio que no cambia nada no se da por aplicado (vídeo 299, montaje 567: «que no se oiga la música de la
  // referencia» con la canción ya sola): se dice que no cambió nada y por qué, salvo que ya se diga lo que no se pudo.
  if (!input.clipDone && !result.notApplied && changesNothing(input, result)) {
    const why = input.song ? `ya suena solo la canción «${input.song.title}» (el montaje no mezcla el audio de la referencia)` : "la ficha del montaje queda igual";
    result.notApplied = `Este cambio no cambia nada del montaje: ${why}.`;
  }
  return result;
}

/** Cómo ve Claude cada canción: el nº que ve el dueño en la app, el título y su ref interna. */
export function songLabel(song: Pick<SongInfo, "id" | "title" | "number">): string {
  return `${song.number === null ? "sin nº" : `nº ${song.number}`} · ${song.title} (ref ${song.id})`;
}

const foldSong = (text: string) => text.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, "");

/**
 * La canción que pide el texto con su número («la canción 5», «la canción navideña 5», «nº 5»): el nº que él ve en la app
 * (`songs.number`), nunca la ref interna. Si el número también es parte de un título («navideña 2» = el nº 2 o la
 * canción titulada «navideña2»), si hay títulos repetidos o si no existe ese nº, se pregunta cuál.
 */
export function resolveSongRequest(text: string, songs: Array<Pick<SongInfo, "id" | "title" | "number">>): { kind: "none" } | { kind: "song"; id: number } | { kind: "question"; question: string } {
  const match = /\bcanci[oó]n(?:\s+(navide[nñ]a))?\s+(?:n[º°o]\.?\s*|n[uú]mero\s+)?(\d{1,3})\b(?!\s*(?:s\b|seg|%))/i.exec(text) ?? /\b(navide[nñ]a)\s*(\d{1,3})\b(?!\s*(?:s\b|seg|%))/i.exec(text);
  if (!match) return { kind: "none" };
  const n = Number(match[2]);
  const byNumber = songs.filter((s) => s.number === n);
  const byTitle = match[1] ? songs.filter((s) => foldSong(s.title) === foldSong(`${match[1]}${n}`)) : [];
  const options = [...byNumber, ...byTitle.filter((s) => !byNumber.some((b) => b.id === s.id))];
  if (byNumber.length === 1 && byTitle.length === 0) return { kind: "song", id: byNumber[0].id };
  if (options.length === 0) return { kind: "question", question: `¿Qué canción? En la biblioteca no hay ninguna con el nº ${n}.` };
  if (options.length === 1) return { kind: "song", id: options[0].id };
  return { kind: "question", question: `¿Qué canción es «${match[0]}»? Puede ser ${options.map((s) => `${s.number === null ? "" : `nº ${s.number} · `}${s.title}`).join(", o ")}.` };
}

/**
 * El CTA en los 2 últimos planos también tras un cambio de montaje (regla aprobada del dueño, 07/12/2026,
 * `cta_dos_ultimos`): un CTA fijado en el último plano (plano −1) pasa al penúltimo (−2), salvo que él pidiera esa posición
 * (`posicionPedida`) u otro rótulo suyo ocupe ya los 2 últimos planos. Vídeos 283, 302 y 303: cualquier cambio (aunque
 * fuera solo del texto del CTA) lo dejaba clavado en el último plano, a veces 1,1 s.
 */
export function ctaInLastTwo<T extends { cta: boolean; plano?: number | null; posicionPedida?: boolean }>(cues: T[]): T[] {
  const i = cues.findIndex((c) => c.cta);
  if (i < 0 || cues[i].posicionPedida || cues[i].plano !== -1) return cues;
  if (cues.some((c, k) => k !== i && (c.plano === -1 || c.plano === -2))) return cues;
  return cues.map((c, k) => (k === i ? { ...c, plano: -2 } : c));
}

/**
 * Un rótulo repetido justo detrás de sí mismo es el mismo rótulo: se queda el primero, que sigue en pantalla hasta el
 * siguiente. EisWerk vídeo 134: «Vs...» guardado dos veces en el mismo segundo salía pintado doble.
 */
export function withoutRepeatedCues<T extends { cta: boolean }>(cues: T[], textOf: (cue: T) => string): T[] {
  const key = (c: T) => `${c.cta}|${textOf(c).replace(/…/g, "...").replace(/\s+/g, " ").trim().toLowerCase()}`;
  return cues.filter((c, i) => i === 0 || key(c) !== key(cues[i - 1]));
}

/** ¿La ficha queda exactamente igual que antes del cambio? */
export function changesNothing(input: Pick<EditChangeInput, "cues" | "texts">, result: EditChangeResult): boolean {
  const key = (c: { startS: number; text: string; cta: boolean; plano?: number | null }) => `${Math.round(c.startS * 100)}|${c.text.trim()}|${c.cta}|${c.plano ?? ""}`;
  const sameCues = result.cues.length === input.cues.length && result.cues.every((c, i) => key(c) === key(input.cues[i] as typeof c));
  return sameCues && result.texts.main === input.texts.main.trim() && result.texts.cta === input.texts.cta.trim() &&
    result.songId === undefined && result.dub === undefined && result.voice === undefined && !result.strongSeparation && result.onlyPhrases === undefined;
}

/** El esquema de edición no ejecuta cortes: rechazarlos antes de pedir una ficha que fingiría aplicarlos. */
export function supportsEditChange(instruction: string): boolean {
  try { assertSupportedEditChange(instruction); return true; } catch { return false; }
}

export function assertSupportedEditChange(instruction: string): void {
  if (/(?:quita|elimina|borra|suprime|recorta|corta|reordena|mueve|intercambia|remove|delete|trim|reorder)\b[^.\n]{0,70}\b(?:clips?|planos?|tomas?|segmentos?|segundos?|frames?)\b/i.test(instruction)) {
    throw new HttpError(409, "Este cambio requiere modificar los cortes del montaje y aún no se puede ejecutar aquí. No se ha aplicado.");
  }
}

/** Las frases que se doblan solas (vídeo 166), de los n que eligió Claude en la lista de la referencia. */
function onlyPhrasesOf(data: Answer, input: EditChangeInput): Partial<Pick<EditChangeResult, "onlyPhrases" | "dub">> {
  if (data.doblar_solo === undefined || data.doblar_solo === null) return {};
  if (data.doblar_solo.length === 0) return { onlyPhrases: null };
  const list = input.dialogue ?? [];
  const picked = [...new Set(data.doblar_solo)].map((n) => list[n - 1]).filter((f): f is NonNullable<typeof f> => !!f);
  if (!picked.length) return {};
  // Elegir frases es doblarlas: si el vídeo no se doblaba, ahora sí.
  return { onlyPhrases: picked.map((f) => ({ desde_s: f.desde, hasta_s: f.hasta, texto: f.texto })), ...(input.dub ? {} : { dub: true }) };
}

/**
 * La voz que pide el cambio. Sin doblaje (ni pedido ahora) no hay voz doblada que rehacer: no se da por aplicado, se dice
 * (orden de Emmanuel, 30/11/2026: un cambio que no se puede hacer no se da por hecho).
 */
function voiceOf(data: Answer, dubbing: boolean): Pick<EditChangeResult, "voice" | "notApplied"> {
  const notes = data.no_aplicable?.trim() || null;
  if (!data.voz) return { voice: undefined, notApplied: notes };
  const willDub = data.doblar === "si" || (data.doblar === "igual" && dubbing);
  if (!willDub) {
    const why = "La voz solo se puede cambiar en un vídeo con el diálogo traducido (doblado), y este no se dobla.";
    return { voice: undefined, notApplied: notes ? `${notes} ${why}` : why };
  }
  return { voice: data.voz.indicaciones.map((d) => ({ ...d, notas: d.notas.trim() })), notApplied: notes };
}

/** Las indicaciones de voz acumuladas: por hablante, la nueva sustituye a la anterior; las demás se conservan. */
export function mergeVoiceDirections(previous: VoiceDirection[], next: Array<Omit<VoiceDirection, "at">>, now: Date): VoiceDirection[] {
  const stamped = next.map((d) => ({ ...d, at: now.toISOString() }));
  const replaced = new Set(stamped.map((d) => d.hablante));
  // «todos» sustituye a todas las anteriores.
  const kept = replaced.has("todos") ? [] : previous.filter((d) => !replaced.has(d.hablante));
  return [...kept, ...stamped];
}

/** El resumen que se guarda y se enseña: lo hecho y, si algo no se pudo, una frase que lo dice. */
export function changeSummary(result: Pick<EditChangeResult, "summary" | "notApplied">): string {
  return result.notApplied ? `${result.summary} — No se pudo aplicar: ${result.notApplied}` : result.summary;
}

/** Apunta en el último cambio pedido lo que se comprobó en el vídeo montado (si quedó como se pidió o qué no). */
export async function recordChangeCheck(videoId: number, verdict: string): Promise<void> {
  const [video] = await getDb().select({ override: schema.videos.editOverride }).from(schema.videos).where(eq(schema.videos.id, videoId));
  const override = video?.override;
  if (!override?.cambios.length) return;
  const cambios = [...override.cambios];
  cambios[cambios.length - 1] = { ...cambios[cambios.length - 1], comprobacion: verdict.slice(0, 600) };
  await getDb().update(schema.videos).set({ editOverride: { ...override, cambios } }).where(eq(schema.videos.id, videoId));
}

/** Guarda en el vídeo lo que dejó el cambio: rótulos, textos, música, doblaje y el cambio ya hecho en el historial. */
export async function saveEditChange(videoId: number, override: EditOverride, result: EditChangeResult, keepCues: boolean, now: Date): Promise<void> {
  const done = override.pendiente;
  const next: EditOverride = {
    // Lo demás que guarde el vídeo (hasta dónde va el gancho, las indicaciones de voz…) se conserva.
    ...override,
    rotulos: keepCues || result.cuesInOutput ? result.cues.map((c) => ({ desde_s: c.startS, texto: c.text, cta: c.cta, fase: c.phase, motivo: c.reason, ...(c.plano ? { plano: c.plano } : {}), ...(c.posicionPedida ? { posicionPedida: true } : {}) })) : override.rotulos,
    ...(keepCues || result.cuesInOutput ? { rotulosEnSalida: result.cuesInOutput } : {}),
    cambios: done ? [...override.cambios, { ...done, resumen: `${done.clip ? `Clip generado otra vez con la corrección «${done.clip}». ` : ""}${changeSummary(result)}` }].slice(-30) : override.cambios,
    pendiente: null,
    ...(result.voice ? { voz: mergeVoiceDirections(override.voz ?? [], result.voice, now) } : {}),
    ...(result.strongSeparation ? { separacionFuerte: now.toISOString() } : {}),
    ...(result.onlyPhrases !== undefined ? { dobladoSolo: result.onlyPhrases ? { frases: result.onlyPhrases, at: now.toISOString() } : null } : {}),
  };
  const [current] = await getDb().select({ kind: schema.videos.kind }).from(schema.videos).where(eq(schema.videos.id, videoId));
  await getDb()
    .update(schema.videos)
    .set({
      editOverride: next,
      editMainText: result.texts.main,
      editCtaText: result.texts.cta,
      // Quitar la canción de un vídeo por tomas es «Sin canción»: ahí nunca suena el audio de la referencia.
      ...(result.songId !== undefined ? audioColumns(result.songId === null && porTomas(current?.kind) ? NO_SONG : result.songId) : {}),
      ...(result.dub !== undefined ? { dubDialogue: result.dub } : {}),
      updatedAt: now,
    })
    .where(eq(schema.videos.id, videoId));
}

/**
 * Una vez por `key` (al arrancar el worker): deshace los cambios pedidos de un vídeo y lo vuelve a montar como en el
 * montaje `runId` (sus mismos rótulos de la tarjeta; los de la referencia, de la lectura guardada).
 */
export async function undoEditChangesOnce(key: string, videoId: number, runId: number, now: Date = new Date()): Promise<void> {
  const { getSetting, setSetting } = await import("@/db/client");
  const { getActiveUser } = await import("@/server/auth");
  if (await getSetting<string>(key)) return;
  await setSetting(key, now.toISOString());
  const [video] = await getDb().select().from(schema.videos).where(eq(schema.videos.id, videoId));
  const [run] = await getDb().select({ spec: schema.editRuns.spec, videoId: schema.editRuns.videoId }).from(schema.editRuns).where(eq(schema.editRuns.id, runId));
  const user = video ? await getActiveUser(video.createdBy) : null;
  if (!video || !user || run?.videoId !== videoId) return;
  const texts = (run.spec as { texts?: { main: string; cta: string } }).texts;
  await getDb()
    .update(schema.videos)
    .set({ editOverride: null, ...(texts ? { editMainText: texts.main, editCtaText: texts.cta } : {}) })
    .where(eq(schema.videos.id, videoId));
  try {
    const { runId: next } = await queueEdit({ ...video, editOverride: null, ...(texts ? { editMainText: texts.main, editCtaText: texts.cta } : {}) }, await getProductFor(user, video.productId), user.id, now);
    console.log(`[montaje] Vídeo ${videoId}: cambios pedidos deshechos (${key}), se monta otra vez como el montaje ${runId}: montaje ${next}.`);
  } catch (error) {
    console.warn(`[montaje] No se pudo volver a montar el vídeo ${videoId} (${key}): ${error instanceof Error ? error.message : error}`);
  }
}
