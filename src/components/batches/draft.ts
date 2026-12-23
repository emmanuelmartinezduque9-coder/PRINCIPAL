import { mercadoDe } from "@/lib/mercados";
import { porTomas } from "@/lib/video-por-tomas";
import type { ConceptVersion } from "@/server/concept-library/catalog";
import { ADAPTATION_OPERATIONS, type AdaptationOperation } from "@/lib/adaptation-summary";
import { DEFAULT_CLIP_MODEL_CHOICE, resolveVideoClipModel, isClipModelChoice, type ClipModelChoice } from "@/lib/clip-models";
import type { SongJson } from "@/components/songs/labels";
import { DEFAULT_HOOK_SECONDS as DEFAULT_HOOK, MAX_HOOK_SECONDS, MIN_HOOK_SECONDS } from "@/components/videos/brief-labels";
import type { VideoKind } from "@/server/videos/brief";
import { isReferenceImage, MAX_REFERENCE_IMAGES, type ReferenceImage } from "@/lib/reference-images";

/**
 * Borrador de «Nuevo lote». Vive en memoria en el diseño de la aplicación (con los archivos
 * soltados) y, sin los archivos, en `localStorage`: tras recargar, las tarjetas de archivo piden
 * que se vuelva a arrastrar el mismo archivo. Aquí solo la lógica pura (probada en
 * `tests/batch-draft.test.ts`).
 */

const KINDS: readonly string[] = ["replicar", "adaptacion_concepto", "desde_cero", "adaptar_referencia", "solo_gancho"];

/** Como `AvatarChoice`: id de foto, `bib-<id>` (biblioteca), «automatico», «nadie» o «sin_sustitucion». */
export type DraftAvatar = number | "nadie" | "sin_sustitucion" | "automatico" | `bib-${number}`;

/**
 * De dónde sale la referencia: un archivo soltado, un enlace que trae el Mac, o un archivo que se
 * soltó antes de recargar y hay que volver a arrastrar (`missing`, con su nombre y tamaño).
 */
export type Source =
  | { type: "library"; snapshot: ConceptVersion; scope: "solo_gancho" | "completo" }
  | { type: "scratch" }
  | { type: "file"; file: File; preview: string }
  | { type: "link"; url: string }
  | { type: "missing"; name: string; size: number }
  /** «Regenerar un vídeo»: un vídeo anterior del producto cuya referencia preparada se reutiliza. */
  | { type: "video"; playable?: boolean; videoId: number; title: string; version: string }
  /** Adaptación: selección aprobada de cualquier cuenta propia; el hash impide cambiar el origen al enviar. */
  | { type: "adaptation"; videoId: number; title: string; version: string; productId: number; variantId: number | null; account: string; tramos: string[]; shots?: string[]; snapshotSha256: string; sourceSongId: number | null; mechanics?: { atencion?: string; expectativa?: string; ordenImprescindible?: string | string[] } | null };

export interface Row {
  environmentPhotoId?: number | null;
  clipResolution?: string;
  frameCount?: number | null;
  editMainText?: string | null;
  editCtaText?: string | null;
  key: string;
  source: Source;
  /** Referencia conservada al probar un gancho de biblioteca; permite volver sin perderla. */
  referenceSource?: Exclude<Source, { type: "library" }>;
  /** `null`: el avatar habitual del producto. */
  avatar: DraftAvatar | null;
  /** La variante del producto; `null`: las fotos de siempre. */
  variant: number | null;
  kind: VideoKind;
  /** «Qué adaptación quieres» (solo con adaptación). */
  adaptation: string;
  /** Vacío: operación deducida del producto y variante de destino. */
  adaptationOperation?: AdaptationOperation;
  /** Duración solo con «Solo gancho»; cuerpos en orden con «Solo gancho» o «Adaptación». */
  hookSeconds: number;
  bodies: number[];
  bodyClipTrims?: Record<string, { fromS: number; toS: number }>;
  /** «Cambios específicos». */
  note: string;
  /** «Edición de referencia»: un vídeo cuyo estilo de edición se copia (vacío: ninguno). */
  editReference: string;
  /** «Música»: una canción de la biblioteca o `null` (audio original). */
  song: SongJson | null;
  /** «Sin canción», elegida en un vídeo por tomas. */
  noSong?: boolean;
  /** Conserva por id la canción del origen salvo elección explícita de otra. */
  preserveSourceSong?: boolean;
  /** Cómo se genera la réplica; `auto`: la del grupo (o «Automático»). */
  seedanceConfirmed?: boolean;
  clipModel: ClipModelChoice;
  /** Solo true si se tocó el selector; el valor mostrado no es una elección. */
  clipModelExplicit?: boolean;
  /** Imágenes de referencia subidas a mano (huella + papel); vacío: las del grupo. */
  refs?: ReferenceImage[];
  /** «Traducción» (29/11/2026): el diálogo en el idioma del producto. Sin tocar, lo que toca a su modelo (`translationOn`). */
  dubDialogue?: boolean;
  /** País de la «Traducción»; sin elegir, el del producto. */
  targetCountry?: string;
  /** «Más opciones» abierto. */
  open: boolean;
  error: string | null;
}

/** Un producto del lote con sus «Indicaciones» y sus vídeos. */
export interface Group {
  clipModelExplicit?: boolean;
  key: string;
  productId: number | null;
  notes: string;
  /** «Tipo» del grupo: el que reciben las tarjetas nuevas (cada una lo puede cambiar después). */
  kind: VideoKind;
  /** Con «Solo gancho», la duración que reciben las tarjetas nuevas. */
  hookSeconds: number;
  /** La variante que reciben las tarjetas nuevas (`null`: las fotos de siempre). */
  variant: number | null;
  /** «Edición de referencia» del grupo: la de cada tarjeta que no tenga la suya (vacío: ninguna). */
  editReference: string;
  /** Cómo se genera la réplica en el grupo: la de cada tarjeta en «Automático». */
  clipModel: ClipModelChoice;
  /** Imágenes de referencia del grupo: las de cada tarjeta que no tenga las suyas. */
  refs?: ReferenceImage[];
  rows: Row[];
}

export interface Draft {
  frameCount?: number;
  name: string;
  autoAnalyze: boolean;
  groups: Group[];
  /** El lote ya creado si «Crear y subir» se quedó a medias (se sigue con «Añadir y subir»). */
  batchId: number | null;
  /** «Traducción» de todo el lote: la reciben todas las tarjetas (y las nuevas). Apagada por defecto. */
  dubDialogue?: boolean;
  /** País de la «Traducción» de todo el lote: lo reciben todas las tarjetas (y las nuevas). */
  targetCountry?: string;
}

export const DRAFT_STORAGE_KEY = "principal:borrador-lote";

let counter = 0;
/** Claves únicas también frente a las que vuelven de `localStorage`. */
export const nextKey = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${++counter}`;

export const newGroup = (productId: number | null = null): Group => ({
  key: nextKey("grupo"),
  productId,
  notes: "",
  kind: "replicar",
  hookSeconds: DEFAULT_HOOK,
  variant: null,
  editReference: "",
  clipModel: DEFAULT_CLIP_MODEL_CHOICE,
  rows: [],
});

export const emptyDraft = (): Draft => ({ name: "", autoAnalyze: true, groups: [newGroup()], batchId: null });

/** Hay algo que perder: nombre, un producto elegido, indicaciones o alguna tarjeta. */
export function hasContent(draft: Draft): boolean {
  return (
    draft.name.trim() !== "" ||
    draft.batchId !== null ||
    draft.groups.some(
      (group) =>
        group.productId !== null ||
        group.notes.trim() !== "" ||
        group.editReference !== "" ||
        group.clipModel !== DEFAULT_CLIP_MODEL_CHOICE ||
        (group.refs?.length ?? 0) > 0 ||
        group.rows.length > 0,
    )
  );
}

/** Lo que va a `localStorage`: todo menos los archivos (quedan su nombre y tamaño) y los errores. */
export function serializeDraft(draft: Draft): unknown {
  return {
    v: 1,
    name: draft.name,
    autoAnalyze: draft.autoAnalyze,
    batchId: draft.batchId,
    ...(draft.dubDialogue === true ? { dubDialogue: true } : draft.dubDialogue === false ? { sinTraducir: true } : {}),
    ...(draft.targetCountry ? { targetCountry: draft.targetCountry } : {}),
    groups: draft.groups.map((group) => ({
      ...group,
      rows: group.rows.map((row) => ({
        ...row,
        // Apagada a propósito (los borradores de antes guardaban `false` en todas sin haberla tocado).
        ...(row.dubDialogue === false ? { sinTraducir: true } : {}),
        error: null,
        ...(row.referenceSource ? { referenceSource: row.referenceSource.type === "file" ? { type: "missing", name: row.referenceSource.file.name, size: row.referenceSource.file.size } : row.referenceSource } : {}),
        source:
          row.source.type === "file"
            ? { type: "missing", name: row.source.file.name, size: row.source.file.size }
            : row.source,
      })),
    })),
  };
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const isId = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) > 0;
const text = (value: unknown) => (typeof value === "string" ? value : "");
const kindOf = (value: unknown): VideoKind => (KINDS.includes(value as string) ? (value as VideoKind) : "replicar");
const hookOf = (value: unknown) => (Number.isInteger(value) && (value as number) >= MIN_HOOK_SECONDS && (value as number) <= MAX_HOOK_SECONDS ? (value as number) : DEFAULT_HOOK);

function parseSource(value: unknown): Source | null {
  if (!isRecord(value)) return null;
  if (value.type === "library") {
    const v = value.snapshot;
    if (!isRecord(v) || typeof v.id !== "string" || !/^[a-f0-9]{64}$/.test(v.id) || v.version !== v.id || typeof v.originalPrompt !== "string" || !v.originalPrompt.trim() || typeof v.promptHash !== "string" || !/^[a-f0-9]{64}$/.test(v.promptHash) || typeof v.family !== "string" || typeof v.name !== "string" || !["gancho", "cuerpo", "secuencia"].includes(v.type as string) || !isRecord(v.fixedMechanic) || !Array.isArray(v.origins) || !isRecord(v.validation) || !isRecord(v.compatibility) || !Array.isArray(v.adaptableVariables) || (value.scope !== "solo_gancho" && value.scope !== "completo")) return null;
    return { type: "library", snapshot: v as unknown as ConceptVersion, scope: value.scope };
  }
  if (value.type === "scratch") return { type: "scratch" };
  if (value.type === "link" && typeof value.url === "string" && value.url) return { type: "link", url: value.url };
  if (value.type === "missing" && typeof value.name === "string" && Number.isSafeInteger(value.size)) {
    return { type: "missing", name: value.name, size: value.size as number };
  }
  if (value.type === "video" && isId(value.videoId) && typeof value.title === "string") {
    return { type: "video", videoId: value.videoId, title: value.title, version: typeof value.version === "string" ? value.version : "" };
  }
  if (value.type === "adaptation" && isId(value.videoId) && isId(value.productId) && typeof value.title === "string" && typeof value.snapshotSha256 === "string" && /^[a-f0-9]{64}$/.test(value.snapshotSha256) && Array.isArray(value.tramos) && value.tramos.length > 0 && value.tramos.every((kind) => typeof kind === "string" && /^(?:clip(?::[0-9]+)?|toma:[0-9]+)$/.test(kind))) {
    // Un borrador dañado nunca amplía silenciosamente la selección a todos los clips.
    if (value.shots !== undefined && (!Array.isArray(value.shots) || value.shots.length === 0 || new Set(value.shots).size !== value.shots.length || !value.shots.every((shot) => typeof shot === "string" && /^shot:\d+$/.test(shot)))) return null;
    const mechanics = isRecord(value.mechanics) ? {
      ...(typeof value.mechanics.atencion === "string" ? { atencion: value.mechanics.atencion } : {}),
      ...(typeof value.mechanics.expectativa === "string" ? { expectativa: value.mechanics.expectativa } : {}),
      ...(typeof value.mechanics.ordenImprescindible === "string" || (Array.isArray(value.mechanics.ordenImprescindible) && value.mechanics.ordenImprescindible.every((item) => typeof item === "string")) ? { ordenImprescindible: value.mechanics.ordenImprescindible as string | string[] } : {}),
    } : null;
    return { type: "adaptation", videoId: value.videoId, productId: value.productId, variantId: isId(value.variantId) ? value.variantId : null, title: value.title, version: text(value.version), account: text(value.account), tramos: value.tramos as string[], ...(value.shots !== undefined ? { shots: value.shots as string[] } : {}), snapshotSha256: value.snapshotSha256, sourceSongId: isId(value.sourceSongId) ? value.sourceSongId : null, mechanics };
  }
  return null;
}

function parseAvatar(value: unknown): DraftAvatar | null {
  if (value === "nadie" || value === "sin_sustitucion" || value === "automatico" || isId(value)) return value;
  if (typeof value === "string" && /^bib-[1-9]\d{0,15}$/.test(value)) return value as `bib-${number}`;
  return null;
}

function parseSong(value: unknown): SongJson | null {
  return isRecord(value) && isId(value.id) && typeof value.title === "string" ? (value as unknown as SongJson) : null;
}

const parseRefs = (value: unknown): ReferenceImage[] => (Array.isArray(value) ? value.filter(isReferenceImage).slice(0, MAX_REFERENCE_IMAGES) : []);

/** Las imágenes de referencia que valen para una tarjeta: las suyas o, si no tiene, las de su grupo. */
export function effectiveRefs(group: Pick<Group, "refs">, row: Pick<Row, "refs">): ReferenceImage[] {
  return (row.refs?.length ?? 0) > 0 ? row.refs! : (group.refs ?? []);
}

function parseRow(value: unknown): Row | null {
  if (!isRecord(value)) return null;
  const source = parseSource(value.source);
  if (!source) return null;
  const referenceSource = parseSource(value.referenceSource);
  return {
    ...(referenceSource && referenceSource.type !== "library" ? { referenceSource } : {}),
    key: typeof value.key === "string" && value.key ? value.key : nextKey("fila"),
    source,
    avatar: parseAvatar(value.avatar),
    variant: isId(value.variant) ? value.variant : null,
    kind: source.type === "scratch" ? "desde_cero" : source.type === "library" ? (source.scope === "solo_gancho" ? "solo_gancho" : "adaptacion_concepto") : kindOf(value.kind),
    adaptation: text(value.adaptation),
    ...(ADAPTATION_OPERATIONS.includes(value.adaptationOperation as AdaptationOperation) ? { adaptationOperation: value.adaptationOperation as AdaptationOperation } : {}),
    hookSeconds: hookOf(value.hookSeconds),
    ...(value.bodyClipTrims && typeof value.bodyClipTrims === "object" ? { bodyClipTrims: value.bodyClipTrims as Row["bodyClipTrims"] } : {}),
    bodies: Array.isArray(value.bodies) ? value.bodies.filter(isId) : [],
    note: text(value.note),
    editReference: text(value.editReference).slice(0, 2000),
    song: parseSong(value.song),
    ...(value.noSong === true ? { noSong: true } : {}),
    ...(value.preserveSourceSong === true ? { preserveSourceSong: true } : {}),
    ...(typeof value.clipModelExplicit === "boolean" ? { clipModelExplicit: value.clipModelExplicit } : {}),
    // «auto» era «del grupo»: el grupo ya no elige, así que vuelve al de por defecto (Muse Video 2.0).
    clipModel: isClipModelChoice(value.clipModel) && value.clipModel !== "auto" ? value.clipModel : DEFAULT_CLIP_MODEL_CHOICE,
    ...(Array.isArray(value.refs) ? { refs: parseRefs(value.refs) } : {}),
    ...(value.dubDialogue === true ? { dubDialogue: true } : value.sinTraducir === true ? { dubDialogue: false } : {}),
    ...(mercadoDe(value.targetCountry) ? { targetCountry: value.targetCountry as string } : {}),
    open: value.open === true,
    error: null,
  };
}

function parseGroup(value: unknown): Group | null {
  if (!isRecord(value)) return null;
  return {
    key: typeof value.key === "string" && value.key ? value.key : nextKey("grupo"),
    productId: isId(value.productId) ? value.productId : null,
    notes: text(value.notes),
    kind: kindOf(value.kind),
    hookSeconds: hookOf(value.hookSeconds),
    variant: isId(value.variant) ? value.variant : null,
    editReference: text(value.editReference).slice(0, 2000),
    clipModel: isClipModelChoice(value.clipModel) && value.clipModel !== "auto" ? value.clipModel : DEFAULT_CLIP_MODEL_CHOICE,
    ...(Array.isArray(value.refs) ? { refs: parseRefs(value.refs) } : {}),
    rows: Array.isArray(value.rows) ? value.rows.map(parseRow).filter((row): row is Row => row !== null) : [],
  };
}

/** La «Edición de referencia» que vale para una tarjeta: la suya o, si no tiene, la de su grupo. */
export function effectiveEditReference(group: Pick<Group, "editReference">, row: Pick<Row, "editReference">): string {
  return row.editReference.trim() || group.editReference.trim();
}

/**
 * El modelo de una tarjeta: el suyo. Las que guardaban «auto» (heredar del grupo, hasta el
 * 24/11/2026) pasan al de por defecto, Muse Video 2.0: el grupo ya no elige modelo.
 */
export function ownClipModel(row: Pick<Row, "clipModel"> & Partial<Pick<Row, "kind" | "clipModelExplicit">>): ClipModelChoice {
  if (porTomas(row.kind)) return resolveVideoClipModel(row);
  if (row.kind === "adaptacion_concepto" && !row.clipModelExplicit) return DEFAULT_CLIP_MODEL_CHOICE;
  return row.clipModel === "auto" ? DEFAULT_CLIP_MODEL_CHOICE : row.clipModel;
}

/** Payload: null mantiene la ausencia de una elección expresa, incluso al cambiar el tipo. */
export function submittedClipModel(row: Pick<Row, "clipModel" | "clipModelExplicit">): ClipModelChoice | null {
  return row.clipModelExplicit ? row.clipModel : null;
}

/** Lee lo guardado por `serializeDraft`. Lo que no vale se descarta; sin nada útil, `null`. */
export function parseDraft(value: unknown): Draft | null {
  if (!isRecord(value) || value.v !== 1) return null;
  const groups = Array.isArray(value.groups) ? value.groups.map(parseGroup).filter((group): group is Group => group !== null) : [];
  const draft: Draft = {
    name: text(value.name).slice(0, 100),
    autoAnalyze: value.autoAnalyze !== false,
    groups: groups.length > 0 ? groups : [newGroup()],
    batchId: isId(value.batchId) ? value.batchId : null,
    ...(value.dubDialogue === true ? { dubDialogue: true } : value.sinTraducir === true ? { dubDialogue: false } : {}),
    ...(mercadoDe(value.targetCountry) ? { targetCountry: value.targetCountry as string } : {}),
  };
  return hasContent(draft) ? draft : null;
}
