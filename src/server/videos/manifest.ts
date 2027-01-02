import { withoutReference } from "./reference-state";
import type { ReferencePerson, AutoPersonAvatar } from "@/lib/video-people";
import { isSeedance, SEEDANCE_26, type SeedanceModel, isClipModel, isWan, resolveVideoClipModel, SEEDANCE, type ClipModel } from "@/lib/clip-models";
import type { PhotoInfo, PhotoRole } from "@/server/photos";
import type { Video } from "@/server/videos/videos";

/**
 * Qué referencias acompañan a la imagen inicial y al clip, y en qué orden. El orden lo decide el
 * código, no el modelo: los prompts citan cada referencia por su número («image 3», `@Image3`) y
 * ese número tiene que ser el de la referencia que de verdad se envía.
 *
 * Las fotos de artículo y de embalaje entran en el orden en que se subieron, o en el de la variante
 * elegida. El avatar y el entorno son los elegidos en el vídeo, y solo si la foto sigue existiendo
 * con ese papel; el avatar puede ser también uno de la biblioteca.
 */

export type FrameUse = "start_image" | "contextual_reference";
export const FRAME_USES: readonly FrameUse[] = ["start_image", "contextual_reference"];

export const MAX_ARTICLE_REFS = 4;
export const MAX_PACKAGING_REFS = 2;
/** Fotos del producto funcionando o de su efecto (`funcionamiento`), solo en la imagen inicial. */
export const MAX_WORKING_REFS = 2;
/** Nano Banana 3 admite 14 imágenes por petición (SchichtSeufzer, lote 216, 24/12/2026: «at most 14 items, not 16»). */
export const NANO_BANANA_MAX_REFS = 14;
/** Una menos: la corrección de un tramo añade después el fotograma anterior. */
export const MAX_FRAME_REFS = NANO_BANANA_MAX_REFS - 1;

/**
 * Quita lo que menos aporta hasta que quepa: fotos de solo textura, vistas repetidas del producto o la caja y, al final,
 * los avatares del fondo (el reparto va de delante a atrás). Nunca la composición, la primera foto del producto, su caja,
 * el sitio, lo que puso el dueño ni la primera persona. El orden de lo que queda no cambia.
 */
export function fitImageRefs<T extends Pick<ManifestItem, "role"> & { ownerSelected?: boolean }>(items: T[], max: number): T[] {
  const kept = [...items];
  for (const role of ["pinterest", "funcionamiento", "articulo", "embalaje", "avatar"] as const) {
    while (kept.length > max) {
      const same = kept.filter((item) => item.role === role);
      const last = same.filter((item) => !item.ownerSelected).at(-1);
      if (same.length <= 1 || !last) break;
      kept.splice(kept.lastIndexOf(last), 1);
    }
  }
  return kept;
}

const fitManifest = (items: ManifestItem[]): ManifestItem[] =>
  items.length <= MAX_FRAME_REFS ? items : fitImageRefs(items, MAX_FRAME_REFS).map((item, i) => ({ ...item, index: i + 1, tag: `image ${i + 1}` }));

/**
 * Si `start_image` cuenta como @Image1 al numerar. Supuesto; se confirma en la PUERTA de la
 * Tarea 11. Con `true`, la imagen aprobada es siempre `@Image1`, se use como primer fotograma o
 * como referencia de contexto. Con `false`, cuando el vídeo la usa como primer fotograma va sin
 * etiqueta (`START_IMAGE_TAG`) y las fotos empiezan en `@Image1`.
 */
export const START_IMAGE_IS_IMAGE1 = true;

/** Etiqueta de la imagen aprobada cuando va como primer fotograma y no se numera: el prompt no la cita. */
export const START_IMAGE_TAG = "start_image";

export interface ManifestItem {
  /**
   * El número de la etiqueta (`image 3` → 3, `@Image3` → 3, `@Video1` → 1); empieza en 1. La
   * imagen aprobada sin numerar (`START_IMAGE_TAG`) lleva 0.
   */
  index: number;
  /** Imagen: `"image 1"`…; clip: `"@Video1"`, `"@Image1"`… (o `START_IMAGE_TAG`). */
  tag: string;
  /** Entorno elegido o subido a mano: manda sobre cualquier sugerencia de estilo. */
  ownerSelected?: boolean;
  person?: ReferencePerson;
  backgroundExtras?: ReferencePerson[];
  source:
    | { kind: "functional_frame"; objectKey: string; sourceHash: string }
    | { kind: "reference_frame" }
    | { kind: "reference_video" }
    | { kind: "approved_frame" }
    | { kind: "environment_frame"; jobId: string }
    | { kind: "photo"; photoId: number }
    /** Un avatar de la biblioteca (`biblioteca`, o el que eligió el desglose con `automatico`). */
    | { kind: "avatar"; avatarId: number }
    /** Con `automatico`, el sitio del avatar que aún no está elegido (o no encontró ninguno). */
    | { kind: "avatar_pending" }
    /** Una foto de Pinterest guardada (por su huella), como referencia de entorno y realismo. */
    | { kind: "pinterest"; sha256: string }
    /** Una referencia subida a mano en la tarjeta o el vídeo (ropa u otra), por su huella. */
    | { kind: "manual"; sha256: string; refRole: string };
  role: "composicion" | "video_referencia" | "imagen_aprobada" | "pinterest" | "referencia" | PhotoRole;
}

/**
 * Lo que necesita el manifiesto además del vídeo: las fotos del producto, la variante elegida (sus
 * fotos de artículo en orden y su embalaje) y el avatar de la biblioteca que toca (`library`), o
 * su sitio vacío con «Automático» (`pending`); `null` en los demás modos.
 */
export interface ManifestRefs {
  people?: ReferencePerson[];
  autoAvatars?: AutoPersonAvatar[];
  importedOpening?: boolean;
  photos: PhotoInfo[];
  variant: { articlePhotoIds: number[]; packagingPhotoId: number | null } | null;
  /**
   * La variante que de verdad va en la imagen y el clip: la elegida o, sin elegir, la que lleva la
   * imagen inicial aprobada (o la primera del producto). `null` si el producto no tiene variantes.
   */
  variantId?: number | null;
  avatar: { kind: "library"; avatarId: number } | { kind: "pending" } | null;
  /**
   * Las fotos de Pinterest listas para la imagen inicial (huellas, en orden). Regla fija del dueño:
   * van siempre, salvo que el vídeo lleve una foto de entorno puesta a mano.
   */
  pinterest?: string[];
  manualEnvironmentRefs?: string[];
  clipSetting?: boolean;
  /**
   * Con sala del banco: el producto no se ve en esta toma (aún envuelto, fuera de plano). Como en
   * el método aprobado, entonces no se adjuntan sus fotos ni su caja.
   */
  productHidden?: boolean;
  /** Con el método aprobado: la caja no se ve en esta toma (entonces no se adjunta). */
  packagingHidden?: boolean;
  /** El prompt con la sala está escrito con el método aprobado: entonces va su orden de adjuntos. */
  approvedMethod?: boolean;
  /** Referencias subidas a mano que van aparte de la sala y del realismo (ropa, otra), en orden. */
  manualExtras?: Array<{ sha256: string; role: string }>;
}

/**
 * Orden de Emmanuel (29/11/2026, vídeo 111 de EisWerk, lote 15): para generar solo van la variante
 * y la caja de esa misma variante, nunca fotos de otras variantes. Sin variante elegida en la
 * tarjeta, UNA sola: la que llevó la imagen inicial aprobada (`approvedVariantId`, apuntada en su
 * petición) o, antes de tener imagen (o si esa ya no existe), la primera del producto. Así la imagen
 * y el clip usan siempre la misma. `null` si el producto no tiene variantes (fotos de siempre).
 */
export function implicitVariant<T extends { id: number }>(variants: T[], approvedVariantId: number | null | undefined): T | null {
  return variants.find((variant) => variant.id === approvedVariantId) ?? variants[0] ?? null;
}

/**
 * Orden de Emmanuel (05/12/2026, HaarZauber lote 41: sin variante elegida salía el rizador blanco, la primera
 * variante, y tenía que salir el rosa, el de la foto principal): sin variante elegida manda el producto
 * principal, es decir, las fotos de artículo que no son de ninguna variante, con la primera caja. Solo si el
 * producto no tiene foto principal (todas sus fotos de artículo son de variantes) se usa `implicitVariant`.
 * La variante de una imagen ya aprobada se conserva para que imagen y clip coincidan. `id` 0 = producto principal.
 */
export function defaultVariant<T extends { id: number; articlePhotoIds: number[]; packagingPhotoId: number | null }>(
  variants: T[], photos: Array<{ id: number; role: string }>, approvedVariantId: number | null | undefined,
): T | { id: 0; name: string; articlePhotoIds: number[]; packagingPhotoId: number | null } | null {
  const approved = variants.find((variant) => variant.id === approvedVariantId);
  if (approved || variants.length === 0) return approved ?? null;
  const taken = new Set(variants.flatMap((variant) => variant.articlePhotoIds));
  const base = photos.filter((photo) => photo.role === "articulo" && !taken.has(photo.id)).map((photo) => photo.id);
  if (base.length === 0) return implicitVariant(variants, approvedVariantId);
  return { id: 0, name: "principal", articlePhotoIds: base.slice(0, 4), packagingPhotoId: photos.find((photo) => photo.role === "embalaje")?.id ?? null };
}

/** Solo fotos (sin variante ni avatar de la biblioteca) o todo. */
const refsOf = (refs: ManifestRefs | PhotoInfo[]): ManifestRefs => (Array.isArray(refs) ? { photos: refs, variant: null, avatar: null } : refs);

type Ref = { person?: ReferencePerson; source: ManifestItem["source"]; role: ManifestItem["role"] };

function chosen(photos: PhotoInfo[], photoId: number | null, role: PhotoRole): Ref[] {
  const photo = photoId === null ? undefined : photos.find((p) => p.id === photoId && p.role === role);
  return photo ? [{ source: { kind: "photo", photoId: photo.id }, role }] : [];
}

function firstOf(photos: PhotoInfo[], role: PhotoRole, max: number): Ref[] {
  return photos
    .filter((p) => p.role === role)
    .slice(0, max)
    .map((p): Ref => ({ source: { kind: "photo", photoId: p.id }, role }));
}

/** Las fotos de la variante que siguen existiendo, en su orden, con el papel del hueco que ocupan. */
function ofVariant(photos: PhotoInfo[], ids: number[], role: PhotoRole, max: number): Ref[] {
  const existing = new Set(photos.map((p) => p.id));
  return ids
    .filter((id) => existing.has(id))
    .slice(0, max)
    .map((photoId): Ref => ({ source: { kind: "photo", photoId }, role }));
}

function avatarRefs(video: Video, refs: ManifestRefs, clip = false): Ref[] {
  if (refs.people?.length && refs.autoAvatars?.length) {
    const ownerOpening = video.avatarMode === "elegido" && !(clip && refs.importedOpening)
      ? chosen(refs.photos, video.avatarPhotoId, "avatar").map((ref) => ({ ...ref, person: refs.people!.find((p) => p.opening) })) : [];
    return [...ownerOpening, ...refs.autoAvatars.flatMap((assignment): Ref[] => {
      const person = refs.people!.find((p) => p.id === assignment.personId);
      if (!person || (!clip && !person.opening) || (clip && refs.importedOpening && person.opening)) return [];
      return [{ source: { kind: "avatar", avatarId: assignment.avatarId }, role: "avatar", person }];
    })];
  }
  if (clip && refs.importedOpening) return [];
  if (video.avatarMode === "elegido") return chosen(refs.photos, video.avatarPhotoId, "avatar");
  if (video.avatarMode !== "biblioteca" && video.avatarMode !== "automatico") return [];
  if (refs.avatar?.kind === "library") return [{ source: { kind: "avatar", avatarId: refs.avatar.avatarId }, role: "avatar" }];
  // Con «Automático» el sitio existe siempre (los prompts ya lo citan); con «biblioteca» sin avatar, no.
  return video.avatarMode === "automatico" ? [{ source: { kind: "avatar_pending" }, role: "avatar" }] : [];
}

/**
 * Avatar (con `elegido`, la foto; con `biblioteca` o `automatico`, el de la biblioteca; con «sin
 * sustitución» las personas salen de la referencia y con «nadie» no hay), artículo (≤ 4) y
 * embalaje (≤ 2). Con variante, solo sus fotos: las de artículo en su orden y su embalaje.
 */
function productRefs(video: Video, refs: ManifestRefs, clip = false): Ref[] {
  const { photos, variant } = refs;
  return [
    ...avatarRefs(video, refs, clip),
    ...(variant ? ofVariant(photos, variant.articlePhotoIds, "articulo", MAX_ARTICLE_REFS) : firstOf(photos, "articulo", MAX_ARTICLE_REFS)),
    ...(variant
      ? ofVariant(photos, variant.packagingPhotoId === null ? [] : [variant.packagingPhotoId], "embalaje", MAX_PACKAGING_REFS)
      : firstOf(photos, "embalaje", MAX_PACKAGING_REFS)),
  ];
}

/**
 * 1 = primer fotograma de la referencia (composición); después avatar (si hay), artículo (≤ 4),
 * embalaje (≤ 2), entorno puesto a mano (si hay) y, si no lo hay, las fotos de Pinterest (al final:
 * así no cambian los números que ya cita el prompt del desglose).
 */
export function imageManifest(video: Video, input: ManifestRefs | PhotoInfo[]): ManifestItem[] {
  return capImageMedia(buildImageManifest(video, input));
}

/** Higgsfield acepta como mucho 20 medios por petición, también en la imagen inicial. */
export const MAX_IMAGE_MEDIA = 20;

/**
 * Lote 118 de RollSchick, vídeo 440 (13/12/2026): varias personas, artículo, caja y Pinterest sumaron 21 y Higgsfield
 * rechazó la imagen («Too many media references: got 21, at most 20»). Sobran primero las últimas fotos de Pinterest
 * (las que no eligió el dueño); como van al final, los números que cita el prompt no cambian.
 */
export function capImageMedia(items: ManifestItem[]): ManifestItem[] {
  const out = [...items];
  // Solo por el final y nunca la primera foto de Pinterest (la sala): así ningún número cambia.
  while (out.length > MAX_IMAGE_MEDIA) {
    const last = out[out.length - 1];
    const firstPin = out.findIndex((item) => item.source.kind === "pinterest");
    if (last.source.kind !== "pinterest" || last.ownerSelected || firstPin === out.length - 1) break;
    out.pop();
  }
  return out.slice(0, MAX_IMAGE_MEDIA);
}

function buildImageManifest(video: Video, input: ManifestRefs | PhotoInfo[]): ManifestItem[] {
  const refs = refsOf(input);
  const environment = chosen(refs.photos, video.environmentPhotoId, "entorno");
  const bank = environment.length === 0 ? (refs.pinterest ?? []) : [];
  if (bank.length > 0 && refs.approvedMethod) return fitManifest(markOwner(withoutReference(video) ? withoutComposition(codexOrder(video, refs, bank)) : codexOrder(video, refs, bank), refs));
  const working = firstOf(refs.photos, "funcionamiento", MAX_WORKING_REFS);
  const all = [...productRefs(video, refs), ...working, ...environment];
  const items: ManifestItem[] = [
    { index: 1, tag: "image 1", source: { kind: "reference_frame" }, role: "composicion" },
    ...all.map((ref, i): ManifestItem => ({ index: i + 2, tag: `image ${i + 2}`, source: ref.source, role: ref.role, ...(ref.person ? { person: ref.person } : {}) })),
  ];
  // Con una referencia de entorno puesta a mano no va Pinterest (excepción del dueño).
  if (environment.length === 0) {
    for (const sha256 of refs.pinterest ?? []) {
      const index = items.length + 1;
      items.push({ index, tag: `image ${index}`, source: { kind: "pinterest", sha256 }, role: "pinterest" });
    }
  }
  return fitManifest(markOwner(withoutReference(video) ? withoutComposition(items) : items, refs));
}

function withoutComposition(items: ManifestItem[]): ManifestItem[] {
  return items.filter((item) => item.source.kind !== "reference_frame")
    .map((item, i) => ({ ...item, index: i + 1, tag: `image ${i + 1}` }));
}

/** Marca la procedencia manual sin cambiar la numeración del método aprobado. */
function markOwner(items: ManifestItem[], refs: ManifestRefs): ManifestItem[] {
  return items.map((item) => item.role === "entorno" ||
    (item.source.kind === "pinterest" && refs.manualEnvironmentRefs?.includes(item.source.sha256))
    ? { ...item, ownerSelected: true } : item);
}

/**
 * Con sala del banco, el orden del método aprobado del sistema anterior: 1 composición, después
 * el producto y su caja solo si se ven en la toma, la sala, el avatar y, al final, la foto de
 * realismo (la segunda del banco).
 */
function codexOrder(video: Video, refs: ManifestRefs, bank: string[]): ManifestItem[] {
  // La caja va aparte del artículo: una toma con cajas cerradas (sin el artículo a la vista) lleva igualmente la
  // caja real (PlusterMaler, vídeo 4 del lote 39, 03/12/2026: el artículo oculto quitaba también la caja y salían
  // cajas inventadas).
  const product = [
    ...(refs.productHidden
      ? []
      : [
          ...(refs.variant ? ofVariant(refs.photos, refs.variant.articlePhotoIds, "articulo", MAX_ARTICLE_REFS) : firstOf(refs.photos, "articulo", MAX_ARTICLE_REFS)),
          ...firstOf(refs.photos, "funcionamiento", MAX_WORKING_REFS),
        ]),
    ...(refs.packagingHidden
      ? []
      : refs.variant
        ? ofVariant(refs.photos, refs.variant.packagingPhotoId === null ? [] : [refs.variant.packagingPhotoId], "embalaje", MAX_PACKAGING_REFS)
        : firstOf(refs.photos, "embalaje", MAX_PACKAGING_REFS)),
  ];
  const pin = (sha256: string): Ref => ({ source: { kind: "pinterest", sha256 }, role: "pinterest" });
  const extras = (refs.manualExtras ?? []).map((ref): Ref => ({ source: { kind: "manual", sha256: ref.sha256, refRole: ref.role }, role: "referencia" }));
  const ordered: Ref[] = [...product, pin(bank[0]), ...avatarRefs(video, refs), ...extras, ...bank.slice(1).map(pin)];
  return [
    { index: 1, tag: "image 1", source: { kind: "reference_frame" }, role: "composicion" },
    ...ordered.map((ref, i): ManifestItem => ({ index: i + 2, tag: `image ${i + 2}`, source: ref.source, role: ref.role, ...(ref.person ? { person: ref.person } : {}) })),
  ];
}

/** Etiqueta del vídeo fuente en el manifiesto de Genjutsu y Wan (los prompts de Codex dicen «the source video»). */
export const SOURCE_VIDEO_TAG = "source video";

/** Etiqueta de la imagen N en Genjutsu y Wan, como en los prompts de Codex: `image [N]`. */
export const genjutsuImageTag = (index: number) => `image [${index}]`;

/** ¿Es un manifiesto de Genjutsu o Wan (vídeo fuente + `image [N]`)? */
export const isSourceVideoManifest = (manifest: ManifestItem[]) => manifest.some((item) => item.tag === SOURCE_VIDEO_TAG || item.tag.startsWith("image ["));

/**
 * @Video1 = referencia; @Image1 = imagen aprobada; después avatar (si hay), artículo (≤ 4),
 * embalaje (≤ 2). El entorno no va aparte: ya está en la imagen aprobada. Si el primer fotograma
 * no cuenta al numerar (`startImageIsImage1 = false`, solo con `frameUse = "start_image"`), la
 * imagen aprobada va sin número y las fotos empiezan en `@Image1`.
 *
 * Con Genjutsu o Wan 3.0 Prime (`model`; por defecto el que resuelve el vídeo) va el manifiesto
 * de Codex (`genjutsuClipManifest`).
 */
export function clipManifest(
  video: Video,
  input: ManifestRefs | PhotoInfo[],
  startImageIsImage1: boolean = START_IMAGE_IS_IMAGE1,
  model: ClipModel = resolveVideoClipModel(video),
): ManifestItem[] {
  const refs = refsOf(input);
  if (!isSeedance(model) && isClipModel(model)) return genjutsuClipManifest(video, refs, model);
  const numbered = startImageIsImage1 || video.frameUse !== "start_image";
  const first = numbered ? 2 : 1;
  return [
    ...(withoutReference(video) ? [] : [{ index: 1, tag: "@Video1", source: { kind: "reference_video" as const }, role: "video_referencia" as const }]),
    numbered
      ? { index: 1, tag: "@Image1", source: { kind: "approved_frame" }, role: "imagen_aprobada" }
      : { index: 0, tag: START_IMAGE_TAG, source: { kind: "approved_frame" }, role: "imagen_aprobada" },
    ...productRefs(video, refs, true).map((ref, i): ManifestItem => ({ index: i + first, tag: `@Image${i + first}`, source: ref.source, role: ref.role, ...(ref.person ? { person: ref.person } : {}) })),
  ];
}

export const MAIN_PEOPLE_KEY = "clip:personas-principales";
export class ClipPeopleCapacityError extends Error {
  constructor(public readonly capacity: number) {
    super(`Wan no admite todas las personas con el producto. ¿Wan con las ${capacity} principales o Genjutsu con todas?`);
  }
}

/** Máximo de imágenes de referencia que admite cada modelo (catálogo de Higgsfield, 23/11/2026). */
export const MAX_IMAGE_REFS: Record<ClipModel, number> = {
  // Catálogo MCP contrastado en docs/research_notes/Superpoderes marketing y vídeo/seedance_fidelidad_y_superpoderes_video.md, A2.
  // Higgsfield acepta como mucho 20 medios por petición, contando el vídeo de referencia (ReifenGlanz 22, 05/12/2026:
  // «Too many media references: got 31, at most 20»).
  [SEEDANCE]: 19,
  // Catálogo del 21/12/2026, incluida la imagen inicial.
  [SEEDANCE_26]: 30,
  hf_mult_motion_control: 49,
  hf_mult_replace_object: 30,
  wan3_0_prime: 10,
  // Happy Wan admite 50 imágenes, pero el tope de 20 medios por petición sigue valiendo.
  happy_wan_prime: 19,
  // Muse Video 2.0: hasta 20 imágenes; con el vídeo de referencia, 19 para no pasar de 20 medios.
  muse_video_2_0: 19,
};

/**
 * Genjutsu y Wan 3.0 Prime, como los enviaba Codex (`genjutsu.parametros`): el vídeo fuente entero
 * y, como imágenes, `image [1]` = la imagen inicial aprobada (el frame de apertura es obligatorio,
 * orden del 29/09/2026), después avatar, artículo (≤ 4) y embalaje (≤ 2), que se adjuntan aunque
 * solo se vean más tarde (orden del 29/10/2026). En Object Swap y Wan, al final, el entorno nuevo:
 * la foto de entorno puesta a mano o, si no hay, la sala del banco de referencias (la misma que
 * llevó la imagen inicial); su papel lo añade la aplicación al prompt (`clipPromptFor`).
 */
function genjutsuClipManifest(video: Video, refs: ManifestRefs, model: Exclude<ClipModel, SeedanceModel>): ManifestItem[] {
  const environment = chosen(refs.photos, video.environmentPhotoId, "entorno");
  const room: Ref[] =
    refs.clipSetting === false || (refs.clipSetting === undefined && model === "hf_mult_motion_control")
      ? []
      : environment.length > 0
        ? environment
        : (refs.pinterest ?? []).slice(0, refs.clipSetting ? undefined : 1).map((sha256): Ref => ({ source: { kind: "pinterest", sha256 }, role: "pinterest" }));
  const frame: Ref = { source: { kind: "approved_frame" }, role: "imagen_aprobada" };
  const avatars = avatarRefs(video, refs, true);
  const products = productRefs(video, refs, true).filter(ref => ref.role !== "avatar");
  const capacity = MAX_IMAGE_REFS[model] - 2; // apertura + una foto obligatoria del artículo
  const overflow = isWan(model) && avatars.length > capacity;
  const answer = video.ownerAnswers?.find(a => a.key === MAIN_PEOPLE_KEY)?.answer;
  let images: Ref[];
  let extras: ReferencePerson[] = [];
  if (overflow) {
    if (!answer || !(answer === "si" || /^[1-9]\d*$/.test(answer))) throw new ClipPeopleCapacityError(capacity);
    const article = products.find(ref => ref.role === "articulo");
    if (!article) throw new Error("Falta la foto del artículo; el producto debe aparecer siempre.");
    const ordered = avatars.map((ref, index) => ({ ref, index })).sort((a, b) =>
      Number(Boolean(b.ref.person?.opening)) - Number(Boolean(a.ref.person?.opening)) ||
      Math.min(...(a.ref.person?.appearances.map(x => x.startS) ?? [Infinity])) - Math.min(...(b.ref.person?.appearances.map(x => x.startS) ?? [Infinity])) || a.index - b.index);
    const count = Math.min(capacity, answer === "si" ? capacity : Number(answer));
    const selected = ordered.slice(0, count).map(x => x.ref);
    extras = ordered.slice(count).flatMap(x => x.ref.person ? [x.ref.person] : []);
    images = [frame, ...selected, article, ...products.filter(ref => ref !== article), ...room].slice(0, MAX_IMAGE_REFS[model]);
  } else {
    if (avatars.length + 1 > MAX_IMAGE_REFS[model]) throw new Error("El modelo no admite todas las personas de la referencia; no se pueden omitir avatares.");
    images = [frame, ...productRefs(video, refs, true), ...room].slice(0, MAX_IMAGE_REFS[model]);
  }
  return markOwner([
    ...(withoutReference(video) ? [] : [{ index: 1, tag: SOURCE_VIDEO_TAG, source: { kind: "reference_video" as const }, role: "video_referencia" as const }]),
    ...images.map((ref, i): ManifestItem => ({ index: i + 1, tag: genjutsuImageTag(i + 1), source: ref.source, role: ref.role, ...(ref.person ? { person: ref.person } : {}), ...(i === 0 && extras.length ? { backgroundExtras: extras } : {}) })),
  ], refs);
}

/** ¿El prompt cita `image [N]` (también «image N» o «Image [N]»)? */
const cites = (prompt: string, index: number) => new RegExp(`(?<![\\p{L}\\p{N}_])image\\s*\\[?\\s*${index}\\s*\\]?(?!\\d)`, "iu").test(prompt);

/**
 * La frase de Codex (`genjutsu.prompt_estandar`) que explica una imagen adjunta: la apertura
 * aprobada, la identidad, el artículo, la caja o el entorno nuevo.
 */
function roleSentence(item: ManifestItem): string | null {
  const tag = item.tag;
  switch (item.role) {
    case "imagen_aprobada":
      return `Use ${tag} as the exact human-approved clean opening frame, preserving its hand placement, camera angle, lighting and scene.`;
    case "avatar":
      if (item.person) return `Use ${tag} only as the identity of person ${item.person.id} (${item.person.notes}) during ${item.person.appearances.map((a) => `${a.startS}s to ${a.endS}s${a.shot ? `, shot ${a.shot}` : ""}`).join("; ")}. ${item.person.opening ? "This person appears in the opening." : "This person enters later; do not add them to the opening."} Keep every person's face distinct from every other person; preserve each source shot's action, location, camera and timing. Never apply this identity to other people.`;
      return `Replace the main person with the person in ${tag}, using that portrait only for identity; preserve the original action and camera framing.`;
    case "articulo":
      return `Replace every visible instance of the unboxed physical product with ${tag}, preserving realistic size relative to the hands and surroundings.`;
    case "embalaje":
      return `Replace every visible instance of the closed retail packaging with ${tag}, preserving realistic size relative to the hands and surroundings.`;
    case "entorno":
    case "pinterest":
      return `Replace every original location with the real environment in ${tag}. Preserve the SOURCE camera angle, subject scale and action, adapting this environment rather than copying its photographic framing.`;
    default:
      return null;
  }
}

/**
 * El prompt que se envía con Genjutsu y Wan: el del vídeo y, para cada imagen adjunta que no cita,
 * la frase de Codex con su papel (como `prompt_estandar`). Así toda imagen que se adjunta va
 * citada y explicada aunque el desglose se haya dejado una (p. ej. la caja) o aún no la conociera
 * (el entorno nuevo se elige después): un olvido del prompt nunca para el vídeo ni el lote. Con
 * Seedance, se completan los avatares del reparto que faltan con sus tiempos.
 */
export function clipPromptFor(prompt: string, manifest: ManifestItem[], setting = false): string {
  if (!isSourceVideoManifest(manifest)) {
    const missing = manifest.filter((item) => item.role === "avatar" && item.person &&
      !new RegExp(`@Image${item.index}\\b`, "i").test(prompt));
    return prompt + missing.map((item) => {
      const person = item.person!;
      return ` ${item.tag} is the identity of ${person.id} (the person at this source position: ${person.notes}), who appears from ${person.appearances.map((a) => `${a.startS}s to ${a.endS}s`).join(", ")}: face, hair and identity only from ${item.tag}; never from @Image1.${person.hardRequirements?.length ? ` Mandatory visible requirements: ${person.hardRequirements.join("; ")}.` : ""}${person.wardrobe?.length ? ` Dress and present this person exactly as: ${person.wardrobe.join("; ")}.` : ""}${ROLE_CLOTHES}`;
    }).join("");
  }
  // Un desglose que citó al estilo de Seedance: misma numeración de imágenes (la aprobada es la 1).
  prompt = prompt.replace(/@\s*Video\s*1\b/gi, "the source video").replace(/@\s*Image\s*(\d+)/gi, "image [$1]");
  const missing = manifest
    .filter((item) => item.tag !== SOURCE_VIDEO_TAG && (item.person || !cites(prompt, item.index)))
    .map((item) => setting && item.role === "imagen_aprobada" ? `Use ${item.tag} only for the person, product, outfit and look.` : setting && (item.role === "entorno" || item.role === "pinterest") ? null : roleSentence(item))
    .filter((sentence): sentence is string => sentence !== null);
  // Regla fija (lote 6, 24/11/2026): la caja que se ve, también al abrirla, es la impresa de la
  // variante; Motion Transfer si no copia la caja lisa de la fuente.
  const box = manifest.find((item) => item.role === "embalaje");
  if (box) missing.push(`Every box that appears, including while it is being opened, is the exact printed retail box of ${box.tag}: its printed design is visible on all outer walls and flaps; never a plain unprinted carton.`);
  if (missing.length === 0) return prompt;
  // Antes del cierre de textos de Codex («No text overlays, no captions.»), si lo lleva.
  const text = prompt.trim();
  const closing = /\s*No text overlays, no captions\.?\s*$/i;
  const match = closing.exec(text);
  return match ? `${text.slice(0, match.index)} ${missing.join(" ")} ${match[0].trim()}` : `${text} ${missing.join(" ")}`;
}

/** Translate analysis-time numbers to the actual attachment order after assigning the cast. */
/**
 * Un prompt de clip escrito para Genjutsu («source video», «image [N]») pasado a las etiquetas de Seedance («@Video1»,
 * «@ImageN»), con la misma numeración (la imagen aprobada es la 1 en los dos). Pasa cuando el desglose recorta la
 * réplica por debajo del mínimo de Motion Transfer (3 s) y el clip se hace con Seedance (lote 20, vídeo 167: réplica
 * de 2,683 s; la comprobación de Seedance pedía «@Video1» y el vídeo se quedaba parado). Un prompt que ya usa las
 * etiquetas de Seedance se deja tal cual.
 */
export function genjutsuToSeedanceTags(prompt: string): string {
  if (/@\s*(Video|Image)\s*\d/i.test(prompt)) return prompt;
  return prompt
    .replace(/\b(the|The)\s+source video\b/g, "@Video1")
    .replace(/\bsource video\b/gi, "@Video1")
    .replace(/\bimage\s*\[\s*(\d+)\s*\]/gi, "@Image$1");
}

export function remapPeopleReferences(prompt: string, before: ManifestItem[], after: ManifestItem[], importedOpening = false): string {
  return prompt.replace(/(?:@Image\s*(\d+)|image\s*\[?\s*(\d+)\s*\]?)/gi, (text, at: string, plain: string) => {
    const old = before.find((m) => m.role !== "video_referencia" && m.index === Number(at ?? plain));
    if (!old) return text;
    const ordinal = before.filter((m) => m.role === old.role).indexOf(old);
    const replacement = (importedOpening && old.role === "avatar" ? after.find((m) => m.role === "imagen_aprobada") : undefined) ?? after.filter((m) => m.role === old.role).sort((a, b) => old.role === "avatar" ? Number(!!b.person?.opening) - Number(!!a.person?.opening) : 0)[ordinal] ??
      (old.role === "avatar" ? after.find((m) => m.role === "imagen_aprobada" || m.role === "composicion") : undefined);
    return replacement?.tag ?? text;
  });
}

/** La ropa de cada persona encaja con su papel y su sitio, nunca el equipo de la foto del avatar (MuffelGrün vídeo 7, 07/12/2026). */
export const ROLE_CLOTHES = " Clothing fits this person's role and place in the scene (office clothes in an office, for example); never carry over a helmet, cycling or sports gear, a uniform or a costume from the avatar photo unless this role needs it.";

/** La frase de una persona del reparto: su avatar, su sitio en la referencia, sus requisitos y su ropa (solo la de la tarjeta). */
export function personSentence(person: ReferencePerson, tag: string | null): string {
  if (tag === null) return `${person.id}: no portrait attached; the person at this source position/role: ${person.notes} (source notes locate the person only) is a different ordinary adult${person.gender === "mujer" ? " woman" : person.gender === "hombre" ? " man" : ""} of about ${person.approxAge}, typical of the video's target country, with an own face unlike image 1 and unlike every attached portrait.${person.hardRequirements?.length ? ` Mandatory visible requirements: ${person.hardRequirements.join("; ")}.` : ""}${person.wardrobe?.length ? ` Dress and present this person exactly as: ${person.wardrobe.join("; ")}.` : ""}${ROLE_CLOTHES}`;
  return `${person.id}: ${tag}; replace the person at this source position/role: ${person.notes} (source notes locate the person only; do not copy the described appearance). Face, hair and identity come exclusively from ${tag}, never from image 1.${person.hardRequirements?.length ? ` Mandatory visible requirements: ${person.hardRequirements.join("; ")}.` : ""}${person.wardrobe?.length ? ` Dress and present this person exactly as: ${person.wardrobe.join("; ")}.` : ""}${ROLE_CLOTHES}`;
}

/** El avatar de cada persona de la apertura en el manifiesto (sin él, error: nunca se copia la cara de la referencia). */
export function openingCastTag(manifest: ManifestItem[], person: ReferencePerson): string | null {
  // El avatar elegido en la tarjeta vale para la persona principal: una foto subida o uno de la biblioteca
  // (vídeo 173, lote 23, 30/11/2026: elegido de la biblioteca y el lote fallaba cada minuto sin decir nada).
  const item = manifest.find((m) => m.person?.id === person.id) ?? manifest.find((m) => m.role === "avatar" && !m.person && (m.source.kind === "photo" || m.source.kind === "avatar"));
  // Con la petición llena (más gente que fotos caben) los del fondo van sin retrato, descritos en el texto.
  if (!item && manifest.length >= MAX_FRAME_REFS && manifest.some((m) => m.role === "avatar" && m.person)) return null;
  if (!item) throw new Error(`Falta un avatar real para la persona ${person.id}; no se copia la cara de la referencia.`);
  return item.tag;
}

/**
 * El reparto de la apertura. Ya no lleva «this identity assignment overrides any earlier instruction»:
 * el prompt se resuelve contra el manifiesto y lo incompatible se quita antes (`frame-manifest.ts`).
 */
export function openingPeoplePrompt(manifest: ManifestItem[], people: ReferencePerson[] = []): string {
  if (!people.length) return "";
  const opening = people.filter((p) => p.opening);
  return ` Opening cast: ${opening.length ? opening.map((p) => personSentence(p, openingCastTag(manifest, p))).join(" ") : "no people."} Only these people appear in the initial image; do not include later entrants. Keep their faces distinct. From image 1 keep ONLY composition, framing, pose and action. No face, hair or identity from the reference image 1 may appear. Never invent a face or use people from background photos.`;
}

export function importedPeoplePrompt(people: ReferencePerson[] = []): string {
  return ` The approved opening image is the authority for ALL opening people's identities: preserve their exact faces, never replace them with a library avatar or a later entrant. ${people.filter((p) => p.opening).map((p) => `Person ${p.id} keeps the identity from image [1] during ${p.appearances.map((a) => `${a.startS}s to ${a.endS}s`).join(", ")}.`).join(" ")} Keep each person's source action and location in every shot. This identity schedule overrides any earlier blanket identity instruction.`;
}
