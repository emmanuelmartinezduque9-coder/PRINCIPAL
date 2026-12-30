import { mercadoDe } from "@/lib/mercados";
import { escenasPorSitio, referenciaGancho, revisarAdaptacion, rangoGancho, frasesFijas } from "./adaptar-control";
import { porTomas } from "@/lib/video-por-tomas";
import { applyStoreIdentity } from "./localization";
import { storeIdentityForVideo } from "./pinterest";
import { changesAppearance } from "./correccion-tramo";
import { withoutReference } from "./reference-state";
import { CONTINUITY_NOT_PRODUCT, productCorrectionSentence, productFirstParagraph } from "./producto-fiel";
import { isWallLamp, modeTags, twoModesParagraph, wallLampClip, wallLampImage } from "./lampara-pared";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { getObjectStore } from "@/lib/object-store";
import { functionalEvidenceFrames } from "@/server/videos/estilo-competencia";
import { fitImageRefs, MAX_IMAGE_REFS, NANO_BANANA_MAX_REFS } from "@/server/videos/manifest";
import { cardPlanOf, phaseOrders } from "@/server/videos/card-plan";
import { segmentAudioProblem, segmentPrompt } from "@/server/videos/segment-plan";
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import type { HfMediaRef, HfUpscaleRequest, HfVideoRequest } from "@/connectors/higgsfield";
import { getDb, schema } from "@/db/client";
import { imagePart, textPart, type LlmContent } from "@/llm/content";
import { generatedModel } from "./tomas";
import { isSeedance, clipResolutionFor, wanDurationSeconds, musePadding, CLIP_MODEL_LABEL, MOTION_TRANSFER, MUSE_VIDEO, OBJECT_SWAP, SOURCE_LIMITS, WAN_PRIME, isWan, resolveVideoClipModel } from "@/lib/clip-models";
import type { AutoPersonAvatar, ReferencePerson } from "@/lib/video-people";
import type { AuthUser } from "@/server/auth";
import { readAvatarImage } from "@/server/avatars";
import { ensureMedia } from "@/server/higgsfield";
import { HttpError } from "@/server/http";
import { makeThumbnail } from "@/server/media/ffmpeg";
import { readProductPhoto, type PhotoInfo } from "@/server/photos";
import type { Product } from "@/server/products";
import type { VariantInfo } from "@/server/variants";
import type { Analysis } from "@/server/videos/analysis";
import type { Brief } from "@/server/videos/brief";
import type { GenDeps, GenerationKind } from "@/server/videos/generations";
import { localizationGuide, NO_FLOATING_LOGOS, type Market } from "@/server/videos/localization";
import type { ManifestItem, ManifestRefs } from "@/server/videos/manifest";
import { learnedSuffix } from "@/server/videos/mejoras/corrections";
import { correctionsPrompt, ownerCorrections, PHONE_LOOK, PLACE_IS_REFERENCE, readPinterestImage, readyPinterestRefs, requirePinterestRefs } from "@/server/videos/pinterest";
import { fitPrompt } from "@/server/videos/prompt-limit";
import { checkImagePrompt, checkVideoPrompt, PROMPT_BLACKLIST, PROMPT_ERROR, withoutAddresses, withoutBlacklist } from "@/server/videos/prompt-check";
import type { Video } from "@/server/videos/videos";
import { soloConcepto, ventanasDeHistoria, ISOLATED_SHOT_BASE, normalizeScenes, sceneIndexOf, sceneStartIndex, MAX_SHOTS, pairAt, shotSourceIndex, ideaTimeline, multiShotsOf, normalizeShots, ritmoDeTomas, shotClipSeconds, type lugaresCambiados, type BodyScene, type ShotPlace } from "@/server/videos/tomas";

export { MAX_SHOTS, MIN_SHOT_MS, normalizeShots, shotClipSeconds, shotsOf, type ShotPlace } from "@/server/videos/tomas";

/**
 * «Desde cero» (orden de Emmanuel, 28/11/2026): el dueño escribe su idea entera en la tarjeta («Tu idea», columna
 * `adaptation`) y sube un vídeo de referencia que SOLO aporta el ritmo y la edición: cuántos planos, cuánto dura cada
 * uno, dónde caen los cortes (y con ellos el drop de la canción), la canción y el estilo de los rótulos. Nada de lo que
 * se ve en la referencia pasa al vídeo.
 *
 * El flujo, sin botones (la única parada es mirar las imágenes):
 * 1. El desglose (`desdeCeroAsk`) reparte la idea en tomas sobre los cortes de la referencia y escribe, por toma, qué
 *    buscar en Pinterest, el prompt de la imagen (Nano Banana) y el del clip (Seedance 2.5). Se guarda con la forma de
 *    siempre: las tomas en `places` (con sus prompts) y la primera también en `imagePrompt` / `videoPrompt`.
 * 2. Una imagen de inicio por escena explícita (05/12/2026), con Pinterest, personas reales y producto exacto.
 *    Los análisis antiguos sin sceneIndex conservan la apertura única.
 * 3. Tras aprobar todas las imágenes, cada toma (o pareja) usa la imagen de SU escena como start_image,
 *    con Seedance 2.5 y Topaz. Tomas independientes de una escena comparten el mismo inicio.
 * 4. El montaje empalma las tomas con la duración de cada una (`splicePlan`) y monta encima la edición de la
 *    referencia (sus cortes, su canción sin la voz y sus rótulos, con el texto de esta idea).
 *
 * Las generaciones usan los constructores de este módulo (`buildDesdeCeroRequest`); el núcleo del dinero
 * (envío único, seguimiento, aprobar y rechazar) es el de siempre (`generations.ts`).
 */

export const DESDE_CERO = "desde_cero";
export const isDesdeCero = (video: { kind: string }) => porTomas(video.kind);

const NO_FRAME = "Aprueba primero la imagen de esta toma.";
const NO_SHOT = "Esa toma ya no existe: el desglose cambió.";
const NO_ANALYSIS = "Haz primero el desglose.";

// ───────────────────────── Forma del desglose ─────────────────────────

const seconds = z.number().min(0);
const filled = z.string().min(1);

const shotSchema = z.object({
  ownerEnvironment: z.boolean().optional().describe("La referencia de entorno del dueño cubre el tipo de sitio de ESTA escena."),
  sceneIndex: z.number().int().nonnegative().optional().describe("Número del escenario, base cero: el mismo en todas las tomas con el mismo sitio. Una pareja siempre lo comparte."),
  estado: z.string().optional(),
  continuidad: z.string().optional(),
  golpe: z.boolean().optional(),
  clipPropio: z.boolean().optional(),
  sitio: z.string().optional().describe("OBLIGATORIO. Id corto del ESCENARIO («mcdonalds», «casa»). El MISMO en todas las tomas que pasan en ese escenario aunque cambien el plano, el encuadre, la acción, el objeto o el rincón: la cola, la ventanilla y abrir la caja dentro del coche son «mcdonalds»; el sofá, la mesa y la cocina de la misma casa son «casa»."),
  sitioPedido: z.string().optional().describe("Solo si el dueño pide con sus palabras un lugar distinto al de la referencia para esta toma: copia LITERAL esas palabras suyas. Si no, vacío."),
  continuesFrom: z.number().int().nonnegative().optional().describe("Índice base cero de la toma anterior si es el resultado tras un corte en la misma escena, mismas personas/manos y objeto."),
  actionFromReference: z.boolean().optional().describe("Solo con Wan: la acción de esta toma copia un gesto concreto de SU toma de la referencia."),
  startS: seconds.describe("Inicio de la toma en el vídeo, en segundos."),
  endS: seconds.describe("Fin de la toma, en segundos."),
  description: filled.describe("Qué se ve y qué pasa en esta toma, en español, en una o dos frases."),
  place: filled.describe("El sitio de la toma, en inglés y localizado al país («bike shop in Germany at night»)."),
  action: filled.describe("La acción de la toma, en español."),
  keepObjects: z.array(z.string()).describe("Objetos que exige la acción, en inglés."),
  peopleIds: z.array(z.string()).describe("Ids de las personas de people que salen en esta toma (vacío si no sale nadie o solo unas manos sin cara)."),
  productVisible: z.boolean().describe("Si se ve el producto."),
  packagingVisible: z.boolean().describe("Si se ve la caja o el embalaje del producto."),
  workingVisible: z.boolean().describe("Si se ve el producto funcionando (su luz, su efecto)."),
  search: filled.describe("Qué foto real buscar en Pinterest para el sitio de esta toma, en español (sitio, país, luz, época)."),
  speech: z.string().describe("La frase que dicen en voz alta en esta toma, traducida al idioma del anuncio; vacío si nadie habla."),
  speakers: z.array(z.string()).describe("Ids de people que dicen la frase (todos a la vez si la dicen juntos); vacío si nadie habla o habla quien graba."),
  imagePrompt: z.string().describe("Un prompt Nano Banana por escena con los marcadores {…}; solo en su primera toma, vacío en las demás."),
  videoPrompt: filled.describe("Prompt del clip de esta toma, en inglés, con los marcadores {…}."),
});

/** Las tomas que se apartaban del lugar de la referencia, devueltas a él, también en lo que leen Pinterest y el clip. */
export function conLugaresDeLaReferencia<T extends z.infer<typeof shotSchema>>(shots: T[], cambiados: ReturnType<typeof lugaresCambiados>): T[] {
  return shots.map((shot, i) => {
    const cambio = cambiados.find((c) => c.index === i);
    if (!cambio) return shot;
    const base = shots[cambio.comoToma];
    return { ...shot, sitio: cambio.debeSer, sceneIndex: base.sceneIndex, place: base.place, search: base.search, ownerEnvironment: base.ownerEnvironment, imagePrompt: "",
      videoPrompt: `This shot happens in the SAME place as shot ${cambio.comoToma + 1} (${base.place}), with the same background and light; ignore any other room, table or furniture named below. ${shot.videoPrompt}` };
  });
}

export const tomaAdaptada = shotSchema.extend({
  sitio: z.string().min(1).describe("Id corto del sitio físico («salon-sofa», «cocina-congelador», «aldi-pasillo»). El MISMO id en todas las tomas que pasan en el mismo sitio aunque cambien el plano, el encuadre, la acción o haya un corte; un id nuevo solo si de verdad cambia el sitio."),
  papel: z.enum(["gancho", "cuerpo", "cta"]),
  tramos: z.array(z.object({ desde: seconds, hasta: seconds, quePasa: z.string() })),
  cuentaAtrasConManta: z.boolean(),
  action: z.string(),
});

const personSchema = z.object({
  id: filled.describe("Id corto y estable («p1», «p2»)."),
  gender: z.enum(["mujer", "hombre"]),
  approxAge: z.number().int().min(1).max(100),
  notes: filled.describe("Cómo es y qué ropa lleva, en español, según el público del producto (p. ej. «ciclista atlético, ropa de ciclismo ajustada»)."),
});

export const desdeCeroSchema = z.object({
  continuidad: z.string().optional(),
  internalNotes: z.array(z.string()).optional().describe("Ajustes internos si difieren las escenas de la idea y las tomas de referencia; nunca preguntas."),
  conceptLogic: filled.describe("Por qué funciona la idea, en una frase, en español."),
  shots: z.array(shotSchema).min(1).max(MAX_SHOTS),
  people: z.array(personSchema).max(4),
  angleAudience: z
    .object({ gender: z.enum(["mujer", "hombre"]).nullable(), approxAge: z.number().int().min(0).max(120).nullable(), label: z.string() })
    .nullable(),
  localization: z
    .array(z.object({ kind: z.enum(["lugar", "tienda", "moneda", "bandera", "calle", "matricula", "rotulo", "marca", "otro"]), original: filled.max(200), target: filled.max(200) }))
    .max(30),
  editTexts: z.object({ main: filled.max(200), cta: filled.max(200) }),
});
export type DesdeCeroAnswer = z.infer<typeof desdeCeroSchema>;

/**
 * Convierte la respuesta de Claude en un desglose con la forma de siempre (`Analysis`): las tomas en `places` y en
 * `shots`, la primera en `imagePrompt` / `videoPrompt`, y las personas con sus apariciones (para `assignPeople`).
 */
export function toAnalysis(answer: DesdeCeroAnswer, segmentMs: number | null, cutsMs: number[], referenceTakes?: import("./tomas").ReferenceTake[], options: { wan?: boolean; historia?: boolean } = {}): Analysis {
  const conceptTakes = options.historia && segmentMs === null ? referenceTakes : undefined;
  if (conceptTakes) referenceTakes = undefined;
  const timeline = segmentMs === null ? ideaTimeline(answer.shots, options.historia) : null;
  segmentMs = timeline?.segmentDurationMs ?? segmentMs!;
  // Si Claude devuelve más escenas que planos, conserva todas sus acciones en grupos consecutivos.
  const assigned = referenceTakes && answer.shots.length > referenceTakes.length
    ? referenceTakes.map((_, i) => {
      const group = answer.shots.slice(Math.floor(i * answer.shots.length / referenceTakes.length), Math.floor((i + 1) * answer.shots.length / referenceTakes.length));
      return { ...group[0], description: group.map(s => s.description).join("; "), action: group.map(s => s.action).join("; "), videoPrompt: group.map(s => s.videoPrompt).join("\n"), speech: group.map(s => s.speech).filter(Boolean).join(" "), peopleIds: [...new Set(group.flatMap(s => s.peopleIds))], speakers: [...new Set(group.flatMap(s => s.speakers))] };
    }) : answer.shots;
  const shots = timeline?.shots ?? normalizeShots(assigned.map((s) => ({ ...s })), segmentMs, cutsMs, referenceTakes);
  // Una imagen por escenario, no por acción ni por encuadre (Emmanuel, 18/12/2026, vídeo 151: 8 imágenes en vez de 2).
  // «Adaptar referencia» ya agrupa por sitio en su propio desglose.
  if (options.historia) shots.forEach((s, i) => { s.sitio = s.sitio?.trim().toLowerCase() || String(s.sceneIndex ?? i); });
  const golpe = shots.some(s => s.golpe) ? shots.findIndex(s => s.golpe) : shots.findIndex(s => s.workingVisible);
  const porEscenario = !shots.some((s) => "papel" in s) && shots.every((s) => s.sitio?.trim());
  if (porEscenario) {
    shots.forEach((s, i) => { if (!options.historia && !options.wan && s.continuesFrom === i - 1 && i > 0) s.sitio = shots[i - 1].sitio; });
    escenasPorSitio(shots);
  }
  const ids = new Set(answer.people.map((p) => p.id));
  const people: ReferencePerson[] = answer.people.map((person) => {
    const appearances = shots
      .map((shot, i) => ({ startS: shot.startS, endS: shot.endS, shot: i + 1, inShot: shot.peopleIds.includes(person.id) }))
      .filter((a) => a.inShot)
      .map(({ startS, endS, shot }) => ({ startS, endS: Math.max(endS, startS + 0.1), shot }));
    return {
      id: person.id,
      gender: person.gender,
      approxAge: person.approxAge,
      notes: person.notes,
      opening: shots[0]?.peopleIds.includes(person.id) ?? false,
      appearances: appearances.length > 0 ? appearances : [{ startS: 0, endS: segmentMs / 1000, shot: 1 }],
    };
  });
  const places: ShotPlace[] = normalizeScenes(shots.map((shot, i) => ({
    // Desglose nuevo sin escenas marcadas: cada toma es su propia escena (nunca vuelve a la imagen única).
    sceneIndex: shot.sceneIndex ?? (shots.some((s) => s.sceneIndex !== undefined) ? undefined : i),
    ...(options.historia ? { historia: true as const, clipPropio: i === 0 && !!shot.clipPropio, golpe: i === golpe,
      estado: shot.estado, continuidad: shot.continuidad || answer.continuidad } : {}),
    ...(porEscenario ? { sitio: shot.sitio } : {}),
    // Con Wan nunca hay parejas: cada toma es un plano continuo con su propio clip.
    ...(shot.continuesFrom !== undefined && !options.historia && !options.wan ? { continuesFrom: shot.continuesFrom } : {}),
    ...(options.wan && !options.historia && referenceTakes && shot.actionFromReference ? { actionFromReference: true } : {}),
    startS: shot.startS,
    endS: shot.endS,
    place: shot.place,
    action: shot.action,
    keepObjects: shot.keepObjects,
    ownerEnvironment: shot.ownerEnvironment ?? false,
    imagePrompt: shot.imagePrompt,
    videoPrompt: referenceTakes && !options.historia ? `${shot.videoPrompt}\nThis scene only, local action window 0–${referenceTakes[i].duracionS} s. Reference shot framing and movement (structure only): ${referenceTakes[i].camara}. Do not import the reference scene or another shot. Keep the exact product from its supplied photos.` : shot.videoPrompt,
    description: shot.description,
    peopleIds: shot.peopleIds.filter((id) => ids.has(id)),
    productVisible: shot.productVisible,
    packagingVisible: shot.packagingVisible,
    workingVisible: shot.workingVisible,
    search: shot.search,
    speech: shot.speech.trim(),
    speakers: shot.speakers.filter((id) => ids.has(id)),
  })));
  const main = people[0];
  return {
    ...(conceptTakes ? { conceptTakes } : {}),
    ...(referenceTakes ? { referenceTakes } : {}),
    ...(referenceTakes ? { internalNotes: [...(answer.internalNotes ?? []), ...(referenceTakes.length !== answer.shots.length ? [`Reparto en orden de ${answer.shots.length} escenas sobre ${referenceTakes.length} tomas reales; se conservan todos los límites y duraciones de referencia.`] : [])] } : {}),
    conceptLogic: answer.conceptLogic,
    shots: shots.map((shot) => ({ startS: shot.startS, endS: shot.endS, seen: shot.description, action: shot.action, onScreenText: "" })),
    adaptation: [],
    risks: [],
    frameUse: "start_image",
    imagePrompt: places[0].imagePrompt,
    videoPrompt: places[0].videoPrompt,
    places,
    people,
    personaRef: main ? { present: true, gender: main.gender, approxAge: main.approxAge, notes: main.notes } : { present: false, gender: "desconocido", approxAge: null, notes: "" },
    angleAudience: answer.angleAudience,
    localization: answer.localization,
    editTexts: answer.editTexts,
    questions: [],
  };
}

// ───────────────────────── Instrucciones del desglose ─────────────────────────

const secondsText = (ms: number) => `${(ms / 1000).toFixed(2).replace(".", ",")} s`;

export const PLACEHOLDERS = `Marcadores (los resuelve la aplicación con el número real de cada foto adjunta; escríbelos EXACTOS, con llaves):
- {PERSON:<id>}: la foto real de la persona <id> de people (su cara y su cuerpo reales; la ropa la describes tú). En la imagen se convierte en «image N»; en el clip, en «@ImageN».
- {ARTICLE}: la foto principal del producto; {ARTICLES}: todas sus fotos.
- {PACKAGING}: la caja o el embalaje del producto.
- {WORKING}: el producto funcionando (su luz, su efecto).
- {PLACE}: las fotos reales de Pinterest del sitio de la toma (solo en imagePrompt).
- {START}: la imagen aprobada del escenario de esta toma (su primer segundo).
No escribas «image 3», «@Image2» ni ningún número: solo los marcadores. Un marcador cuya foto no exista se quita con su frase.`;

/** Instrucciones del desglose de «Desde cero». */
/** Lo que cambia en el desglose con Wan 3.0 Prime (método aprobado el 07/12/2026; arreglos del vídeo 297). */
export function historiaDesgloseRules(libre: boolean): string {
  return `

CÓMO SE RUEDA CON MUSE VIDEO 2.0 (método aprobado del dueño el 20/12/2026; manda sobre las instrucciones de videoPrompt, continuesFrom y número de tomas de arriba): todas las tomas del mismo sitio salen de UN SOLO clip con cortes duros dentro, así que cuentan UNA historia con la misma persona, la misma ropa, el mismo coche o la misma habitación. No uses continuesFrom.
- ${CAMERA_RULE}
- Historia: gancho (la idea del concepto) → el problema se ve → sale el producto → se usa paso a paso → el producto funciona (golpe) → resultado tan llamativo como el de la referencia → la persona disfruta del resultado. Antes y después tienen que ser opuestos y entenderse sin sonido (sucio/limpio, frío/calor, vacío/lleno, desordenado/ordenado), según lo que el producto hace de verdad.${libre ? `
- Entre 8 y 10 tomas y de 10 a 14 s en total, salvo que el dueño pida otro número de tomas u otra duración (máximo 10 tomas): cada toma de 0,6 a 1,5 s; el gancho puede durar de 2 a 5,5 s y la última hasta 2,2 s. Ninguna toma repite el mismo momento desde otro ángulo.` : ""}
- sitio: casi siempre 1 o 2. El interior y el exterior del mismo coche, o dos rincones de la misma casa, son el mismo sitio. Un sitio nuevo solo si la historia cambia de verdad de lugar (tienda → aparcamiento).
- clipPropio: true solo en la primera toma y solo si el gancho es una acción larga de un solo plano (3 s o más) que necesita sus propios tiempos.
- continuidad: en inglés, una frase por sitio con lo que no cambia nunca: quién es la persona (edad, pelo, complexión), el coche con modelo, color y matrícula alemana inventada, los objetos grandes, el lugar exacto, el tiempo y la luz. Igual, palabra por palabra, en todas las tomas de ese sitio.
- estado: en inglés, la ropa completa, la limpieza y el estado de la persona y del producto en ESA toma. Palabra por palabra igual en las tomas que comparten estado; cambia una sola vez, cuando la historia lo cambia, y el cambio tiene que verse o pasar con sentido.
- golpe: true en una sola toma: aquella en la que el producto se despliega, se enciende o hace su efecto.
- videoPrompt: en inglés, de 150 a 450 caracteres: encuadre y ángulo + la acción exacta ya en marcha + el resultado visible. Di con qué mano o con qué gesto real se usa el producto, según sus fotos y su ficha. Sin estilo, sin duración, sin cortes, sin repetir la ropa ni el lugar: eso lo pone la app. Los planos alternan general, primer plano, primera persona y perfil.
- imagePrompt: el primer fotograma del vídeo en ese sitio, con la persona en su estado inicial y el producto sin usar (o sin salir todavía).`;
}

export function wanDesgloseRules(noReference: boolean): string {
  return `

CON WAN 3.0 PRIME (método aprobado del dueño): cada toma es UN SOLO PLANO CONTINUO de cámara, sin cortes dentro. No uses continuesFrom (nunca parejas antes/después) y no escribas en videoPrompt cortes, «cut to», «hard cut», secuencias editadas, varios planos ni cambios de ángulo: una acción continua de principio a fin. No escribas en videoPrompt cuánto dura el clip ni rellenos («the clip lasts 4 s», «the rest continues…»): cada toma dura lo que SU toma de la referencia y la app pone esa duración. Si en la toma se ven cajas del producto (una estantería llena, cajas apiladas, una caja en la mesa), packagingVisible es true y el prompt dice que son las cajas exactas de {PACKAGING}.${noReference ? "" : " actionFromReference: true SOLO si la acción de esta toma copia un gesto concreto que se ve en SU toma de la referencia (p. ej. presionar la cabeza del muñeco → levanta las dos manos → risas), también en el gancho y en las tomas cortas; false en aperturas, revelaciones, sacar algo de la caja y planos de ambiente."}`;
}

// La acción sigue enérgica, pero los acercamientos son suaves (20/12/2026).
const CAMERA_RULE = "Cámara: zoom o acercamiento siempre suave y corto (máximo 10 % en toda la toma), nunca rápido ni salto a primerísimo plano. Producto como máximo a media altura del cuadro, con la mano y el entorno visibles.";
const CAMERA = "Keep zooms and push-ins soft and short (10% max per shot), never fast or jumping to macro. Keep product at most half the frame height with hand and surroundings visible.";
const DIRECT = "Start directly with Shot 1 of this clip. Never recreate any earlier scene or the hook.";

export const ENERGY_RULE =
  "Ritmo: rápido y enérgico, a la velocidad real de la toma (anuncio viral, dopamínico): la acción empieza ya en marcha y ocurre deprisa y con decisión, las personas se mueven con energía salvo que el dueño o la referencia pidan lentitud. " + CAMERA_RULE;

export const ENERGY_PACING =
  "Pacing: energetic, dopamine-driven short-form rhythm at real-time speed. The action is already in motion from the first frame and happens fast and decisively; people move with quick, lively energy. Never slow motion.";

export function camaraSuave(text: string, literal = "") {
  const cambio = (nuevo: string) => (match: string) => literal.toLowerCase().includes(match.trim().toLowerCase()) ? match : nuevo;
  return text
    .replace(/\b(?:(?:fast|quick|rapid|snap)[ -]+(?:crash[ -]+)?(?:push[ -]?in|zoom(?:[ -]in)?|dolly[ -]in|punch[ -]?in)|crash[ -]zoom)\b/gi, cambio("very slight, soft push-in"))
    .replace(/\b(?:quickly|rapidly|fast) (pushes in|zooms in|dollies in)\b/gi, (match, move) => cambio(`softly ${move} just slightly`)(match))
    .replace(/\bextreme close[ -]up\b/gi, cambio("close-up"))
    .replace(/ *\buntil it fills (?:half (?:of )?)?the frame\b/gi, cambio(""));
}

/** ¿La tarjeta o la toma de la referencia piden de verdad algo lento? Entonces no se fuerza el ritmo rápido. */
const SLOW_ASKED = /\b(?:slow(?:ly|[- ]motion)?|lent[oa]s?|lentamente|despacio|zeitlupe|langsam|con calma)\b/i;
export function slowRequested(...texts: Array<string | null | undefined>): boolean {
  return texts.some((text) => !!text && SLOW_ASKED.test(text));
}

const MOTION = "(?=(?:,?\\s+[a-z]+)?[ -]+(?:push(?:es|ing)?|push-in|pull(?:s|ing)?|pull-out|pans?|panning|tilts?|dolly|track(?:s|ing)?|orbits?|glides?|camera|motion|movements?|moves?|drifts?|zoom(?:s|ing)?|arcs?|reveals?|sweeps?|turns?|rotation|spins?|walks?|approach(?:es)?|shots?|handheld|framing|sways?|swaying)\\b)";
const SLOW_WORDS: Array<[RegExp, string]> = [
  [/\bslow[- ]motion\b/gi, "real-time speed"],
  [/\bslowly\b/gi, "quickly"],
  [new RegExp(`\\bslow${MOTION}`, "gi"), "fast"],
  [/\bgently\b/gi, "briskly"],
  [new RegExp(`\\bgentle${MOTION}`, "gi"), "quick"],
  [/\bcalmly\b/gi, "energetically"],
  [new RegExp(`\\bcalm${MOTION}`, "gi"), "lively"],
  [/\bsmoothly\b/gi, "swiftly"],
  [new RegExp(`\\bsmooth${MOTION}`, "gi"), "fast"],
  [/\bsteadily\b/gi, "rapidly"],
  [new RegExp(`\\bsteady${MOTION}`, "gi"), "fast-moving"],
  [/\bdrifts\b/gi, "sweeps"],
  [/\bdrifting\b/gi, "sweeping"],
  [/\bdrift\b/gi, "sweep"],
];

/** Cambia las palabras de movimiento lento de un prompt por su versión rápida (conserva la mayúscula inicial). */
export function withEnergy(text: string, literal = ""): string {
  return camaraSuave(text, literal).split(/(\b(?:(?:slowly|slow|gently|gentle|softly|soft|smoothly|smooth|steadily|steady),?\s+)+(?:push(?:es|ing)?[ -]?in|zoom(?:s|ing)?|dolly[ -]in)\b)/gi).map((out, i) => {
    if (i % 2) return out;
    for (const [pattern, fast] of SLOW_WORDS) out = out.replace(pattern, (word) => (word[0] === word[0].toUpperCase() ? fast[0].toUpperCase() + fast.slice(1) : fast));
    return out;
  }).join("");
}

/**
 * Las frases que citan una foto que no se adjunta («image 5» con 3 adjuntos; «@Image6» en un clip de 4) se quitan en
 * código: rehacer el desglose con el error como corrección no lo arreglaba (vídeos 226 y 237: el mismo «image 5 no
 * existe» cada media hora).
 */
export function withoutMissingImages(text: string, count: number, clip: boolean): string {
  const cites = clip ? /@Image(\d+)/g : /(?<![\p{L}\p{N}_])image\s*\[?\s*(\d+)\s*\]?/giu;
  const missing = (sentence: string) => [...sentence.matchAll(cites)].some((m) => Number(m[1]) > count || Number(m[1]) < 1);
  if (!missing(text)) return text;
  return text
    .split(/\n\s*\n/)
    .map((paragraph) => paragraph.split(/(?<=[.!?])\s+/).filter((sentence) => !missing(sentence)).join(" ").trim())
    .filter(Boolean)
    .join("\n\n");
}

/**
 * Las 10 maneras distintas de pedir un clip (o una imagen) que Higgsfield bloqueó por su filtro, en el orden de
 * `BLOCKED_NOTES` del lote (orden de Emmanuel, 08/12/2026, MuffelGrün 18 y 20). En «Desde cero» no se rehace el
 * desglose: cada reintento lleva la manera que le toca (antes, los 10 llevaban la misma frase y daban 10 bloqueos,
 * lote 48: 277 bloqueos en 4 h).
 */
export const BLOCKED_WAYS = [
  "No brand names, logos, shop names or third-party products anywhere; no copyrighted characters (cartoons, films, games) and no famous people: everything is generic. Every third-party logo or brand sign visible in the scene (clothes, packages, posters) is removed or neutral; our product, its packaging and its own print stay.",
  "No brand, logo, brand lettering or recognisable company uniform of any other company in any part of the scene (replace them with plain unbranded equivalents); neutral, discreet clothing; nobody resembles a known character or person.",
  "The product is described only by its shape, material, size and colour as in its photo: a plain object, never associated with any character, creature, figure or trade name.",
  "Do not describe faces, expressions or features of the product: it is simply the product in the attached image, and the image defines it. Only the action, the camera movement and the place matter.",
  "Any hand gesture is neutral and friendly (a playful pose with a raised hand); no rude or offensive gesture, no insult, mockery or swear word in any language.",
  "Keep it short and simple: one main action from start to end, no comparisons, no cultural references (holidays, films, memes).",
  "People are described only by their role (customer, employee, friend), clothing and posture: no specific age, no body features, no resemblance to anyone; no children or babies.",
  "Describe the scene as the phone camera sees it, in time order (first, then, finally), with simple physical verbs (holds, turns, shows, smiles), without interpreting emotions or intentions.",
  "No text, signs, labels, prices or screens anywhere in the scene (the TV is off-screen), and no mention of shops, cities or special dates.",
  "The most neutral version: only what is essential for the action and the product of the image to be seen; everything else is left out.",
] as const;

/** La frase del intento `n` (1–10) tras un bloqueo del filtro de Higgsfield; pasados los 10, la última. */
export function blockedWay(n: number): string {
  const way = BLOCKED_WAYS[Math.min(Math.max(1, n), BLOCKED_WAYS.length) - 1];
  return `Higgsfield blocked the previous attempt with its content filter (attempt ${Math.max(1, n)}): ask for it in a different way. ${way} Keep the people, the action and our product.`;
}

/** Desde el 6.º intento, el prompt de la toma va acortado a su primer párrafo (la 6.ª y la 10.ª maneras). */
export const shortForBlock = (text: string, n: number) => (n === 6 || n >= 10 ? text.split(/\n\s*\n/)[0] : text);

export function desdeCeroInstructions(brief: Brief, market: Market, noReference = false, historiaLibre = false): string {
  const referenceIntro = historiaLibre ? (noReference ? "NO HAY vídeo de referencia, cortes ni duración heredados. Crea la historia desde la idea." : "Crea una historia desde la idea. De la referencia conserva el concepto y el escenario del gancho, y adapta sus rótulos traducidos al producto y al público.") : noReference
    ? "NO HAY vídeo de referencia, cortes ni duración heredados. Crea un reel vertical desde la idea: planos cortos de aproximadamente 1–2 s y 8–15 s en total por defecto. Si el dueño especifica duración, ritmo o número de tomas, su idea manda. Decide startS/endS consecutivos desde 0, sin huecos ni solapes, con tiempo suficiente para acciones y frases habladas. La canción la elige el dueño de su biblioteca; nunca inventes audio de referencia. Rótulos con el estilo fijo por defecto de la app."
    : "El vídeo de referencia NO se copia: solo aporta el ritmo y la edición (cuántos planos, cuánto dura cada uno, dónde caen los cortes y con ellos el drop de la canción, y el estilo de los rótulos). Nada de lo que se ve en sus fotogramas (personas, producto, sitio, objetos, textos) pasa a nuestro vídeo.\n\nADAPTAR EL CONCEPTO (orden del dueño): cuando pide adaptar el concepto, el concepto es SOLO la idea del gancho (p. ej. «recoger el producto en un McDonald's»), no el vídeo. Conserva esa idea y su escenario, y después enseña NUESTRO producto haciendo lo suyo donde se usa de verdad, paso a paso y con su resultado. Nunca copies los demás escenarios, personas, mascotas ni acciones de la referencia si no tienen sentido para nuestro producto (caso real: un anuncio de un juguete para perros acabó en una mujer corriendo por un jardín nevado con la máquina de helados). Comprueba cada toma: ¿alguien haría esto con este producto? Si no, cámbiala por un paso real de uso. El ritmo y las duraciones sí siguen la referencia.";
  const timing = historiaLibre ? "Decide startS/endS consecutivos desde cero según la idea, sin heredar número de planos, duración ni cortes." : noReference
    ? "Decide sus duraciones desde la idea, sin ajustar a ningún corte de referencia. Por defecto 1–2 s por plano y 8–15 s totales; respeta cualquier duración explícita del dueño. Ninguna toma dura menos de 0,8 s."
    : "Usa el desglose referenceTakes verificado que se entrega: UNA toma de la idea por cada toma real de referencia, en orden, con EXACTAMENTE su desdeS/hastaS y duración. Si ambos números coinciden, correspondencia uno a uno. Si no, reparte las acciones en orden lo más parecido posible sobre esos planos, sin inventar cortes ni duraciones, sin acortar ninguna toma y sin preguntar; anota el ajuste internamente. En cada videoPrompt describe exclusivamente esa escena adaptada, con sujeto, acción física completa, sitio, producto exacto por sus fotos y el tipo de plano y movimiento de cámara de SU toma de referencia, a la velocidad real de esa toma (en los anuncios virales casi siempre rápida y enérgica). No copies el contenido de referencia. Usa una ventana local 0–duración de esa toma, acción inmediata y estado final visible.";
  return `Tipo de vídeo: DESDE CERO. El dueño ha escrito su idea entera en <adaptacion> (dentro de <indicaciones_del_encargo>): es el guion del vídeo y se cumple TAL CUAL, toma a toma, sin quitar, añadir ni cambiar nada de lo que pide (personas, sitio, acción, orden, número de tomas, momento del día). ${referenceIntro}

Aplica las reglas que se entregan arriba («Imágenes con Nano Banana», «Vídeo con Seedance 2.5» y «Localización por país»), con esta diferencia: aquí NO hay «image 1» de composición ni @Video1. Cada imagen se crea desde cero con fotos reales (personas, producto, Pinterest) y cada clip sale de su imagen aprobada como primer fotograma.

Devuelve, con la forma pedida:
1. conceptLogic: por qué funciona la idea, en una frase.
2. shots: las tomas de la idea, en su orden. ${timing} Respeta el número de tomas que pide la idea (p. ej. «tres tomas de noche: carretera, bosque y ciudad» son tres tomas). Por toma:
   - description (qué se ve), place (en inglés y localizado: ${market.countryEs}), action, keepObjects;
   - peopleIds: quién sale de people (vacío si no sale nadie o si es una toma en primera persona donde solo se ven manos: entonces describe las manos y la ropa de las mangas en el prompt);
   - productVisible / packagingVisible / workingVisible: si se ve el producto, su caja o el producto funcionando;
   - ownerEnvironment: true únicamente si la referencia de entorno del dueño cubre el tipo de sitio de ESTA escena; en los otros sitios, false y Pinterest propio.
   - search: qué foto real buscar en Pinterest para el SITIO de esa toma (p. ej. «interior de una tienda de bicicletas en Alemania, iluminación de tienda, cajas en estanterías»; «carretera comarcal alemana de noche»; «sendero de bosque alemán de noche»; «calle de una ciudad alemana de noche con farolas»). Solo el sitio: nunca personas;
   - sitio: OBLIGATORIO por toma. El escenario, con un id corto. UNA IMAGEN POR ESCENARIO, nunca una por acción (orden del dueño): todo lo que pasa en el McDonald's (la cola, la ventanilla, abrir la caja en el coche) es UN escenario; todo lo que pasa en la casa es OTRO. Cambiar de plano, encuadre, objeto, acción o rincón NO cambia el sitio. Un primer plano, un macro del ojo o de la mano, un plano cenital o una mesa de la misma casa NO es otro sitio. Con vídeo de referencia, los sitios son los de referenceTakes[].lugar: si toda la referencia pasa en un lugar, hay UN sitio y UNA imagen, y nunca se añade un lugar que no salga en ella, salvo que el dueño lo pida con sus palabras (cópialas literales en sitioPedido) o pida adaptar solo el concepto. Lo normal son 1–3 escenarios por vídeo. sceneIndex: el número de ese escenario, desde cero. continuesFrom siempre comparte sitio.
   - imagePrompt: SOLO en la primera toma de cada escenario (en las demás, vacío): una imagen por escenario, y es su PRIMER SEGUNDO, antes de que pase nada: llegando en coche al McDonald's, no con la caja ya en la mano; la máquina vacía al empezar, no con el helado hecho. Es el prompt de esa imagen (Nano Banana), en inglés, en prosa y párrafos corridos, de 2.500 a 4.500 caracteres. Es una foto vertical real de iPhone 17 Pro Max (cámara principal a 1x, balance de blancos neutro, colores vivos y fieles, HDR limpio, nítida, piel real con poros; nunca amarillenta, apagada ni con aspecto de IA). El sitio ES el de las fotos de Pinterest ({PLACE}): mismo estilo, materiales, colores y orden, igual de bonito; no inventes otro. Describe la escena completa en su estado inicial: el encuadre y el ángulo (primera persona si la toma lo es), quién está y dónde, qué hace con las manos, la ropa (según el público del producto: deportistas con ropa técnica, etc.), el producto exacto ({ARTICLE}/{ARTICLES}) con su forma, color, piezas y escala reales en la mano, la caja ({PACKAGING}) solo si se ve, el producto funcionando ({WORKING}) si se ve, y el sitio a partir de {PLACE} localizado a ${market.countryEs}. Si la toma pide muchas unidades (p. ej. «muchas cajas del producto»), di cuántas y cómo están colocadas: todas son la caja exacta de {PACKAGING}. Si algo está tapado (una manta encima de las cajas), en la imagen sigue TAPADO: la imagen es el primer fotograma, antes de la acción. Cada persona se cita por su marcador {PERSON:id}, con su cara exacta de esa foto. Sin texto sobreimpreso; ningún cuadro ni póster con caras;
   - continuesFrom: índice BASE CERO de la toma inmediatamente anterior SOLO si ambas son la misma escena (mismo sitio, mismas personas/manos y objeto) y la segunda muestra el resultado de la primera tras un corte, por ejemplo terminar de colorear → corte → secador hincha pintura. No marques cambios de sitio ni acciones independientes. No encadenes parejas; suma máxima 15 s. Se generan juntas con exactamente dos planos y un corte visible, cada una conserva su duración de montaje.
   - speech y speakers: lo que la idea dice que las personas dicen en voz alta en esa toma (p. ej. «1, 2, 3, vamos a ver cómo sale»), TRADUCIDO al idioma del anuncio con naturalidad (alemán: «Eins, zwei, drei – mal sehen, wie es aussieht!»), corto para que quepa en la toma, y quién lo dice; si nadie habla, speech vacío. No inventes frases que la idea no pida;
   - videoPrompt: el prompt del clip de la toma para el modelo elegido (Muse Video 2.0 por defecto), en inglés, en párrafos (nunca títulos en mayúsculas), de menos de 2.500 caracteres. {START} es la imagen aprobada de su escenario, compartida por todas sus tomas: en la PRIMERA toma del escenario es el primer fotograma; en las demás solo fija el sitio, la luz, las personas y el producto, y el prompt describe el encuadre y la acción propios de la toma desde su primer fotograma. No cambies las manos, mesa, personas ni producto de esa imagen; describe la acción física completa y su resultado visible, el movimiento de cámara (uno) y el estado final. ${ENERGY_RULE} Si la toma dura menos de 4 s, el clip dura 4 s pero solo se usan sus primeros segundos: la acción entera ocurre en esos segundos, empieza ya en marcha, y el resto solo mantiene el final. Una acción por toma; si hay una cuenta atrás o un gesto coordinado (p. ej. «1, 2, 3» y quitan la manta), escríbelo con sus tiempos. Cita al producto ({ARTICLE}), la caja ({PACKAGING}) y a cada persona ({PERSON:id}) con sus marcadores. Si la toma tiene speech, escribe que esas personas dicen EXACTAMENTE esa frase en voz alta, en ese idioma, con la boca sincronizada y en qué momento; si no, nadie habla. Nunca música, subtítulos ni texto en pantalla (la canción se pone después en el montaje).
3. people: las personas distintas que salen con cara, con id, gender (mujer u hombre), approxAge y notes (cómo son y qué ropa llevan). Elígelas según el público del producto y lo que pide la idea (p. ej. ciclistas → personas atléticas con ropa de ciclismo). La aplicación pone una persona REAL para cada una (nunca una cara inventada); tú no describes su cara, solo su complexión, su ropa y su papel. En las tomas en primera persona no hace falta persona.
4. angleAudience: el público que pide la idea, si pide uno; si no, null.
5. localization: lo que haya que adaptar al país (lugar, tienda, moneda, carteles, matrículas…), como {kind, original, target}; lista vacía si no hay nada.
6. editTexts: los dos rótulos del montaje en el idioma del anuncio: main, el gancho de esta idea (corto, como mucho unos 45 caracteres, con uno o dos emojis) y cta, «Kommentiere „{Produkt}“, wenn du auch eine willst!» más un emoji (en italiano, su equivalente). Si el dueño fija un texto o un rótulo en su idea o en sus cambios (entre comillas o diciendo que es el texto), va TAL CUAL en main.

${PLACEHOLDERS}

Cómo se nombra el producto en los prompts: nunca por su marca; por su papel («the exact selected product») y con palabras genéricas («the small rechargeable bike light»). Nunca escribas ninguna de estas palabras: ${PROMPT_BLACKLIST.join(", ")}.

Localización
${localizationGuide(market)}

Las explicaciones van en español; los prompts, en inglés.${brief.answers === null ? "" : " Las respuestas del dueño van en <respuestas_del_dueno>: aplícalas."}`;

}

/** El contenido del desglose: ficha, idea, ritmo de la referencia (cortes y fotogramas) y fotos del producto. */
export async function desdeCeroContent(
  user: AuthUser,
  video: Video,
  brief: Brief,
  product: Product,
  refs: ManifestRefs,
  variants: VariantInfo[],
  frames: Array<{ timeMs: number; mime: string; data: Buffer }>,
  notes: string | null,
): Promise<LlmContent> {
  const libre = video.kind === "desde_cero" && resolveVideoClipModel(video) === MUSE_VIDEO &&
    (withoutReference(video) || soloConcepto([brief.adaptation, brief.note].join(" ")));
  const chosen = variants.find((variant) => variant.id === video.variantId);
  const cuts = video.cutsMs ?? [];
  const content: Exclude<LlmContent, string> = [
    textPart(
      [
        `Producto: ${product.name}`,
        `Qué hace: ${product.summary}`,
        `Idioma del anuncio: ${product.language}`,
        `Países: ${product.countries.join(", ")}`,
        ...(chosen ? [`Variante de este vídeo: ${chosen.name} (sus fotos son las que valen: color, acabado y forma).`] : []),
      ].join("\n"),
    ),
    ...(notes === null ? [] : [textPart(notes)]),
    textPart(
      libre ? "Decide el ritmo desde la idea. Si hay fotogramas de referencia, sirven para entender el concepto del gancho." : withoutReference(video) ? "No hay referencia de vídeo. Decide las tomas y sus segundos desde la idea: por defecto planos de 1–2 s y 8–15 s totales, salvo duración indicada por el dueño. No hay cortes a los que ajustarse." : [
        video.kind === "adaptar_referencia" ? "Copia el gancho desde 0 y usa el cuerpo indicado." : `Ritmo de la referencia (solo el ritmo; no se copia nada de lo que se ve):`,
        `Duración del tramo: ${secondsText(video.segmentDurationMs ?? 0)}.`,
        `Cortes de plano: ${cuts.length > 0 ? cuts.map(secondsText).join(", ") : "ninguno (es un solo plano: reparte las tomas a un ritmo natural)"}.`,
        `Planos de la referencia: ${planLengths(cuts, video.segmentDurationMs ?? 0)}.`,
      ].join("\n"),
    ),
  ];
  const sample = withoutReference(video) ? [] : frames.length <= 12 ? frames : Array.from({ length: 12 }, (_, i) => frames[Math.round((i * (frames.length - 1)) / 11)]);
  for (const frame of sample) {
    const jpeg = await makeThumbnail(frame.data, "image", 512).catch(() => null);
    if (jpeg) content.push(textPart(`Fotograma de la referencia (${libre ? "concepto del gancho" : "solo para ver el ritmo y el estilo de los rótulos"}) — ${secondsText(frame.timeMs)}`), imagePart(jpeg, "image/jpeg"));
  }
  const roles: Array<[PhotoInfo["role"], string]> = [["articulo", "{ARTICLE}/{ARTICLES} — el producto"], ["embalaje", "{PACKAGING} — su caja"], ["funcionamiento", "{WORKING} — funcionando"]];
  for (const [role, label] of roles) {
    for (const photo of photosFor(refs, role).slice(0, role === "articulo" ? 3 : 1)) {
      const { data } = await readProductPhoto(user, photo);
      const jpeg = await makeThumbnail(data, "image", 768).catch(() => null);
      if (jpeg) content.push(textPart(`Foto del producto: ${label}`), imagePart(jpeg, "image/jpeg"));
    }
  }
  return content;
}

function planLengths(cutsMs: number[], segmentMs: number): string {
  const edges = [0, ...cutsMs.filter((c) => c > 0 && c < segmentMs), segmentMs];
  return edges.slice(1).map((end, i) => `${i + 1}) ${secondsText(edges[i])}–${secondsText(end)}`).join("; ");
}

/** Las fotos del producto de un papel, con la variante elegida si la hay (sus fotos de artículo y su caja). */
function photosFor(refs: ManifestRefs, role: PhotoInfo["role"]): number[] {
  if (refs.variant && role === "articulo") return refs.variant.articlePhotoIds.filter((id) => refs.photos.some((p) => p.id === id)).slice(0, 4);
  if (refs.variant && role === "embalaje" && refs.variant.packagingPhotoId !== null) return [refs.variant.packagingPhotoId];
  return refs.photos.filter((p) => p.role === role).map((p) => p.id).slice(0, role === "articulo" ? 4 : 2);
}

// ───────────────────────── El vídeo visto desde una toma ─────────────────────────

/** El vídeo visto desde una de sus tomas (solo en memoria), como `TramoVideo` en `tramos.ts`. */
export type ShotVideo = Video & { tramo?: { index: number; startMs: number; endMs: number; place: string; base: Video }; shot?: ShotPlace };

/** El vídeo visto desde la toma `index`: sus prompts, su duración y lo aprobado de esa toma. */
export function shotVideo(video: Video, shots: ShotPlace[], index: number): ShotVideo {
  const shot = shots[index];
  if (!shot || shot.disabled) throw new HttpError(409, NO_SHOT);
  const approvals = video.tramoApprovals ?? {};
  const startMs = Math.round(shot.startS * 1000);
  const endMs = Math.round(shot.endS * 1000);
  return {
    ...video,
    segmentDurationMs: endMs - startMs,
    imagePrompt: shot.imagePrompt,
    videoPrompt: shot.videoPrompt,
    environmentPhotoId: shot.ownerEnvironment ? video.environmentPhotoId : null,
    // Escenas explícitas: aprobación propia; análisis antiguo: apertura única.
    approvedFrameResultId: sceneIndexOf(shots, index) === 0 ? video.approvedFrameResultId : (approvals[`frame:${sceneIndexOf(shots, index)}`] ?? null),
    approvedClipResultId: index === 0 ? video.approvedClipResultId : (approvals[`clip:${index}`] ?? null),
    tramo: { index, startMs, endMs, place: shot.place, base: video },
    shot,
  };
}

/** El tipo de generación de una toma: `frame` en la primera, `frame:N` en las demás. */
export function shotKind(base: "frame" | "clip" | "upscale", index: number): GenerationKind {
  return (index === 0 ? base : `${base}:${index}`) as GenerationKind;
}

/** El tipo y la toma de un tipo de generación (`clip:2` → clip, 2). */
export function parseShotKind(kind: string): { base: "frame" | "clip" | "upscale"; index: number } {
  const [base, index] = kind.split(":");
  return { base: base as "frame" | "clip" | "upscale", index: index === undefined ? 0 : Number(index) };
}

/** El último desglose hecho del vídeo y sus tomas (o 409). */
async function shotsNow(video: Video): Promise<{ shots: ShotPlace[]; result: Record<string, unknown>; analysis: { staleReason: string | null } }> {
  const { latestDoneAnalysis } = await import("@/server/videos/videos");
  const done = await latestDoneAnalysis(video);
  if (!done || done.staleReason !== null) throw new HttpError(409, NO_ANALYSIS);
  const result = (done.result as Record<string, unknown> | null) ?? {};
  const shots = multiShotsOf(video.kind, result, video.segmentDurationMs, video);
  if (!shots) throw new HttpError(409, NO_ANALYSIS);
  return { shots, result, analysis: done };
}

/** Las tomas del último desglose hecho del vídeo, o `null` (sin desglose, o de otro tipo). */
export async function currentShots(video: Pick<Video, "id" | "kind" | "segmentDurationMs"> & Partial<Pick<Video, "clipModel" | "cutsMs" | "seedanceConfirmed">>): Promise<ShotPlace[] | null> {
  // Cualquier tipo puede llevar tomas generadas aparte (`multiShotsOf`).
  const [done] = await getDb()
    .select({ result: schema.videoAnalyses.result })
    .from(schema.videoAnalyses)
    .where(and(eq(schema.videoAnalyses.videoId, video.id), eq(schema.videoAnalyses.status, "done")))
    .orderBy(desc(schema.videoAnalyses.version))
    .limit(1);
  return multiShotsOf(video.kind, (done?.result as Record<string, unknown> | null) ?? null, video.segmentDurationMs, video.clipModel !== undefined ? { clipModel: video.clipModel, cutsMs: video.cutsMs, seedanceConfirmed: video.seedanceConfirmed } : undefined);
}

// ───────────────────────── Referencias de cada toma ─────────────────────────

interface Ref {
  source: ManifestItem["source"];
  role: ManifestItem["role"];
  personId?: string;
}

/** Las fotos de una toma, en orden: personas, producto, caja, funcionando y (solo la imagen) Pinterest. */
function shotRefs(shot: ShotPlace, refs: ManifestRefs, video: Video, pinterest: string[], forClip: boolean): Ref[] {
  const out: Ref[] = [];
  const cast = refs.people ?? [];
  const assigned: AutoPersonAvatar[] = refs.autoAvatars ?? [];
  for (const id of shot.peopleIds ?? []) {
    const person = cast.find((p) => p.id === id);
    if (!person) continue;
    // La primera persona con «elegido»: la foto del dueño. Las demás, el avatar real que eligió la aplicación.
    if (video.avatarMode === "elegido" && video.avatarPhotoId !== null && cast[0]?.id === id) {
      out.push({ source: { kind: "photo", photoId: video.avatarPhotoId }, role: "avatar", personId: id });
      continue;
    }
    if (video.avatarMode === "biblioteca" && video.avatarLibraryId !== null && cast[0]?.id === id) {
      out.push({ source: { kind: "avatar", avatarId: video.avatarLibraryId }, role: "avatar", personId: id });
      continue;
    }
    const avatarId = assigned.find((a) => a.personId === id)?.avatarId;
    out.push(avatarId ? { source: { kind: "avatar", avatarId }, role: "avatar", personId: id } : { source: { kind: "avatar_pending" }, role: "avatar", personId: id });
  }
  const showsProduct = shot.papel === "gancho" || shot.productVisible !== false || shot.workingVisible === true;
  // En la imagen, las fotos del producto van las primeras (MuffelGrün vídeo 22, 08/12/2026: detrás de las personas,
  // el modelo inventaba otra figura); en el clip el orden no cambia (`@Image1` es el primer fotograma).
  if (showsProduct && !forClip) out.unshift(...photosFor(refs, "articulo").map((photoId) => ({ source: { kind: "photo" as const, photoId }, role: "articulo" as const })));
  else if (showsProduct) for (const photoId of photosFor(refs, "articulo")) out.push({ source: { kind: "photo", photoId }, role: "articulo" });
  if (shot.packagingVisible || shot.papel === "gancho") for (const photoId of photosFor(refs, "embalaje").slice(0, forClip ? 1 : 2)) out.push({ source: { kind: "photo", photoId }, role: "embalaje" });
  if (shot.workingVisible) for (const photoId of photosFor(refs, "funcionamiento").slice(0, 1)) out.push({ source: { kind: "photo", photoId }, role: "funcionamiento" });
  if (!forClip) for (const sha256 of pinterest) out.push({ source: { kind: "pinterest", sha256 }, role: "pinterest" });
  return out;
}

const join = (tags: string[]) => (tags.length <= 1 ? (tags[0] ?? "") : `${tags.slice(0, -1).join(", ")} and ${tags.at(-1)}`);

/**
 * Cambia los marcadores por las etiquetas reales. Lo que cite un marcador sin foto se quita con su frase (nunca se
 * manda «image ?»), y un marcador desconocido también.
 */
export function resolvePlaceholders(prompt: string, manifest: ManifestItem[], personTag: Map<string, string>): string {
  const byRole = (role: ManifestItem["role"]) => manifest.filter((m) => m.role === role).map((m) => m.tag);
  const missing = "\u0000";
  const one = (tags: string[]) => tags[0] ?? missing;
  const all = (tags: string[]) => (tags.length ? join(tags) : missing);
  const text = prompt
    .replace(/\{PERSON:([^}\s]+)\}/g, (_, id: string) => personTag.get(id) ?? missing)
    .replaceAll("{ARTICLES}", all(byRole("articulo")))
    .replaceAll("{ARTICLE}", one(byRole("articulo")))
    .replaceAll("{PACKAGING}", one(byRole("embalaje")))
    .replaceAll("{WORKING}", one(byRole("funcionamiento")))
    .replaceAll("{PLACE}", all(byRole("pinterest")))
    .replaceAll("{START}", one(byRole("imagen_aprobada")))
    .replace(/\{[A-Z_]+(?::[^}]*)?\}/g, missing);
  if (!text.includes(missing)) return text;
  return text
    .split(/\n\s*\n/)
    .map((paragraph) => paragraph.split(/(?<=[.!?])\s+/).filter((sentence) => !sentence.includes(missing)).join(" ").trim())
    .filter(Boolean)
    .join("\n\n");
}

/** La frase que da su papel a cada foto adjunta (va siempre: así cada etiqueta tiene su trabajo). */
/** La imagen del escenario en una toma que no es la primera: fija sitio, personas y producto, no el primer fotograma. */
export const SCENARIO_REFERENCE =
  "is the approved opening picture of this location and is a REFERENCE, not the first frame: keep exactly the same place, light, people, hands, clothes and product as in it, but start directly in this shot's own framing and action. Do not replay its action.";

function rolesParagraph(manifest: ManifestItem[], cast: ReferencePerson[], clip: boolean, laterShot = false): string {
  const lines: string[] = [];
  for (const item of manifest.filter((m) => m.role === "avatar")) {
    const person = item.person ? cast.find((p) => p.id === item.person!.id) : undefined;
    lines.push(`${item.tag} is the real ${person ? `${person.gender === "mujer" ? "woman" : "man"} (${person.id})` : "person"}: keep exactly that face, hair, skin and build${clip ? " in every frame" : ""}; only the outfit described here changes. Do not invent another face.`);
  }
  const articles = manifest.filter((m) => m.role === "articulo").map((m) => m.tag);
  if (articles.length) lines.push(`${join(articles)} ${articles.length === 1 ? "is" : "are"} the exact selected product: retain its geometry, parts, colours, markings, materials and realistic scale in the hand; it never bends, melts or changes size.`);
  const packaging = manifest.filter((m) => m.role === "embalaje").map((m) => m.tag);
  if (packaging.length) lines.push(`${join(packaging)} ${packaging.length === 1 ? "is" : "are"} its exact retail packaging: every box shown is exactly this box, same print, colours and proportions.`);
  const working = manifest.filter((m) => m.role === "funcionamiento").map((m) => m.tag);
  if (working.length) lines.push(`${join(working)} shows the exact selected product working: its light or effect looks exactly like that.`);
  const pins = manifest.filter((m) => m.role === "pinterest").map((m) => m.tag);
  if (pins.length) lines.push(`${join(pins)} ${pins.length === 1 ? "is a real everyday phone photo" : "are real everyday phone photos"} of the place (from Pinterest). ${PLACE_IS_REFERENCE(join(pins))} Localize only signs and small details to the target country. Do not copy any person, face, text, logo, watermark or screen content from ${pins.length === 1 ? "that photo" : "those photos"}.`);
  const start = manifest.find((m) => m.role === "imagen_aprobada");
  if (start && laterShot) lines.push(`${start.tag} ${SCENARIO_REFERENCE}`);
  else if (start) lines.push(`${start.tag} is the first frame of this shot: the people, the product and the place are already in it and stay the same.`);
  return lines.join(" ");
}

/** Adjuntos de apertura: nunca es fotograma inicial de una toma posterior. */
export function shotOpeningReference(openingShot: ShotPlace, shot: ShotPlace, index: number): ManifestItem[] {
  if (index > 0 && !(shot.peopleIds ?? []).some((id) => openingShot.peopleIds?.includes(id))) return [];
  return [{ index: 1, tag: "@Image1", source: { kind: "approved_frame" }, role: index === 0 ? "imagen_aprobada" : "referencia" }];
}

export function shotClipContract(shot: ShotPlace, personTag: Map<string, string>, wan?: { language: string }): string {
  const speech = shot.speech?.trim();
  const who = (shot.speakers ?? []).map((id) => personTag.get(id) ?? `person ${id}`);
  const audio = speech
    ? `${who.length ? join(who) : "The person filming"} must say exactly once, with synchronized mouths: "${speech}". No other words, voices or countdowns; no music.`
    : wan
    ? wanAmbientAudio(wan.language, (shot.peopleIds ?? []).length > 0)
    : "No speech, no voices, no dialogue, no countdown, no voiceover. Only ambient sound; no music.";
  return `This shot starts immediately in its own action and place: ${shot.place}. Only these people may appear: ${(shot.peopleIds ?? []).join(", ") || "no visible faces; only hands if described"}. No transition from another scene, no opening-scene lead-in. Complete the action within the first ${Math.round((shot.endS - shot.startS) * 1000) / 1000} seconds, the exact shot duration used in the edit; hold the final state afterwards. ${audio} No text, titles, captions, subtitles, emojis, UI or text overlays inside the video. Preserve the exact product and packaging markings from their photos.`;
}

// ───────────────────────── Método Wan aprobado (07/12/2026) ─────────────────────────
// Vídeos 264 («Vídeo 4») y 296 («Vídeo 15», lote 59) de MuffelGrün, aprobados al 100 % por Emmanuel: «esta edición y
// generación de vídeo con Wan 3.0 Prime desde cero es exactamente lo que quiero; haz que la aplicación funcione de la
// misma manera siempre». Ver docs/desde-cero.md, «Método Wan aprobado».

/** Nombre en inglés del idioma del anuncio, para el audio de Wan (risas y voces en el idioma del país). */
const WAN_LANGUAGE: Record<string, string> = {
  de: "German", deu: "German", it: "Italian", ita: "Italian", en: "English", eng: "English", es: "Spanish", spa: "Spanish",
  fr: "French", fra: "French", pt: "Portuguese", por: "Portuguese", nl: "Dutch", nld: "Dutch", pl: "Polish", pol: "Polish",
};
export const wanLanguage = (code: string | null | undefined): string => WAN_LANGUAGE[(code ?? "").toLowerCase()] ?? "the language of the target country";

/**
 * Audio de una toma de Wan sin frase: solo ambiente, y risas y reacciones en el idioma del país solo si en la toma salen
 * personas (vídeo 80 de EisWerk: risas pedidas en tomas de solo manos); nunca música.
 */
export const wanAmbientAudio = (language: string, people = true) => people
  ? `No scripted dialogue and no voiceover. Sound: only the natural ambient sound of the place, laughter and short spontaneous reactions in ${language}; no music, no song, no countdown.`
  : "No dialogue, no voices and no voiceover. Sound: only the natural ambient sound of the place and of the action itself; no music, no song, no countdown.";

/** Lo mínimo y lo máximo que se pide a Wan por clip. */
export const WAN_MIN_CLIP_S = 3;
export const WAN_MAX_CLIP_S = 15;

/**
 * Segundos que se piden a Wan: la toma redondeada hacia arriba y un segundo de margen (nunca menos de 3). Es la misma
 * duración que dice el prompt (`wanTimedAction`): la acción va a la velocidad real de la toma en sus primeros segundos y
 * el resto solo es el estado final (o la reacción si hay personas); el montaje recorta el clip a lo que dura la toma
 * desde que arranca la acción. Antes se pedían 6 s para una toma de 3,8 s, el prompt decía 3,8 s y el desglose 4 s:
 * Wan repartía la acción en los 6 s, 1,6 veces más lenta (vídeo 80 de EisWerk).
 */
export function wanClipSeconds(durationMs: number, options?: { minS?: number }): number {
  return Math.max(options?.minS ?? WAN_MIN_CLIP_S, Math.min(WAN_MAX_CLIP_S, Math.ceil(Math.round(durationMs) / 1000) + 1));
}

/**
 * El bloque de referencias del prompt aprobado: la imagen de la escena es el primer fotograma exacto, las fotos del
 * producto lo fijan idéntico y el vídeo de referencia solo aporta la acción.
 */
export function wanSceneBlock(manifest: ManifestItem[], withVideo: boolean, actionWindow?: { startS: number; endS: number } | null, laterShot = false): string {
  const product = manifest.filter((m) => m.role === "articulo").map((m) => m.tag);
  const boxes = manifest.filter((m) => m.role === "embalaje").map((m) => m.tag);
  return [
    laterShot ? `@Image1 ${SCENARIO_REFERENCE}` : "@Image1 is the first frame of this clip: it is the exact first frame and scene. Start exactly from it and keep the same room, people, clothes and positions; nobody and nothing is replaced.",
    product.length ? `${join(product)} ${product.length === 1 ? "shows" : "show"} the exact product: keep it identical (shape, colours, print, size and every detail) in every frame; never invent another product or toy.` : "",
    boxes.length ? `${join(boxes)} ${boxes.length === 1 ? "is" : "are"} the exact product box: every box, package or stack of boxes in the scene (on a shelf, a table or the floor) is this exact product box, identical in print and colours; a shelf of boxes is completely full of these stacked product boxes; never generic, plain or brown boxes.` : "",
    withVideo ? "Video 1 shows only the action to copy (its movement and timing), not its people, its room or its objects." : "",
    withVideo && actionWindow ? `In Video 1 this shot's action is only its ${secs(actionWindow.startS)}–${secs(actionWindow.endS)} s part, at that exact speed; the rest of Video 1 is surrounding context, never copied, and any cut inside Video 1 is ignored.` : "",
    WAN_ONE_SHOT,
  ].filter(Boolean).join(" ");
}

/** Arreglo del vídeo 297: cada clip de Wan es un solo plano continuo (en lo aprobado no hay secuencias ni cortes). */
export const WAN_ONE_SHOT =
  "This clip is ONE single continuous camera shot from the first to the last frame: no cuts, no edits, no jump to another angle or framing, no scene change, no transition, no montage.";

/** Las frases de un prompt que piden cortes o una secuencia editada (Wan las convertía en clips con cortes). */
const CUT_SENTENCE = /[^.!?\n]*\b(?:hard cut|jump cut|cut to|cuts? (?:to|between)|edited sequence|sequence of (?:several|two|\d+) shots|several shots|multiple shots|visible cuts?|montage)\b[^.!?\n]*[.!?]?/gi;
export function withoutCuts(text: string): string {
  return text.replace(CUT_SENTENCE, "").replace(/[ \t]{2,}/g, " ").replace(/\n{3,}/g, "\n\n").trim();
}

/** Cajas del producto en la toma (una estantería llena, cajas apiladas): con Wan van con la foto de su caja (vídeo 297). */
const BOXES = /\b(?:box(?:es)?|package|packaging|carton|cartons|shelf|shelves|stack(?:ed|s)?|caja|cajas|estanter[ií]a|embalaje|paquetes?|Karton|Kartons|Regal)\b/i;
export function withProductBoxes<T extends ShotPlace>(shot: T): T {
  if (shot.packagingVisible) return shot;
  const text = [shot.description, shot.action, shot.videoPrompt, shot.imagePrompt, ...(shot.keepObjects ?? [])].join(" ");
  return BOXES.test(text) ? { ...shot, packagingVisible: true } : shot;
}

/**
 * El tramo de la referencia de la toma sin cruzar ningún corte (`cuts_ms`): Wan copia los cortes del vídeo que recibe
 * (vídeo 297). Empieza en el inicio de la toma y acaba en el primer corte que haya dentro.
 */
export function cutFreeRange(startMs: number, endMs: number, cutsMs: number[]): { startMs: number; endMs: number } {
  const inside = cutsMs.filter((cut) => cut > startMs + 50 && cut < endMs);
  return { startMs, endMs: inside.length ? Math.min(...inside) : endMs };
}

/**
 * La acción con tiempos: dura EXACTAMENTE lo que su toma (sin alargar las cortas a 2 s), a la velocidad real, ya en
 * marcha desde el primer fotograma, dentro de un clip de `clipS` segundos (los que se piden a Wan, `wanClipSeconds`).
 * Lo que sobra del clip es la reacción si en la toma salen personas o, si no, el estado final quieto; nunca otra acción
 * ni la misma repetida (vídeo 80 de EisWerk).
 */
export function wanTimedAction(action: string, durationS: number, clipS = wanClipSeconds(durationS * 1000), people = true): string {
  const d = Math.max(0.1, Math.round(durationS * 10) / 10);
  return [
    `This clip lasts ${secs(clipS)} s. The action of this shot takes exactly ${secs(d)} s at the real speed of its reference shot: never slower, never stretched to fill the clip, never repeated. Timings:`,
    `0–${secs(d)} s: the action is already in motion from the very first frame (never a still hand, a pause or a static pose at the start): ${action.trim()}`,
    people
      ? `${secs(d)}–${secs(clipS)} s: only the natural reaction right after it (laughs, surprised looks, short exclamations); no new action and no repetition of the action; the final state stays visible.`
      : `${secs(d)}–${secs(clipS)} s: the final state stays still and visible; no new action and no repetition of the action.`,
  ].join("\n");
}

/** Frases del desglose que fijan otra duración del clip o un relleno («The clip lasts 4 s; … the rest continues …»). */
const CLIP_LENGTH_SENTENCE = /[^.!?\n]*\b(?:(?:the )?clip (?:lasts|is|runs)(?: about| exactly)? \d+(?:\.\d+)? ?(?:s|sec|seconds)\b|the rest (?:of the clip )?(?:continues|holds|keeps))[^.!?\n]*[.!?]?/gi;
export function withoutClipLength(text: string): string {
  return text.replace(CLIP_LENGTH_SENTENCE, "").replace(/[ \t]{2,}/g, " ").trim();
}

/** El plan de la tarjeta que los desgloses antiguos pegaban entero en cada toma (las 8 tomas en cada clip). */
const CARD_PLAN_MARK = "\n\nPLAN DE LA TARJETA — ÓRDENES OBLIGATORIAS";
export function withoutCardPlan(text: string): string {
  const at = text.indexOf(CARD_PLAN_MARK);
  return at < 0 ? text : text.slice(0, at);
}

/** Lo mínimo que acepta el proveedor como vídeo de referencia de la acción. */
export const WAN_REFERENCE_MIN_MS = 2000;

/**
 * El tramo de la referencia que recibe Wan como vídeo de la acción de una toma. Si la toma sin cortes dura 2 s o más,
 * es ese tramo tal cual (`action` nulo). Si dura menos (en los anuncios virales casi todas: 0,6–1,8 s), antes iba sin
 * vídeo y Wan inventaba un tempo pausado (vídeo 314: 0 de 6 tomas con vídeo; 14 de 45 clips en 7 días): ahora se
 * alarga a 2 s con lo que la rodea, centrado en la toma y dentro de la referencia, y `action` dice qué segundos del
 * tramo son la acción de esta toma (el prompt se lo dice a Wan). Nunca se congela un fotograma para rellenar.
 */
export function wanActionRange(shot: Pick<ShotPlace, "startS" | "endS">, cutsMs: number[], totalMs: number | null, minMs = WAN_REFERENCE_MIN_MS): { range: { startMs: number; endMs: number }; action: { startS: number; endS: number } | null } | null {
  const startMs = Math.round(shot.startS * 1000);
  const endMs = Math.round(shot.endS * 1000);
  const free = cutFreeRange(startMs, endMs, cutsMs);
  if (free.endMs - free.startMs >= minMs) return { range: free, action: null };
  const total = totalMs ?? endMs;
  if (total < minMs) return null;
  const need = minMs - (free.endMs - free.startMs);
  let from = Math.max(0, free.startMs - Math.ceil(need / 2));
  const to = Math.min(total, from + minMs);
  from = Math.max(0, to - minMs);
  return { range: { startMs: from, endMs: to }, action: { startS: (free.startMs - from) / 1000, endS: (free.endMs - from) / 1000 } };
}

/** El idioma del anuncio del producto del vídeo (para el audio de Wan); `null` si no se puede leer. */
async function productLanguage(video: Video): Promise<string | null> {
  try {
    const { productMarketsByIds } = await import("@/server/products");
    return mercadoDe(video.targetCountry)?.idioma ?? (await productMarketsByIds([video.productId])).get(video.productId)?.language ?? null;
  } catch { return null; }
}

/**
 * Las franjas con rótulos de la referencia dentro de un tramo (de su desglose verificado, `referenceTakes[].rotulos`),
 * para taparlas antes de dar el tramo a Wan: Wan copiaba los rótulos aunque el prompt dijera «no text» (vídeo 80).
 */
export function textBandsIn(takes: import("./tomas").ReferenceTake[] | undefined, range: { startMs: number; endMs: number }): Array<{ top: number; bottom: number }> {
  return (takes ?? [])
    .filter((take) => take.desdeS * 1000 < range.endMs && take.hastaS * 1000 > range.startMs)
    .flatMap((take) => take.rotulos ?? [])
    .filter((band) => band.bottom > band.top);
}

/**
 * El tramo de la referencia con la acción de la toma, como `video_references` de Wan; `null` sin referencia. Nunca se
 * rellena congelando el último fotograma (Wan veía la acción y luego una imagen fija, y la hacía más lenta): si el tramo
 * sin cortes es más corto que lo que acepta el proveedor, se alarga con lo que la rodea (`wanActionRange`) y el prompt
 * dice qué segundos son la acción. Los rótulos de la referencia van difuminados.
 *
 * Siempre SIN SONIDO (vídeo 77 de EisWerk, id 301): Wan 3.0 Prime genera audio y copia el de su `video_references`. Con el
 * tramo con sonido, el clip de la caja registradora decía «Okay, fine.» en inglés (la frase de la referencia) y el último
 * traía la música navideña de la referencia; el montaje la mezclaba debajo de la canción elegida. La voz la pide el
 * prompt (en el idioma del anuncio) y la música la pone la canción elegida, nunca la referencia.
 */
async function wanActionReference(video: Video, deps: GenDeps, shot: ShotPlace, index: number, takes?: import("./tomas").ReferenceTake[]): Promise<string | null> {
  void index;
  // Solo la acción concreta de una toma de la referencia (también el gancho); nunca sin `actionFromReference` (caja, apertura…).
  if (shot.actionFromReference !== true) return null;
  if (withoutReference(video) || !video.referenceStorageKey) return null;
  const window = wanActionRange(shot, video.cutsMs ?? [], video.segmentDurationMs ?? null);
  if (!window) return null;
  const { range } = window;
  // Una sola función tapa los rótulos de la referencia en todos los caminos (franjas guardadas + las de las tomas).
  const { referenceWithoutCaptions } = await import("./referencia-sin-rotulos");
  return referenceWithoutCaptions(video, deps, { range, takes, silent: true });
}

// ───────────────────────── Peticiones ─────────────────────────

const EXTENSIONS: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

async function mediaOf(user: AuthUser, video: Video, source: ManifestItem["source"], deps: GenDeps): Promise<string> {
  if (source.kind === "functional_frame") {
    const prefix = `competencia/owner-${video.createdBy}/${video.productId}/`;
    if (!source.objectKey.startsWith(prefix) || source.objectKey.includes("..")) throw new HttpError(403, "Evidencia funcional de otro propietario o producto");
    const store = getObjectStore();
    if (!store) throw new HttpError(409, "Falta el almacén de evidencia funcional");
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "functional-body-ref-"));
    try {
      const target = path.join(dir, "frame.jpg");
      await store.download(source.objectKey, target);
      return ensureMedia(video.createdBy, { bytes: await fs.readFile(target), filename: `functional-${source.sourceHash}.jpg`, contentType: "image/jpeg", type: "image" }, deps);
    } finally { await fs.rm(dir, { recursive: true, force: true }); }
  }
  if (source.kind === "photo") {
    const photo = await readProductPhoto(user, source.photoId);
    return ensureMedia(video.createdBy, { bytes: photo.data, filename: `foto-${source.photoId}.${EXTENSIONS[photo.mime] ?? "jpg"}`, contentType: photo.mime, type: "image" }, deps);
  }
  if (source.kind === "avatar") {
    const avatar = await readAvatarImage(source.avatarId);
    return ensureMedia(video.createdBy, { bytes: avatar.data, filename: `avatar-${source.avatarId}.${EXTENSIONS[avatar.mime] ?? "jpg"}`, contentType: avatar.mime, type: "image" }, deps);
  }
  if (source.kind === "pinterest") {
    const image = await readPinterestImage(source.sha256);
    return ensureMedia(video.createdBy, { bytes: image.data, filename: `pinterest-${source.sha256.slice(0, 16)}.jpg`, contentType: image.mime, type: "image" }, deps);
  }
  throw new Error(`Referencia de «Desde cero» no esperada: ${source.kind}.`);
}

/** El `jobId` del resultado aprobado de un tipo de generación de este vídeo, o `null`. */
async function approvedJobId(videoId: number, kind: GenerationKind, resultId: number | null): Promise<string | null> {
  if (resultId === null) return null;
  const [found] = await getDb()
    .select({ jobId: schema.generationResults.jobId })
    .from(schema.generationResults)
    .innerJoin(schema.generations, eq(schema.generations.id, schema.generationResults.generationId))
    .where(and(eq(schema.generationResults.id, resultId), eq(schema.generationResults.ok, true), eq(schema.generations.videoId, videoId), eq(schema.generations.kind, kind)));
  return found?.jobId ?? null;
}

/** El motivo del último rechazo de un tipo (una corrección del dueño o del sistema), o `null`. */
async function lastReject(videoId: number, kind: GenerationKind): Promise<{ reason: string | null; blocked: boolean }> {
  const [last] = await getDb()
    .select({ reason: schema.generations.rejectReason, error: schema.generations.error, status: schema.generations.status })
    .from(schema.generations)
    .where(and(eq(schema.generations.videoId, videoId), eq(schema.generations.kind, kind)))
    .orderBy(desc(schema.generations.id))
    .limit(1);
  const { BLOCKED } = await import("@/server/videos/generations");
  return { reason: last?.reason ?? null, blocked: last?.status === "failed" && last.error === BLOCKED };
}

/** Cuántos intentos seguidos de este tipo (con el mismo modelo) bloqueó el filtro de Higgsfield, el último incluido. */
async function blockedInARow(video: Pick<Video, "id" | "ownerAnswers">, kind: GenerationKind): Promise<number> {
  // Al volver a incluir el vídeo en el lote, los bloqueos de antes ya no cuentan (como en `lote.ts`).
  const since = Number((video.ownerAnswers ?? []).find((answer) => answer.key === "sys:bloqueos-desde")?.answer ?? 0);
  const videoId = video.id;
  const rows = await getDb()
    .select({ id: schema.generations.id, status: schema.generations.status, error: schema.generations.error, request: schema.generations.request })
    .from(schema.generations)
    .where(and(eq(schema.generations.videoId, videoId), eq(schema.generations.kind, kind)))
    .orderBy(desc(schema.generations.id))
    .limit(30);
  const { BLOCKED } = await import("@/server/videos/generations");
  const modelOf = (row: { request: unknown }) => (row.request as { model?: string } | null)?.model ?? null;
  const model = rows[0] ? modelOf(rows[0]) : null;
  let n = 0;
  for (const row of rows) {
    if (row.id <= since || row.status !== "failed" || row.error !== BLOCKED || modelOf(row) !== model) break;
    n += 1;
  }
  return Math.max(1, n);
}

const SANITIZE =
  "Higgsfield blocked the previous attempt with its content filter: no brand names, logos, characters or famous people anywhere in the scene; keep the people, the action and our product.";

/**
 * La petición de una generación de «Desde cero» para la toma de `kind`: su imagen (Nano Banana, una por intento), su
 * clip (Seedance 2.5 desde su imagen aprobada) o su Topaz.
 */
export async function buildDesdeCeroRequest(user: AuthUser, video: Video, kind: GenerationKind, deps: GenDeps) {
  const functional = await (await import("@/server/videos/functional-dependency")).ensureVideoFunctionalKnowledge(video);
  if (!functional.ready) throw new HttpError(409, `Esperando evidencia funcional: ${functional.missing.join(", ")}`, "FUNCTIONAL_EVIDENCE_PENDING");
  const { base, index: storedIndex } = parseShotKind(kind);
  const isolated = porTomas(video.kind) && base !== "frame" && storedIndex >= ISOLATED_SHOT_BASE;
  const index = isolated ? storedIndex - ISOLATED_SHOT_BASE : storedIndex;
  const { shots, result } = await shotsNow(video);
  if (video.kind === "adaptar_referencia" && base === "clip") {
    const fallos = revisarAdaptacion(shots);
    if (fallos.length) throw new HttpError(409, fallos.join(" "), PROMPT_ERROR);
  }
  const shotIndex = base === "frame" ? sceneStartIndex(shots, index) : index;
  if (base === "clip" && !isolated && shots[index]?.historia && shotSourceIndex(shots, index) !== index) {
    throw new HttpError(409, "Esta toma se genera en el clip compartido de su lugar.");
  }
  const seen = shotVideo(video, shots, shotIndex);
  const originalShot = seen.shot!;
  const model = isDesdeCero(video) ? resolveVideoClipModel(video) : generatedModel(video.clipModel, cardPlanOf(result, video.seedanceConfirmed)?.segments ?? []);
  if (!isSeedance(model) && !isWan(model)) throw new HttpError(409, "Este modelo necesita vídeo fuente.");
  const wan = isWan(model);
  // Con Wan nunca hay parejas (vídeo 297): cada toma, un plano continuo con su propio clip.
  const pair = isDesdeCero(video) && base !== "frame" && !isolated && !wan ? pairAt(shots, index) : undefined;
  const ventanas = originalShot.historia && base === "clip" && !isolated ? ventanasDeHistoria(shots, index) : [];
  const grupo = ventanas.map(v => shots[v.index]);
  const historia = grupo.length > 1;
  const shot = historia ? { ...originalShot,
    peopleIds: [...new Set(grupo.flatMap(t => t.peopleIds ?? []))],
    productVisible: grupo.some(t => t.productVisible !== false),
    packagingVisible: grupo.some(t => withProductBoxes(t).packagingVisible),
    workingVisible: grupo.some(t => t.workingVisible),
  } : pair ? { ...originalShot, productVisible: originalShot.productVisible || pair.productVisible, packagingVisible: originalShot.packagingVisible || pair.packagingVisible, workingVisible: true } : originalShot;
  const { manifestRefsFor } = await import("@/server/videos/videos");
  const refs = await manifestRefsFor(user, video);
  const cast = (result.people as ReferencePerson[] | undefined) ?? [];
  refs.people = cast;
  refs.autoAvatars = (result.autoAvatars as AutoPersonAvatar[] | undefined) ?? [];
  const snapshot = { kind: video.kind, adaptation: video.adaptation, note: video.note, variantId: video.variantId, avatarMode: video.avatarMode, referenceMediaId: video.referenceMediaId, approvedFrameResultId: video.approvedFrameResultId, tramoApprovals: video.tramoApprovals };

  if (base === "upscale") {
    const clip = await finishedShotClip(video, storedIndex);
    if (!clip) throw new HttpError(409, "Todavía no hay clip que subir a 1080p.");
    const request: HfUpscaleRequest = {
      model: "topaz_video",
      prompt: "",
      resolution: "1080p",
      aspectRatio: "auto",
      enhancement: { model: "thd-3", astra_params: null, params: null },
      frameInterpolation: null,
      medias: [{ role: "video_references", value: clip.jobId }],

    };
    return { request, count: 1 };
  }

  // El sufijo de frame es el índice de escena; sin escenas explícitas solo existe la apertura.
  if (base === "frame" && index > 0 && !shots.some(s => s.sceneIndex !== undefined)) throw new HttpError(409, "Este vídeo lleva una sola imagen");
  if (base === "frame") {
    // Regla fija del dueño: toda imagen inicial lleva fotos reales de Pinterest (también al regenerar).
    const manualEnvironment = shot.ownerEnvironment && video.environmentPhotoId !== null;
    if (!manualEnvironment) await requirePinterestRefs(video.id, index);
    const pinterest = manualEnvironment ? [] : await readyPinterestRefs(video.id, index);
    const list = shotRefs(wan ? withProductBoxes(shot) : shot, refs, video, pinterest, false);
    if (manualEnvironment) list.push({ source: { kind: "photo", photoId: video.environmentPhotoId! }, role: "pinterest" });
    // Se guardan dos sitios: el encuadre del gancho y la escena anterior se añaden después.
    const manifest: ManifestItem[] = fitImageRefs(list, NANO_BANANA_MAX_REFS - 2).map((ref, i) => ({ index: i + 1, tag: `image ${i + 1}`, source: ref.source, role: ref.role, ...(ref.personId ? { person: cast.find((p) => p.id === ref.personId) } : {}) }) as ManifestItem);
    if (manifest.some((m) => m.source.kind === "avatar_pending")) throw new HttpError(409, "Aún no está elegida la persona real de esta toma.");
    const personTag = new Map(manifest.filter((m) => m.person).map((m) => [m.person!.id, m.tag]));
    const { reason, blocked: frameBlocked } = await lastReject(video.id, kind);
    const frameBlocks = frameBlocked ? await blockedInARow(video, kind) : 0;
    const articleTags = manifest.filter((m) => m.role === "articulo").map((m) => m.tag);
    const { getVideoProduct } = await import("@/server/products");
    const { physicalFactsFor } = await import("@/server/videos/product-physics");
    const facts = physicalFactsFor(await getVideoProduct(user, video).catch(() => ({ physicalFacts: null })), result as never);
    const ownerReason = reason ? withoutAddresses(reason.replace(/^Corrección automática: (del dueño: )?/, "")) : "";
    const productFix = ownerReason ? productCorrectionSentence(ownerReason, articleTags, facts) : "";
    const correction = reason ? `Correction from the owner for this new image (it overrides everything else, including appearance and continuity): ${ownerReason}${productFix ? ` ${productFix}` : ""}\n\n` : "";
    const lampProduct = await getVideoProduct(user, video).catch(() => null);
    const modes = modeTags(manifest);
    const lampImage = !lampProduct || lampProduct.kind === "cancion" ? "" : isWallLamp(lampProduct) ? wallLampImage(modes.tags, modes.on) : twoModesParagraph(lampProduct, modes.tags, modes.on);
    const productFirst = [productFirstParagraph(articleTags, facts), lampImage].filter(Boolean).join(" ");
    const { NO_PEOPLE_PICTURES } = await import("@/server/videos/frame");
    // Las palabras vetadas se cambian por su equivalente permitido: rehacer el desglose no las quita (vídeo 77 de
    // EisWerk, 08/12/2026: 20 desgloses por «shallow depth of field» y la toma 6 sin pedir nunca).
    let prompt = withoutBlacklist(`${correction}${productFirst ? `${productFirst}\n\n` : ""}${withoutMissingImages(resolvePlaceholders(frameBlocks ? shortForBlock(shot.imagePrompt, frameBlocks) : shot.imagePrompt, manifest, personTag).trim(), manifest.length, false)}\n\n${rolesParagraph(manifest, cast, false)} ${PHONE_LOOK} Vertical 9:16, no text overlays. ${NO_PEOPLE_PICTURES} ${NO_FLOATING_LOGOS}${await learnedSuffix("frame", video.productId)}${frameBlocks ? `\n\n${blockedWay(frameBlocks)}` : ""}`);
    const errors = checkImagePrompt(prompt, manifest).filter((issue) => issue.level === "error");
    if (errors.length > 0) throw new HttpError(400, errors.map((issue) => issue.message).join(" "), PROMPT_ERROR);
    const { getImageModel } = await import("@/server/videos/frame");
    const medias: HfMediaRef[] = [];
    for (const item of manifest) medias.push({ role: "image_references", value: await mediaOf(user, video, item.source, deps) });
    if (video.kind === "adaptar_referencia" && shot.papel === "gancho") {
      const [inicio] = await getDb().select().from(schema.videoFrames)
        .where(and(eq(schema.videoFrames.videoId, video.id), eq(schema.videoFrames.index, 0)));
      if (!inicio || inicio.timeMs > 300) throw new HttpError(409, "Falta el fotograma inicial del gancho.");
      const value = await ensureMedia(video.createdBy, { bytes: Buffer.from(inicio.data), filename: "encuadre.jpg", contentType: inicio.mime, type: "image" }, deps);
      medias.push({ role: "image_references", value });
      prompt += `\nImage ${medias.length} guides only framing and pose at second zero. Replace the object and location as instructed. No overlays.`;
    }
    if (shots[shotIndex].sceneIndex !== undefined) {
      for (let previous = shotIndex - 1; previous >= 0; previous--) {
        const related = shots[previous].place === shot.place || (shot.peopleIds ?? []).some(id => shots[previous].peopleIds?.includes(id));
        if (!related) continue;
        const previousScene = sceneIndexOf(shots, previous);
        const approved = previousScene === 0 ? video.approvedFrameResultId : video.tramoApprovals?.[`frame:${previousScene}`] ?? null;
        const job = await approvedJobId(video.id, shotKind("frame", previousScene), approved);
        if (!job) continue;
        prompt += `\nimage ${medias.length + 1} is ONLY a continuity reference for shared identities or the same place; never copy its action, object or framing. ${CONTINUITY_NOT_PRODUCT} The scene prompt, real people, product photos and Pinterest above remain authoritative.`;
        medias.push({ role: "image_references", value: job });
        break;
      }
    }
    // Regla fija del dueño (27/11/2026): UNA imagen por intento.
    return { request: { model: await getImageModel(), prompt, aspectRatio: "9:16" as const, resolution: "2k" as const, medias }, count: 1, snapshot };
  }

  // Cada clip arranca de su escena; los análisis antiguos mantienen su contrato de apertura.
  const scene = isDesdeCero(video) ? sceneIndexOf(shots, index) : 0;
  const sceneMode = isDesdeCero(video) && shots[index].sceneIndex !== undefined;
  let startJob = await approvedJobId(video.id, shotKind("frame", scene), seen.approvedFrameResultId);
  if (!startJob) throw new HttpError(409, NO_FRAME);
  // Solo la primera toma del escenario empieza en su imagen; las demás la llevan como referencia del sitio.
  let laterShot = !!shots[index].sitio && sceneStartIndex(shots, scene) !== index;
  const opening = index === 0 || sceneMode;
  // El resto generado de un vídeo con réplica: UN clip con todas sus escenas (orden de Emmanuel, 29/11/2026), con una
  // foto real del entorno de cada escena (la de su búsqueda en Pinterest).
  const scenes = !opening && !isDesdeCero(video) ? shot.scenes ?? null : null;
  // Nunca se genera con colores distintos de los que la tarjeta enumera (vídeo 143, 29/11/2026).
  if (scenes) {
    const { colorMismatch } = await import("@/server/videos/tomas");
    const { cardTextOf } = await import("@/server/videos/analysis");
    const wrong = colorMismatch(cardTextOf(video as unknown as Parameters<typeof cardTextOf>[0]), scenes);
    if (wrong) throw new HttpError(409, `Los colores de las escenas no son los que pide la tarjeta (${wrong.expected.join(", ")}; salen ${wrong.got.join(", ") || "ninguno"}): responde la pregunta de los colores o repite el desglose.`);
  }
  const pins = opening ? [] : scenes
    ? [...new Set((await Promise.all(scenes.map((_, i) => shotPinterest(video, i + 1)))).map((refs) => refs[0]).filter(Boolean))].slice(0, MAX_SCENE_PLACES)
    : await shotPinterest(video, index);
  const list = [...shotRefs(wan ? withProductBoxes(shot) : shot, refs, video, [], true), ...pins.map((sha256): Ref => ({ source: { kind: "pinterest", sha256 }, role: "pinterest" }))];
  const openingRefs = shotOpeningReference(shots[0], shot, sceneMode ? 0 : isDesdeCero(video) ? index : 0).map((item) => ({ ...item, role: opening ? "imagen_aprobada" as const : "referencia" as const }));
  const manifest: ManifestItem[] = [
    ...openingRefs,
    ...list.map((ref, i) => ({ index: i + 1 + openingRefs.length, tag: `@Image${i + 1 + openingRefs.length}`, source: ref.source, role: ref.role, ...(ref.personId ? { person: cast.find((p) => p.id === ref.personId) } : {}) }) as ManifestItem),
  ];
  // Wan necesita la imagen aprobada como @Image1 incluso en análisis antiguos.
  if (isWan(model) && !openingRefs.length) {
    manifest.unshift({ index: 1, tag: "@Image1", source: { kind: "approved_frame" }, role: "imagen_aprobada" });
    manifest.forEach((item, i) => { item.index = i + 1; item.tag = `@Image${i + 1}`; });
  }
  if (isWan(model)) manifest[0].role = "imagen_aprobada";
  // Se anexan a la lista definitiva: ningún adjunto existente cambia de índice o papel.
  if (manifest.length > MAX_IMAGE_REFS[model]) throw new HttpError(409, `Las referencias necesarias del cuerpo superan el límite de ${isWan(model) ? `${CLIP_MODEL_LABEL[model]} (${MAX_IMAGE_REFS[model]} imágenes)` : "Seedance"}; no se omiten identidades ni producto.`);
  const physicalReferences: string[] = [];
  if (functional.knowledge) {
    for (const frame of functionalEvidenceFrames(functional.knowledge)) {
      const index = manifest.length + 1;
      if (index > MAX_IMAGE_REFS[model]) {
        if (isWan(model)) throw new HttpError(409, "Las referencias necesarias del cuerpo superan el límite de imágenes de Wan; no se omiten identidades ni producto.");
        break;
      }
      const tag = `@Image${index}`;
      manifest.push({ index, tag, source: { kind: "functional_frame", objectKey: frame.key, sourceHash: frame.sourceHash }, role: "funcionamiento" });
      physicalReferences.push(`${tag} is verified physical evidence (${frame.start}–${frame.end}s, source hash ${frame.sourceHash}): use only product geometry, installation contact and orientation, control and result. Never use the person, identity, background or text as authority. Preserve the selected product variant throughout every shot.`);
    }
  }
  if (manifest.some((m) => m.source.kind === "avatar_pending")) throw new HttpError(409, "Aún no está elegida la persona real de esta toma.");
  const personTag = new Map(manifest.filter((m) => m.person).map((m) => [m.person!.id, m.tag]));
  const durationMs = pair ? Math.round((pair.endS - shot.startS) * 1000) : scenes ? Math.round(scenes.at(-1)!.endS * 1000) : isDesdeCero(video) ? ritmoDelVideo(video, shots, (result as { referenceTakes?: import("./tomas").ReferenceTake[] }).referenceTakes)[index] ?? seen.segmentDurationMs! : seen.segmentDurationMs!;
  const clipSeconds = shotClipSeconds(durationMs);
  const used = durationMs / 1000;
  // Los segundos que se piden a Wan y que dice el prompt; Muse Video 2.0 pide 4 s como mínimo.
  const wanSeconds = ventanas.at(-1)?.endS ?? (model === MUSE_VIDEO ? wanDurationSeconds(durationMs, model) : wanClipSeconds(durationMs));
  const timing = !wan && !scenes && clipSeconds * 1000 > durationMs + 400
    ? ` Only the first ${used.toFixed(1)} s of this clip are used in the edit: the whole action happens within those ${used.toFixed(1)} seconds, starting already in motion; after that the shot only holds the final state.`
    : "";
  const rejected = await lastReject(video.id, kind);
  const pendingCorrection = isolated ? video.ownerRedo?.clipCorrection ?? (video.review?.action?.clipKind === kind ? video.review.action.correction : null) : null;
  const { reason, blocked } = pendingCorrection ? { ...rejected, reason: pendingCorrection } : isolated && !rejected.reason
    ? await lastReject(video.id, shotKind("clip", shotSourceIndex(shots, index))) : rejected;
  if (isDesdeCero(video) && reason && changesAppearance(reason)) {
    const root = shotSourceIndex(shots, index);
    const [previous] = await getDb().select({ generationId: schema.generations.id, kind: schema.generations.kind, jobId: schema.generationResults.jobId, url: schema.generationResults.url })
      .from(schema.generations).innerJoin(schema.generationResults, eq(schema.generationResults.generationId, schema.generations.id))
      .where(and(eq(schema.generations.videoId, video.id), inArray(schema.generations.kind, [kind, shotKind("clip", root)]), eq(schema.generations.status, "done"), eq(schema.generationResults.ok, true)))
      .orderBy(desc(schema.generations.id)).limit(1);
    if (previous?.url) {
      const localStart = previous.kind === kind ? 0 : shot.historia ? Math.round(ventanasDeHistoria(shots, index).find(v => v.index === index)!.startS * 1000) : Math.round((shot.startS - shots[root].startS) * 1000);
      startJob = await (await import("./correction-opening")).correctionOpening(user, video,
        { startMs: localStart, endMs: localStart + durationMs }, reason,
        { generationId: previous.generationId, jobId: previous.jobId, url: previous.url }, deps,
        { usePreviousFrame: shot.startS > 0, imageRequest: async () => (await buildDesdeCeroRequest(user, video, shotKind("frame", scene), deps)).request as import("@/connectors/higgsfield").HfImageRequest });
      // Esa apertura corregida sí es el primer fotograma de esta toma.
      laterShot = false;
    }
  }
  // Con varias correcciones suyas a esta toma, todas en orden (orden de Emmanuel, 29/11/2026); si no, la de siempre.
  const owned = await ownerCorrections(video.id, kind);
  const correction = owned.length > 1 ? correctionsPrompt(owned, "clip") : reason ? `Owner correction for this new clip: ${withoutAddresses(reason.replace(/^Corrección automática: (del dueño: )?/, ""))}` : "";
  // Un bloqueo del filtro: la manera distinta que toca a este intento (nunca la misma frase diez veces).
  const blocks = blocked ? await blockedInARow(video, kind) : 0;
  const extra = blocks ? blockedWay(blocks) : blocked ? SANITIZE : "";
  // Una frase dicha: el clip lleva el audio nativo de Seedance (la voz se separa y se mezcla sobre la canción al montar).
  const speech = scenes ? scenes.map((scene) => scene.speech?.trim() ?? "").filter(Boolean).join(" ") : shot.speech?.trim() ?? "";
  const who = (shot.speakers ?? []).map((id) => personTag.get(id)).filter(Boolean) as string[];
  const spoken = speech
    ? `\n\nSpoken line (the only sound that matters): ${who.length ? `${join(who)} ${who.length > 1 ? "say it together" : "says it"}` : "the person filming says it"} out loud, clearly and naturally, in the language of the line, with mouths in sync: "${speech}". No other words, no music, no background song.`
    : "";
  const openingRole = !isWan(model) && !opening && openingRefs.length
    ? "@Image1 is an identity reference only; do not show this place, these people or this framing unless listed in this shot. Use only the identities explicitly listed for this shot; never recreate the opening scene. " : "";
  const cardPlan = cardPlanOf(result, video.seedanceConfirmed);
  const generatedPart = !isDesdeCero(video) && (cardPlan?.segments ?? []).some(s => s.part === "tail" && s.startS < shot.endS && s.endS > shot.startS) ? "tail" : "body";
  const segments = (cardPlan?.segments ?? []).filter((segment) => !segment.reuse && (historia ? grupo.some(t => segment.startS < t.endS && segment.endS > t.startS) : isDesdeCero(video) ? segment.startS < shot.endS && segment.endS > shot.startS : segment.part === generatedPart || segment.part === "whole"));
  const audioProblem = segmentAudioProblem(isDesdeCero(video) ? segments.map((segment) => ({ ...segment, effectiveModel: model })) : segments);
  if (audioProblem) throw new HttpError(409, audioProblem, "SEGMENT_AUDIO_CONFLICT");
  // Los modelos de planes antiguos no sustituyen la selección actual de la tarjeta.
  const bodyOrderIds = new Set(segments.flatMap((segment) => segment.requirementIds));
  const scopedPlan = cardPlan ? { ...cardPlan, ...(shot.papel || shot.historia ? { referenceDialogue: [] } : {}), segments: [], orders: cardPlan.orders.filter((order) => shot.historia
    ? bodyOrderIds.has(order.id) || !cardPlan.segments?.some(s => s.requirementIds.includes(order.id))
    : !segments.length || bodyOrderIds.has(order.id)) } : undefined;
  const baseTime = isDesdeCero(video) ? shot.startS : !opening && segments.length ? Math.min(...segments.map((segment) => segment.startS)) : 0;
  // «Desde cero»: la canción va en el montaje y la frase es la de la toma (una sola fuente, vídeos 299 y 301).
  const bodyContract = shot.historia ? "" : segmentPrompt(segments.map((segment) => ({ ...segment, startS: (Math.round(segment.startS * 1000) - Math.round(baseTime * 1000)) / 1000, endS: (Math.round(segment.endS * 1000) - Math.round(baseTime * 1000)) / 1000 })), isDesdeCero(video) ? undefined : generatedPart, isDesdeCero(video) ? { songInEdit: true, spokenByShot: true } : {});
  // Wan: cada clip lleva las órdenes de la tarjeta y SOLO el segmento de su toma, no el plan entero con todas las tomas
  // (vídeo 80: cada clip llevaba las 8 tomas y Wan mezclaba acciones de otras), ni otra duración de clip del desglose.
  const cardOrders = shot.historia ? phaseOrders(scopedPlan, "clip") : shot.papel || scenes || wan ? `${phaseOrders(scopedPlan, "clip")}\n${bodyContract}` : `\n${bodyContract}`;
  // Ritmo rápido y enérgico (orden del dueño, 08/12/2026), salvo que la tarjeta o SU toma de la referencia pidan algo lento.
  const takes = (result as { referenceTakes?: import("./tomas").ReferenceTake[] } | null)?.referenceTakes;
  const energetic = isDesdeCero(video) && !slowRequested(video.adaptation, video.note, reason, ...owned, takes?.[index]?.camara, takes?.[index]?.queSeVe);
  const literal = [video.note, video.adaptation, cardPlan?.sourceText, reason, ...owned, ...shots.map(t => t.speech)].join("\n");
  const energize = (text: string) => energetic ? withEnergy(text, literal) : isDesdeCero(video) ? camaraSuave(text, literal) : text;
  const shotPrompt = historia ? "" : energize(shortForBlock(wan ? withoutClipLength(withoutCardPlan(shot.videoPrompt)) : shot.videoPrompt, blocks));
  const single = `${withoutMissingImages(resolvePlaceholders(shotPrompt, manifest, personTag).trim(), manifest.length, true)}${timing}${isDesdeCero(video) ? "" : spoken}${energetic ? ` ${ENERGY_PACING}` : ""}`;
  const action = historia ? "" : shot.papel ? `${frasesFijas} ${rangoGancho(shot) ? "Copy Video 1 from zero, including every gesture, camera move and cut at the same time. Use the new product, people and place from the images." : ""}\n${resolvePlaceholders(withoutCardPlan(shot.videoPrompt), manifest, personTag)}${cardOrders}` : pair ? pairShotPrompt({ ...originalShot, videoPrompt: energize(originalShot.videoPrompt) }, { ...pair, videoPrompt: energize(pair.videoPrompt) }, manifest, personTag) + (energetic ? `\n\n${ENERGY_PACING}` : "") + cardOrders : scenes ? multiShotPrompt(scenes, manifest, personTag, literal) + cardOrders : `${wan ? wanTimedAction(withoutCuts(single), used, wanSeconds, (shot.peopleIds ?? []).length > 0) : single}${cardOrders}`;
  // La corrección del dueño pide Genjutsu para esta toma (vídeo 75 de EisWerk, 08/12/2026: «vuelve a generar el gancho
  // usando gentjutsu motion transfer, el resto déjalo igual»): esa toma sale con Genjutsu desde su imagen aprobada y el
  // tramo de la referencia sin sonido (la canción de la referencia nunca entra en el montaje); las demás no se tocan.
  // También el Genjutsu que la tarjeta pide para el tramo de esta toma (vídeos 286 y 287), si hay referencia que copiar.
  const middle = (shot.startS + shot.endS) / 2;
  const plannedModel = isDesdeCero(video) && !pair && !scenes && !withoutReference(video) && video.referenceStorageKey
    ? segments.find((segment) => segment.startS <= middle && segment.endS > middle && (segment.effectiveModel === MOTION_TRANSFER || segment.effectiveModel === OBJECT_SWAP))?.effectiveModel as typeof MOTION_TRANSFER | typeof OBJECT_SWAP | undefined ?? null
    : null;
  const askedModel = (isDesdeCero(video) && reason ? requestedShotModel(reason) : null) ?? plannedModel;
  if (!historia && askedModel && video.kind !== "adaptar_referencia") {
    if (withoutReference(video) || !video.referenceStorageKey) throw new HttpError(409, "Genjutsu copia el movimiento del vídeo de referencia y este vídeo no tiene. ¿Con qué modelo rehago la toma?", "GENJUTSU_NO_REFERENCE");
    const range = { startMs: Math.round(shot.startS * 1000), endMs: Math.round(shot.startS * 1000) + durationMs };
    const { referenceWithoutCaptions } = await import("./referencia-sin-rotulos");
    const motion = await referenceWithoutCaptions(video, deps, { range, padToMs: Math.max(SOURCE_LIMITS[askedModel].min * 1000, durationMs), silent: true, takes: (result as { referenceTakes?: import("./tomas").ReferenceTake[] } | null)?.referenceTakes });
    const roles = rolesParagraph(manifest.filter((item) => item.source.kind !== "functional_frame"), cast, true);
    const genjutsuPrompt = `${correction ? `${correction}\n\n` : ""}${genjutsuShotPreamble(durationMs)} ${roles} ${physicalReferences.join(" ")}\n\n${single}\n\n${VIDEO_PHONE_LOOK} Realistic hands with five fingers. ${NO_SOURCE_TEXT_GENJUTSU} ${NO_FLOATING_LOGOS}${extra ? `\n\n${extra}` : ""}`;
    const genjutsuMedias: HfMediaRef[] = [];
    for (const item of manifest) genjutsuMedias.push({ role: "image_references", value: item.source.kind === "approved_frame" ? startJob : await mediaOf(user, video, item.source, deps) });
    genjutsuMedias.push({ role: "video_references", value: motion });
    const genjutsu: HfVideoRequest = { model: askedModel, prompt: genjutsuPrompt, resolution: video.clipResolution as HfVideoRequest["resolution"], medias: genjutsuMedias };
    return { request: Object.assign(genjutsu, isolated ? { correctionNote: reason, isolatedShot: index } : {}), count: 1, snapshot: { ...snapshot, clipResolution: video.clipResolution } };
  }
  // Método Wan: el tramo de la referencia con la acción (solo con referencia), y el idioma para las risas y voces.
  // Muse Video 2.0 desde cero va solo con imágenes: sus vídeos de referencia piden 4 s como mínimo y el tramo de una
  // acción suele ser más corto.
  const guia = await referenciaGancho(shot, async range => {
    const { referenceWithoutCaptions } = await import("./referencia-sin-rotulos");
    return referenceWithoutCaptions(video, deps, { range, takes, silent: true, padToMs: musePadding(model, range.endMs - range.startMs) });
  });
  const actionVideo = shot.papel ? guia?.value : wan && model !== MUSE_VIDEO ? await wanActionReference(video, deps, shot, index, takes) : null;
  const actionWindow = actionVideo && !shot.papel ? wanActionRange(shot, video.cutsMs ?? [], video.segmentDurationMs ?? null)?.action ?? null : null;
  const wanAudio = wan && !historia ? { language: wanLanguage(await productLanguage(video)) } : undefined;
  const lampProduct = await (await import("@/server/products")).getVideoProduct(user, video).catch(() => null);
  const modes = modeTags(manifest);
  // Solo en las tomas que llevan las fotos de la lámpara: las demás no la enseñan.
  const lamp = !modes.tags.length || !lampProduct || lampProduct.kind === "cancion" ? "" : isWallLamp(lampProduct)
    ? wallLampClip(modes.tags, { on: modes.on, sourceVideo: !!(guia || actionVideo) }) : twoModesParagraph(lampProduct, modes.tags, modes.on);
  const rawPrompt = withoutBlacklist(historia ? [
    correction, lamp, historiaPrompt(shots, index, manifest, cast, laterShot, literal, energetic), ...physicalReferences,
    cardOrders, extra, await learnedSuffix("clip", video.productId),
  ].filter(Boolean).join("\n\n") : `${correction ? `${correction}\nThe owner correction overrides any conflicting appearance, continuity and shot instructions below.\n\n` : ""}${lamp ? `${lamp}\n\n` : ""}${model === WAN_PRIME && !shot.papel ? `${wan ? wanSceneBlock(manifest, !!actionVideo, actionWindow, laterShot) : "@Image1 is the first frame of this clip: start exactly from it (same people, place, framing and product) and continue the action described below."}\n\n` : ""}${pair ? PAIR_SHOT_BLOCK + "\n\n" : ""}${openingRole}${rolesParagraph(manifest.filter((item) => item.source.kind !== "functional_frame" && (!pair || item.role !== "funcionamiento")), cast, true, laterShot)} ${physicalReferences.join(" ")}\n\n${shot.historia ? [shot.continuidad, shot.estado, ""].join("\n") : ""}${isDesdeCero(video) ? CAMERA + (shot.historia && index !== 0 ? " " + DIRECT : "") + "\n" : ""}${action}\n\n${VIDEO_PHONE_LOOK} Realistic hands with five fingers; the product stays in the hand and never passes through the fingers. Pure video, no subtitles, no text overlays, no music. ${NO_FLOATING_LOGOS}${extra ? `\n\n${extra}` : ""}${await learnedSuffix("clip", video.productId)}${isDesdeCero(video) && !pair ? `\n\nAuthoritative shot contract (except changes required by the owner correction above): ${shotClipContract(shot, personTag, wanAudio)}` : ""}${wan && pair ? `\n\n${wanAmbientAudio(wanAudio!.language, (shot.peopleIds ?? []).length > 0)}` : ""}`);
  const prompt = applyStoreIdentity(rawPrompt, await storeIdentityForVideo(video.id));
  const error = checkVideoPrompt(prompt, manifest).find((issue) => issue.level === "error");
  if (error) throw new HttpError(400, error.message, PROMPT_ERROR);
  const medias: HfMediaRef[] = [];
  // Wan: `start_image` solo si la escena aprobada basta (sin producto, personas ni acción que copiar). Con la foto del
  // producto o el vídeo de la acción va en modo referencias: con `start_image` sin la foto, Wan inventó otro muñeco
  // (clip de la caja del vídeo 296).
  // Muse Video 2.0 no tiene `start_image`: la imagen aprobada va siempre como referencia.
  const wanStart = wan && model !== MUSE_VIDEO && !actionVideo && manifest.length === 1 && !laterShot;
  for (const item of manifest) medias.push({
    role: (!isWan(model) || wanStart) && opening && !laterShot && item.source.kind === "approved_frame" ? "start_image" : "image_references",
    value: item.source.kind === "approved_frame" ? startJob : await mediaOf(user, video, item.source, deps),
  });
  if (guia) medias.push(guia);
  else if (actionVideo) medias.push({ role: "video_references", value: actionVideo });
  const request: HfVideoRequest = isWan(model) ? {
    // Wan admite 20 000 caracteres: con más, 422 y el vídeo parado (ya hubo uno de 25 523 en «Desde cero»).
    model, prompt: fitPrompt(prompt), resolution: model === MUSE_VIDEO ? "720p" : video.clipResolution as HfVideoRequest["resolution"],
    duration: wanSeconds,
    aspectRatio: "9:16", generateAudio: true, enableThinking: false, medias,
  } : {
    model,
    mode: "omni_reference",
    prompt,
    aspectRatio: "9:16",
    duration: clipSeconds,
    resolution: clipResolutionFor(model, video.clipResolution as HfVideoRequest["resolution"]),
    generateAudio: true,
    bitrateMode: "high",
    medias,
  };
  if (video.kind === "adaptar_referencia") {
    const fallos = revisarAdaptacion(shots.map((t, i) => i === index
      ? { ...t, videoPrompt: request.prompt, generateAudio: request.generateAudio } : t));
    if (fallos.length) throw new HttpError(409, fallos.join(" "), PROMPT_ERROR);
  }
  return { request: Object.assign(request, isolated ? { correctionNote: reason, isolatedShot: index } : {}), count: 1, snapshot: { ...snapshot, clipResolution: video.clipResolution } };
}

/**
 * Las fotos reales del entorno de una toma sin imagen propia (Pinterest, localizadas y con el sitio que nombre la
 * tarjeta), como en toda imagen inicial: si aún no están, se buscan y la toma espera (409 de Pinterest, que el lote y el
 * vídeo suelto esperan solos).
 */
async function shotPinterest(video: Video, index: number): Promise<string[]> {
  const { pinterestTramoOf } = await import("@/server/videos/tomas");
  const tramo = pinterestTramoOf(video.kind, index);
  await requirePinterestRefs(video.id, tramo);
  return (await readyPinterestRefs(video.id, tramo)).slice(0, 2);
}

/** Fotos de entorno, como mucho, en el clip de varias escenas (una por escena). */
const MAX_SCENE_PLACES = 4;

/**
 * El prompt de varias escenas en UN clip de Seedance, con el formato de la regla «Vídeo con Seedance 2.5» (copiada de
 * Codex, `reglas/video-seedance.md`, «Varios planos y tiempos en una generación» y «Plantilla del prompt»): el bloque
 * contra el plano único continuo al principio y cada plano con su ventana de tiempo y su frase dicha, en orden.
 */
export function multiShotPrompt(scenes: BodyScene[], manifest: ManifestItem[], personTag: Map<string, string>, literal = ""): string {
  const total = scenes.at(-1)!.endS;
  const lines = scenes.map((scene, i) => {
    const who = (scene.speakers ?? []).map((id) => personTag.get(id)).filter(Boolean) as string[];
    const said = scene.speech?.trim()
      ? ` In this shot ${who.length ? `${join(who)} ${who.length > 1 ? "say together" : "says"}` : "the person filming says"} out loud, clearly, with mouths in sync: "${scene.speech.trim()}".`
      : "";
    return `Shot ${i + 1}, ${secs(scene.startS)}–${secs(scene.endS)} s: ${resolvePlaceholders(camaraSuave(scene.videoPrompt, literal), manifest, personTag).trim()}${said}`;
  });
  return [
    MULTI_SHOT_BLOCK, CAMERA,
    `A vertical UGC product video of ${secs(total)} seconds and ${scenes.length} shots, with hard cuts at ${scenes.slice(1).map((scene) => `${secs(scene.startS)} s`).join(", ") || "none"}. Each time window is the budget of that shot: its whole action happens inside it.`,
    ...lines,
  ].join("\n\n");
}

const secs = (s: number) => (Math.round(s * 10) / 10).toFixed(1);

/** Bloque de la regla de Seedance contra el «plano único continuo», al principio del prompt de varias escenas. */
export const MULTI_SHOT_BLOCK =
  "This must be a clearly edited sequence of several shots, with visible cuts between them. Do not generate one single continuous take. Each shot has a different camera angle and framing.";

/** Cómo se ve cada toma generada: un vídeo real grabado con iPhone, como las imágenes (`PHONE_LOOK`). */
export const VIDEO_PHONE_LOOK =
  "It looks like a real handheld vertical video shot on an iPhone 17 Pro Max main camera: neutral white balance, vivid true-to-life colours, clean natural HDR, sharp, real skin texture; never a filter, render or AI look.";

/** El clip hecho de una toma (el aprobado o el último bueno), o `null`. */
export async function finishedShotClip(video: Video, index: number): Promise<{ jobId: string; url: string | null } | null> {
  const kind = shotKind("clip", index);
  const approved = index === 0 ? video.approvedClipResultId : (video.tramoApprovals?.[`clip:${index}`] ?? null);
  const rows = await getDb()
    .select({ id: schema.generationResults.id, jobId: schema.generationResults.jobId, url: schema.generationResults.url })
    .from(schema.generationResults)
    .innerJoin(schema.generations, eq(schema.generations.id, schema.generationResults.generationId))
    .where(and(eq(schema.generations.videoId, video.id), eq(schema.generations.kind, kind), eq(schema.generations.status, "done"), eq(schema.generationResults.ok, true)))
    .orderBy(desc(schema.generations.id), asc(schema.generationResults.index));
  return rows.find((row) => row.id === approved) ?? rows[0] ?? null;
}

/** Lo que dura cada toma en el clip y en el montaje: el ritmo de la cuenta de estilo si la referencia es lenta. */
export function ritmoDelVideo(video: Pick<Video, "kind" | "adaptation" | "note">, shots: ShotPlace[], takes: import("./tomas").ReferenceTake[] | undefined): number[] {
  const lento = slowRequested(video.adaptation, video.note) || /\b\d+([.,]\d+)?\s*(s|seg|segundos)\b/i.test([video.adaptation, video.note].join(" "));
  // Las parejas comparten clip: conservan su duración.
  return ritmoDeTomas(shots, video.kind !== "desde_cero" || !takes?.length || lento || shots.some((s) => s.continuesFrom !== undefined));
}

/** Para el montaje: cada toma con lo que dura (el clip de cada una se corta a eso al empalmar). */
export interface ParteHistoria {
  historia?: true;
  ventana?: { startMs: number; endMs: number };
  golpe?: boolean;
  golpeMs?: number;
}

export async function splicePlan(video: Video): Promise<Array<ParteHistoria & { index: number; sourceIndex?: number; startMs?: number; speed?: number; slow?: boolean; description?: string; context?: string; durationMs: number; speech?: { text: string; gender: "hombre" | "mujer" } }> | null> {
  const shots = await currentShots(video);
  if (!shots) return null;
  const { latestDoneAnalysis } = await import("@/server/videos/videos");
  const analysis = (await latestDoneAnalysis(video))?.result as { people?: ReferencePerson[]; referenceTakes?: import("./tomas").ReferenceTake[] } | null;
  const cast = analysis?.people ?? [];
  const { shotSpeed } = await import("./shot-window");
  const duraciones = ritmoDelVideo(video, shots, analysis?.referenceTakes);
  return Promise.all(shots.map(async (shot, index) => {
    const speaker = cast.find((p) => p.id === shot.speakers?.[0]);
    const text = shot.speech?.trim();
    const normalSource = isDesdeCero(video) ? shotSourceIndex(shots, index) : index;
    const auxiliary = ISOLATED_SHOT_BASE + index;
    const [latest] = isDesdeCero(video) ? await getDb().select({ kind: schema.generations.kind }).from(schema.generations)
      .innerJoin(schema.generationResults, eq(schema.generationResults.generationId, schema.generations.id))
      .where(and(eq(schema.generations.videoId, video.id), inArray(schema.generations.kind, [shotKind("clip", normalSource), shotKind("clip", auxiliary)]), eq(schema.generations.status, "done"), eq(schema.generationResults.ok, true)))
      .orderBy(desc(schema.generations.id)).limit(1) : [];
    const sourceIndex = latest?.kind === shotKind("clip", auxiliary) ? auxiliary : normalSource;
    const context = sourceIndex >= ISOLATED_SHOT_BASE ? undefined : shot.continuesFrom !== undefined ? "Segundo plano de pareja: resultado después del corte" : pairAt(shots, index) ? "Primer plano de pareja: antes del corte" : undefined;
    const durationMs = duraciones[index];
    if (shot.historia) {
      const ventanas = sourceIndex >= ISOLATED_SHOT_BASE
        ? [{ index, startS: 0, endS: wanDurationSeconds(durationMs, MUSE_VIDEO) }] : ventanasDeHistoria(shots, index);
      const k = ventanas.findIndex(v => v.index === index);
      const { startS, endS } = ventanas[k];
      return { index, sourceIndex, durationMs, historia: true as const, golpe: shot.golpe,
        ventana: { startMs: Math.round(startS * 1000), endMs: Math.round(endS * 1000) },
        description: withoutCardPlan(shot.videoPrompt), context: `Plano ${k + 1} de ${ventanas.length} de un clip con cortes; previsto entre ${startS} y ${endS} s`,
        ...(text ? { speech: { text, gender: speaker?.gender === "mujer" ? "mujer" as const : "hombre" as const } } : {}) };
    }
    let window = { startMs: 0, speed: 1 };
    if (isDesdeCero(video)) {
      try {
        const clip = await (await import("./clip")).downloadableClip(video, sourceIndex);
        if (clip) window = await (await import("./shot-window-store")).readShotWindow(video.id, clip.jobId, index, shot.videoPrompt, text, context, durationMs) ?? window;
      } catch { /* Sin decisión se usa el ritmo por defecto. */ }
    }
    const take = analysis?.referenceTakes?.[index];
    const slow = video.kind === "desde_cero" && slowRequested(video.adaptation, video.note, take?.camara, take?.queSeVe);
    const speed = shotSpeed(window.speed, text || slow ? "normal" : video.kind === "desde_cero" && !context ? "fast" : "legacy");
    return { index, sourceIndex, startMs: window.startMs, speed, ...(slow ? { slow } : {}), description: shot.videoPrompt, context, durationMs, ...(text ? { speech: { text, gender: speaker?.gender === "mujer" ? "mujer" as const : "hombre" as const } } : {}) };
  }));
}

/** En historia se traducen los rótulos de referencia. Los demás desgloses conservan el criterio original. */
export async function captionContext(video: Video): Promise<{ indications: string; scene: string } | null> {
  const shots = await currentShots(video);
  if (!shots) return null;
  const timeline = shots.map((shot, i) => `Toma ${i + 1} (${shot.startS.toFixed(1)}–${shot.endS.toFixed(1)} s): ${shot.description ?? shot.action}`).join(" ");
  return {
    indications: shots[0]?.historia && !withoutReference(video) ? `Traduce los rótulos de la REFERENCIA al idioma del anuncio con la misma estructura y emojis, cambiando solo el producto y el público. Nunca inventes texto. El texto fijado por el dueño manda: ${video.adaptation ?? ""} ${video.note ?? ""}` : `Este vídeo es «Desde cero»: ${withoutReference(video) ? "sin referencia de edición, con el estilo fijo por defecto de la app y la canción elegida de la biblioteca." : "la referencia SOLO da el ritmo, el momento y el estilo de los rótulos (cuántos, cuándo cambian, mayúsculas, emojis y saltos de línea)."} El TEXTO de cada rótulo se escribe nuevo para nuestra idea y para la toma que se ve en ese momento; nunca se copia lo que dice la referencia si habla de otra cosa. Los textos que el dueño fija en su idea (entre comillas o diciendo que es el texto) van tal cual. Idea del dueño: «${video.adaptation ?? ""}».${video.note ? ` Cambios del dueño: «${video.note}».` : ""}`,
    scene: timeline,
  };
}

/** Un único rodaje por sitio. Los tiempos son locales al archivo que recibe Muse. */
export function historiaPrompt(shots: ShotPlace[], index: number, manifest: ManifestItem[] = [], cast: ReferencePerson[] = [],
  posterior = sceneStartIndex(shots, sceneIndexOf(shots, index)) !== index, literal = "", energetic = true): string {
  const ventanas = ventanasDeHistoria(shots, index);
  const grupo = ventanas.map(v => shots[v.index]);
  const personas = new Map(manifest.filter(m => m.person).map(m => [m.person!.id, m.tag]));
  const numero = "zero one two three four five six seven eight nine ten eleven twelve".split(" ")[grupo.length];
  const estados: Array<{ texto: string; inicio: number; fin: number }> = [];
  const planos = ventanas.map(({ startS, endS }, i) => {
    const toma = grupo[i], texto = toma.estado?.trim();
    const anterior = estados.at(-1);
    if (texto && anterior?.texto === texto && anterior.fin === i) anterior.fin++;
    else if (texto) estados.push({ texto, inicio: i + 1, fin: i + 1 });
    const frase = toma.speech?.trim();
    const quien = toma.speakers?.map(id => personas.get(id) ?? id).join(" and ") || "The person filming";
    const accion = withoutMissingImages(resolvePlaceholders(camaraSuave(withoutCardPlan(toma.videoPrompt), literal), manifest, personas), manifest.length, true);
    return `Shot ${i + 1} (${startS}–${endS} s): ${frase ? accion.replaceAll(frase, "").replace(/\bsays? exactly,? in [\w -]+,?\s*["“]\s*["”](?: with synced lips)?/gi, "").trim() + ` ${quien} must say exactly once, lips in sync: "${frase}".` : accion}`;
  });
  return [
    `${ventanas.at(-1)!.endS} seconds, ${numero} shots with hard cuts, ONE story. Absolute continuity is the most important thing: the same people, the same objects and ONE place from the first to the last frame. No other car, person or room appears. ${grupo.find(t => t.continuidad)?.continuidad ?? ""}`,
    `@Image1 ${posterior ? SCENARIO_REFERENCE : "is the exact opening frame."} ${rolesParagraph(manifest.filter(m => !["approved_frame", "functional_frame"].includes(m.source.kind)), cast, true)}`,
    estados.length > 1 ? estados.map((e, i) => `STATE ${String.fromCharCode(65 + i)} in shots ${e.inicio} to ${e.fin}: ${e.texto}`).join(" ") + " Never mix them." : estados[0]?.texto,
    CAMERA, ventanas.some(v => v.index === 0) ? "" : DIRECT,
    ...planos,
    `Audio: natural ambience and physical sounds of the action. ${grupo.some(t => t.speech?.trim()) ? "Only the specified lines." : "No speech."} No music.`,
    `Real unedited handheld iPhone footage, vertical 9:16, ${energetic ? "real-time speed, quick and decisive, " : ""}every shot starts with the action already under way, nobody stands still. Natural skin, correct hands with five fingers, every person keeps the same face, clothes and number of limbs in all shots. No captions, no subtitles, no emojis, no watermark anywhere.`,
  ].filter(Boolean).join("\n");
}

export const PAIR_SHOT_BLOCK = "This must be a clearly edited sequence of exactly two shots with one visible hard cut between them. Do not generate one continuous take.";
export function pairShotPrompt(first: ShotPlace, second: ShotPlace, manifest: ManifestItem[], people: Map<string, string>): string {
  const r2 = (n: number) => Math.round(n * 100) / 100;
  const split = r2(first.endS - first.startS);
  const total = r2(Math.max(4, second.endS - first.startS));
  const shot = (s: ShotPlace) => {
    const who = (s.speakers ?? []).map(id => people.get(id)).filter(Boolean);
    const audio = s.speech?.trim()
      ? `${who.length ? join(who as string[]) : "The person filming"} must say exactly once with synchronized mouths: "${s.speech.trim()}". No other speech.`
      : "No speech, no voices, nobody talks.";
    return `${resolvePlaceholders(s.videoPrompt, manifest, people)} Complete the action within ${r2(s.endS - s.startS)} seconds, starting immediately; then hold its visible final state. ${audio}`;
  };
  const working = manifest.filter(m => m.role === "funcionamiento").map(m => `${m.tag} is only a texture/result reference AFTER the action. Do not use its objects, people, drawings, packaging or text.`).join(" ");
  return `${PAIR_SHOT_BLOCK}\n\n${working}\n\nShot 1, 0–${split} s: ${shot(first)}\n\nHard cut.\n\nShot 2, ${split}–${total} s: Same place, same people/hands and same object; show the result of shot 1. ${shot(second)}`;
}

/**
 * El modelo que pide una corrección del dueño para una toma de «Desde cero», o `null` (se queda el de la tarjeta). Solo
 * Genjutsu: copia el movimiento del tramo de la referencia. Acepta cómo lo escribe él («gentjutsu», «motion transfer»).
 */
export function requestedShotModel(text: string): typeof MOTION_TRANSFER | typeof OBJECT_SWAP | null {
  const plain = text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  if (/object\s*swap|replace\s*object|cambio\s+de\s+objeto/.test(plain)) return OBJECT_SWAP;
  if (/\bg[ae]n?t?[sj]?[uo]?tsu\b|genjutsu|motion\s*(transfer|control)/.test(plain)) return MOTION_TRANSFER;
  return null;
}

/** El arranque del prompt de una toma rehecha con Genjutsu: copiar el movimiento, nunca el sitio ni las personas. */
export function genjutsuShotPreamble(durationMs: number): string {
  return `Copy exactly the motion, camera movement and timing of the supplied source video (this shot, ${Math.round(durationMs / 10) / 100} s; any frozen tail only meets the provider minimum). Image [1] is the approved first frame: start exactly from it and keep its place, people, clothes and product in every frame; never the source's place, people or product.`;
}

const NO_SOURCE_TEXT_GENJUTSU = "Do not reproduce any text, captions, emojis or stickers of the source video; only copy its motion. No text overlays, no captions, no music.";
