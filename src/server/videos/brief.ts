import { porTomas } from "@/lib/video-por-tomas";
import { generatesAudio, HAPPY_WAN, resolveVideoClipModel, SEEDANCE, type ClipModel } from "@/lib/clip-models";
import { HttpError } from "@/server/http";

/**
 * Las indicaciones de un vídeo que llegan al desglose de Claude: el tipo (replicar la referencia,
 * adaptar su concepto o hacer solo el gancho, con su duración), «Qué adaptación quieres», «Cambios específicos», las «Indicaciones» del
 * lote para su producto, quién sale (una foto de avatar del producto, un avatar de la biblioteca, uno
 * elegido solo, las personas de la referencia o nadie) y la variante. Un desglose guarda las que usó:
 * si cambian después, ya no vale (`analysisStaleness`), igual que si cambia la referencia.
 */

/**
 * `desde_cero` (28/11/2026): un vídeo creado desde la idea del dueño, escrita de principio a fin en
 * «Tu idea» (`adaptation`). La referencia solo aporta el ritmo y la edición (planos, cortes, canción y
 * rótulos). Cada toma lleva su imagen y su clip con Seedance 2.5 y se empalman antes del montaje
 * (`desde-cero.ts`).
 */
export const VIDEO_KINDS = ["replicar", "adaptacion_concepto", "solo_gancho", "desde_cero", "adaptar_referencia"] as const;
export type VideoKind = (typeof VIDEO_KINDS)[number];

export const AVATAR_MODES = ["elegido", "biblioteca", "automatico", "sin_sustitucion", "nadie"] as const;
export type AvatarMode = (typeof AVATAR_MODES)[number];

export const MAX_ADAPTATION = 12_000;
export const MAX_NOTE = 6_000;
export const MAX_PRODUCT_NOTES = 4_000;

/** «Duración del gancho» (segundos) de un vídeo «Solo gancho». */
export const MIN_HOOK_SECONDS = 2;
export const MAX_HOOK_SECONDS = 8;
export const DEFAULT_HOOK_SECONDS = 4;

export const isVideoKind = (value: unknown): value is VideoKind => VIDEO_KINDS.includes(value as VideoKind);
export const isAvatarMode = (value: unknown): value is AvatarMode => AVATAR_MODES.includes(value as AvatarMode);

const BAD_VALUE = "Valor no válido.";
/** Miles con punto, como se escriben en España (también los de cuatro cifras: 4.000). */
const thousands = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
const ADAPTATION_TOO_LONG = `«Qué adaptación quieres» no puede tener más de ${thousands(MAX_ADAPTATION)} caracteres.`;
const ADAPTATION_ONLY = "«Qué adaptación quieres» solo va con «Adaptación de concepto» o «Desde cero».";

/** ¿El tipo usa el texto de `adaptation`? «Qué adaptación quieres» o, con «Desde cero», «Tu idea». */
export const usesAdaptation = (kind: string) => kind === "adaptacion_concepto" || porTomas(kind);
const NOTE_TOO_LONG = `«Cambios específicos» no puede tener más de ${thousands(MAX_NOTE)} caracteres.`;
const BAD_HOOK_SECONDS = `El gancho dura entre ${MIN_HOOK_SECONDS} y ${MAX_HOOK_SECONDS} segundos.`;
const PRODUCT_NOTES_TOO_LONG = `Las indicaciones no pueden tener más de ${thousands(MAX_PRODUCT_NOTES)} caracteres.`;

/** Lo que cuenta de un vídeo para su desglose. */
export interface BriefSource {
  bodyClipIds?: number[];
  /** Instantánea del encargo en curso; en desgloses guardados vive en result. */
  openingWithBodies?: boolean;
  result?: unknown;
  kind: string;
  avatarMode: string;
  /** Sin ellos (un desglose o una prueba de antes), cuentan como vacíos. */
  avatarPhotoId?: number | null;
  avatarLibraryId?: number | null;
  variantId?: number | null;
  note: string | null;
  adaptation: string | null;
  /** Duración del gancho (en un vídeo siempre hay; en un desglose, solo si era «Solo gancho»). */
  hookSeconds: number | null;
  /** «Indicaciones para los vídeos de {producto}» del lote del vídeo. */
  productNotes: string | null;
  /** Las respuestas del dueño a las «Preguntas del lote» que llegan al desglose (`answersText`). */
  answers: string | null;
  /**
   * Cómo se genera el clip: en un vídeo, su elección (`auto` o un modelo); en un desglose, el modelo
   * ya resuelto para el que se escribió. Sin elección se usa Muse Video 2.0.
   */
  clipModel?: string | null;
  /** El tramo de la referencia (si Motion Transfer no llega a 3 s, se usa Muse). */
  segmentDurationMs?: number | null;
  /** «Traducción» del vídeo; en un desglose no existe y vale `result.originalDialogue`. */
  dubDialogue?: boolean | null;
  originalDialogue?: boolean;
}

/**
 * Lo que se manda a Claude y se guarda en el desglose. La adaptación solo con
 * `adaptacion_concepto`; la duración del gancho solo con `solo_gancho`.
 */
export interface Brief {
  openingWithBodies?: boolean;
  kind: VideoKind;
  avatarMode: AvatarMode;
  /** Solo con `elegido`. */
  avatarPhotoId: number | null;
  /** Solo con `biblioteca`. */
  avatarLibraryId: number | null;
  variantId: number | null;
  note: string | null;
  adaptation: string | null;
  hookSeconds: number | null;
  productNotes: string | null;
  answers: string | null;
  /** El modelo del clip, ya resuelto: el prompt del clip se escribe para él. */
  clipModel: ClipModel;
  /** «Traducción» apagada en un modelo con voz propia: el clip dice el diálogo en el idioma de la referencia. */
  originalDialogue?: true;
}

function keepsOriginalDialogue(video: BriefSource): boolean {
  if (porTomas(video.kind) || !generatesAudio(resolveVideoClipModel(video))) return false;
  if (video.originalDialogue) return true;
  return video.dubDialogue !== undefined ? video.dubDialogue === false : (video.result as { originalDialogue?: boolean } | null | undefined)?.originalDialogue === true;
}

export function briefOf(video: BriefSource): Brief {
  return {
    kind: video.kind as VideoKind,
    ...(video.kind === "adaptacion_concepto" ? { openingWithBodies: video.openingWithBodies ?? (video.bodyClipIds !== undefined ? video.bodyClipIds.length > 0 : (video.result as { openingWithBodies?: boolean } | null)?.openingWithBodies === true) } : {}),
    avatarMode: video.avatarMode as AvatarMode,
    avatarPhotoId: video.avatarMode === "elegido" ? (video.avatarPhotoId ?? null) : null,
    avatarLibraryId: video.avatarMode === "biblioteca" ? (video.avatarLibraryId ?? null) : null,
    variantId: video.variantId ?? null,
    note: video.note,
    adaptation: usesAdaptation(video.kind) ? video.adaptation : null,
    hookSeconds: video.kind === "solo_gancho" ? video.hookSeconds : null,
    productNotes: video.productNotes,
    answers: video.answers,
    clipModel: resolveVideoClipModel(video),
    ...(keepsOriginalDialogue(video) ? { originalDialogue: true as const } : {}),
  };
}

/**
 * ¿Es el mismo avatar? Con una foto del producto, la misma foto (un desglose de antes de que se
 * guardara la foto no la tiene y no se compara); con la biblioteca, el mismo avatar. Un desglose
 * «Automático» sigue valiendo si después se fija justo el avatar que eligió (`autoAvatarId`).
 */
function sameAvatar(used: Brief, now: Brief, autoAvatarId: number | null): boolean {
  if (used.avatarMode === "automatico" && now.avatarMode === "biblioteca") {
    return autoAvatarId !== null && now.avatarLibraryId === autoAvatarId;
  }
  if (used.avatarMode !== now.avatarMode) return false;
  if (used.avatarMode === "elegido") return used.avatarPhotoId === null || used.avatarPhotoId === now.avatarPhotoId;
  if (used.avatarMode === "biblioteca") return used.avatarLibraryId === now.avatarLibraryId;
  return true;
}

/**
 * Por qué un desglose ya no corresponde al vídeo: `reference` si cambió la referencia, `brief` si
 * cambiaron las indicaciones (tipo, adaptación, duración del gancho, cambios específicos, quién
 * sale, el avatar, la variante o el modelo del clip); `null` si vale.
 */
export function ownerAnalysisAnswers(answers: string | null): string | null {
  return answers?.split(/\n\n(?=Pregunta: )/).filter(block =>
    !block.includes("Aviso interno de la aplicación") &&
    !/^Pregunta: (Corrección automática|Veces seguidas|Higgsfield bloqueó)/.test(block),
  ).join("\n\n") || null;
}

export function analysisStaleness(
  analysis: BriefSource & { referenceMediaId: string | null; autoAvatarId?: number | null },
  video: BriefSource & { referenceMediaId: string | null },
): "reference" | "brief" | null {
  if (analysis.referenceMediaId !== video.referenceMediaId) return "reference";
  // Un desglose sin modelo guardado es de antes del 19/12/2026 (Muse por defecto): conserva el que valía entonces.
  // Si el vídeo tampoco tiene modelo elegido, no ha cambiado nada.
  const used = briefOf({ ...analysis, clipModel: analysis.clipModel ?? (video.clipModel == null ? null : analysis.kind === "adaptar_referencia" ? HAPPY_WAN : SEEDANCE) });
  const now = briefOf(video);
  const same =
    used.kind === now.kind &&
    used.openingWithBodies === now.openingWithBodies &&
    sameAvatar(used, now, analysis.autoAvatarId ?? null) &&
    used.variantId === now.variantId &&
    used.note === now.note &&
    used.adaptation === now.adaptation &&
    used.hookSeconds === now.hookSeconds &&
    used.productNotes === now.productNotes &&
    (porTomas(now.kind) ? ownerAnalysisAnswers(used.answers) === ownerAnalysisAnswers(now.answers) : used.answers === now.answers) &&
    used.originalDialogue === now.originalDialogue &&
    used.clipModel === now.clipModel;
  return same ? null : "brief";
}

/**
 * Una respuesta a las «Preguntas del lote» (`videos.owner_answers`). `key` identifica la pregunta
 * (`c<desglose>:<id>` las de Claude, `sys:…` las de la aplicación). Solo las que llevan `inBrief`
 * llegan al desglose; las demás (p. ej. «Seguir así» ante un riesgo) solo cierran la pregunta.
 */
export interface OwnerAnswer {
  key: string;
  question: string;
  answer: string;
  inBrief: boolean;
}

/** Las respuestas que llegan al desglose, como texto («Pregunta: …» / «Respuesta: …»); `null` si no hay. */
export function answersText(answers: readonly OwnerAnswer[] | null | undefined): string | null {
  const used = (answers ?? []).filter((item) => item.inBrief);
  if (used.length === 0) return null;
  return used.map((item) => `Pregunta: ${item.question}\nRespuesta: ${item.answer}`).join("\n\n");
}

/** Texto de varias líneas sin espacios de sobra al principio ni al final; vacío es `null`. 400 si es largo o no es texto. */
function cleanText(value: unknown, max: number, tooLong: string): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== "string") throw new HttpError(400, BAD_VALUE);
  const text = value.replace(/\r\n?/g, "\n").trim();
  if (text.length > max) throw new HttpError(400, tooLong);
  return text || null;
}

/** «Cambios específicos» (varias líneas, hasta 6.000 caracteres). */
export const cleanNote = (value: unknown) => cleanText(value, MAX_NOTE, NOTE_TOO_LONG);

/** «Indicaciones para los vídeos de {producto}» (hasta 4.000 caracteres). */
export const cleanProductNotes = (value: unknown) => cleanText(value, MAX_PRODUCT_NOTES, PRODUCT_NOTES_TOO_LONG);

/**
 * Comprueba el tipo, la adaptación y la duración del gancho que se quieren guardar sobre `current`
 * (lo que ya tiene el vídeo; `replicar` sin adaptación al crearlo). Devuelve los cambios, o 400.
 * La duración del gancho es un entero de 2 a 8; se puede guardar con cualquier tipo (solo cuenta
 * con «Solo gancho»).
 */
export function checkKindInput(
  input: { kind?: unknown; adaptation?: unknown; hookSeconds?: unknown },
  current: { kind: string } = { kind: "replicar" },
): { kind?: VideoKind; adaptation?: string | null; hookSeconds?: number } {
  const changes: { kind?: VideoKind; adaptation?: string | null; hookSeconds?: number } = {};
  if (input.hookSeconds !== undefined) {
    const seconds = input.hookSeconds;
    if (typeof seconds !== "number" || !Number.isInteger(seconds) || seconds < MIN_HOOK_SECONDS || seconds > MAX_HOOK_SECONDS) {
      throw new HttpError(400, BAD_HOOK_SECONDS);
    }
    changes.hookSeconds = seconds;
  }
  if (input.kind !== undefined) {
    if (!isVideoKind(input.kind)) throw new HttpError(400, BAD_VALUE);
    changes.kind = input.kind;
  }
  if (input.adaptation !== undefined) {
    if (input.adaptation !== null && typeof input.adaptation !== "string") throw new HttpError(400, BAD_VALUE);
    const adaptation = (input.adaptation ?? "").trim();
    if (adaptation.length > MAX_ADAPTATION) throw new HttpError(400, ADAPTATION_TOO_LONG);
    if (adaptation && !usesAdaptation(changes.kind ?? current.kind)) throw new HttpError(400, ADAPTATION_ONLY);
    changes.adaptation = adaptation || null;
  }
  return changes;
}
