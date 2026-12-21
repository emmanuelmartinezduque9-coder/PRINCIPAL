/**
 * Lo que la aplicación puede pedirle al Higgsfield de una persona. Sin importar el SDK de MCP:
 * las pruebas y el modo local usan un simulado (`fake.ts`) con esta misma interfaz.
 */

export const HIGGSFIELD_KIND = "higgsfield";

export interface HfBalance {
  /** Créditos enteros de Higgsfield (no se convierten a dólares). */
  credits: number;
  plan: string | null;
}

/** Un archivo para subir al Higgsfield de una persona (vídeo de referencia, foto de producto…). */
export interface HfMediaFile {
  bytes: Buffer;
  filename: string;
  contentType: string;
  type: "image" | "video";
}

/** Una entrada de una generación: un `media_id` subido o el `job_id` de una generación anterior (nunca una URL). */
export interface HfMediaRef {
  role: "image_references" | "video_references" | "start_image";
  value: string;
}

export interface HfImageRequest {
  model: string;
  prompt: string;
  /** 9:16 para los fotogramas de vídeo; 1:1 para las fotos de catálogo (mockup, marca, caja); 3:4 para el logo vertical. */
  aspectRatio: "9:16" | "1:1" | "3:4";
  resolution: "2k";
  medias: HfMediaRef[];
  /** Solo para el registro (no se envía): la variante del producto que llevó la imagen inicial. */
  variantId?: number;
}

/** Seedance 2.5 desde la imagen aprobada, con su audio nativo (réplica y resto generado siempre; «Desde cero» en las tomas habladas). */
export interface HfSeedanceRequest {
  model: "seedance_2_5" | "seedance_2_6";
  mode: "omni_reference";
  prompt: string;
  aspectRatio: "9:16";
  duration: number;
  resolution: "480p" | "720p" | "1080p";
  generateAudio: boolean;
  bitrateMode: "high";
  medias: HfMediaRef[];
}

/**
 * Genjutsu (Motion Transfer u Object Swap), como lo enviaba Codex (`genjutsu.parametros`): el
 * vídeo fuente entero (`video_references`, exactamente uno) y las imágenes (`image_references`,
 * la imagen aprobada entre ellas). Sin duración (es la del vídeo fuente) y sin relación de
 * aspecto (la del vídeo fuente); el audio es el del vídeo fuente.
 */
export interface HfGenjutsuRequest {
  model: "hf_mult_motion_control" | "hf_mult_replace_object";
  prompt: string;
  resolution: "480p" | "720p" | "1080p";
  medias: HfMediaRef[];
}

/**
 * Wan 3.0 Prime como lo enviaba Codex: vídeo fuente + imágenes (la aprobada entre ellas; con
 * referencias no admite `start_image`), duración entera del tramo, `aspect_ratio: auto`, audio
 * propio y sin «thinking». Desde cero usa solo imágenes y formato 9:16. Muse Video 2.0 (Meta) va por aquí también:
 * mismas entradas, pero sin `start_image`, siempre 9:16 (no admite `auto`) y a 720p.
 */
export interface HfWanRequest {
  model: "wan3_0_prime" | "happy_wan_prime" | "muse_video_2_0";
  prompt: string;
  resolution: "480p" | "720p" | "1080p";
  duration: number;
  aspectRatio: "auto" | "9:16";
  generateAudio: true;
  enableThinking: false;
  medias: HfMediaRef[];
}

/**
 * Topaz a 1080p sobre el clip ya generado, con la configuración exacta de Codex (pedido 54,
 * `upscale-transport`): `--resolution 1080p --aspect_ratio auto --enhancement
 * {"model":"thd-3","astra_params":null,"params":null} --frame_interpolation null`. La entrada es el
 * trabajo del clip (`video_references`). Higgsfield no lo presupuesta (`estimate_video_cost` dice
 * que no admite `topaz_video`).
 */
export interface HfUpscaleRequest {
  model: "topaz_video";
  prompt: "";
  resolution: "1080p";
  aspectRatio: "auto";
  enhancement: { model: "thd-3"; astra_params: null; params: null };
  frameInterpolation: null;
  medias: HfMediaRef[];
}

/**
 * Seedance 2.5 en modo `video_edit`: borra los rótulos de edición quemados en la referencia antes de que Wan la copie
 * (lotes 121 y 128 de TaschenKniff, 14/12/2026: Wan copiaba el rótulo y el nuestro salía encima, doble). Los mismos
 * parámetros con los que se limpiaron a mano esos vídeos: 1080p, sin audio, el vídeo como `video_references`.
 */
export interface HfSeedanceEditRequest {
  model: "seedance_2_5";
  mode: "video_edit";
  prompt: string;
  resolution: "1080p";
  generateAudio: false;
  medias: HfMediaRef[];
}

export type HfVideoRequest = HfSeedanceRequest | HfSeedanceEditRequest | HfGenjutsuRequest | HfWanRequest | HfUpscaleRequest;

/**
 * Doblaje del diálogo (modelo `dubbing` de Higgsfield, el que usó Codex el 19/11/2026): un vídeo
 * subido con SOLO la voz (`input_video`) se vuelve a decir en `targetLanguage` (ISO 639-3: `deu`).
 */
export interface HfDubRequest {
  mediaId: string;
  /** ISO 639-3 de los que admite `dubbing` (deu, ita, fra, spa, eng…). */
  targetLanguage: string;
}

export interface HfSubmitResult {
  /** Coste real comunicado por Higgsfield; ausente si no lo comunica. */
  creditsSpent?: number;
  /** Trabajos que Higgsfield aceptó (uno por candidata aceptada). */
  jobIds: string[];
  /** Motivos de las peticiones que Higgsfield no aceptó. */
  rejected: string[];
  /** La respuesta tal cual, para guardarla (sin secretos). */
  raw?: unknown;
}

export interface HfJob {
  /** Coste real comunicado por Higgsfield; ausente si no lo comunica. */
  creditsSpent?: number;
  jobId: string;
  /** `done` solo con al menos una dirección de resultado; un terminado sin dirección sigue `pending`. */
  status: "pending" | "done" | "failed";
  /** `not_found`: Higgsfield no encuentra el trabajo (fallo permanente de la consulta). */
  failure: "failed" | "nsfw" | "ip_detected" | "not_found" | null;
  error: string | null;
  urls: string[];
}

export interface HfHistoryItem {
  /** Coste real comunicado por Higgsfield; ausente si no lo comunica. */
  creditsSpent?: number;
  /** Es el mismo `job_id` que devuelve el envío (comprobado: `jobs_wait` acepta estos ids). */
  jobId: string;
  type: "image" | "video";
  /** `""` si no consta. */
  model: string;
  /** El prompt tal cual se envió; `null` si la entrada no lo trae (entonces no sirve para descartar nada). */
  prompt: string | null;
  createdAt: Date | null;
  /**
   * Las entradas que la generación deja ver (`params.input_images[]`…), con su identificador y su
   * dirección si constan; vacío si no deja ver ninguna.
   */
  media: Array<{ id: string | null; url: string | null }>;
  resolution: string | null;
  /** Miniatura del resultado (solo `results.minUrl`), para que la persona lo reconozca. */
  thumbUrl: string | null;
  /** `true` si Higgsfield la da por terminada (`status: "completed"`). */
  completed: boolean;
  /** El resultado entero (`results.rawUrl`); `null` si no consta. Para la biblioteca de clips. */
  resultUrl: string | null;
}

/** Cursor de una página del historial tal como lo da Higgsfield (número o texto opaco). */
export type HfHistoryCursor = number | string;

/**
 * Una página del historial. `nextCursor` sirve para pedir la siguiente (más antigua); `null` si no
 * hay o no se sabe. Solo `end` (Higgsfield dijo `next_cursor: null`) prueba que no hay más: un
 * cursor que falta no lo prueba.
 */
export interface HfHistoryPage {
  items: HfHistoryItem[];
  nextCursor: HfHistoryCursor | null;
  end: boolean;
}

/** Un presupuesto. `quoteRef` permite enviar exactamente lo presupuestado (`params: { ref }`). */
export interface HfQuote {
  credits: number;
  quoteRef: string | null;
}

/** Un movimiento de créditos de la cuenta (`spend` negativo, `refund` positivo…). */
export interface HfTransaction {
  model: string;
  credits: number;
  action: string;
  at: Date;
}

export interface HiggsfieldPort {
  balance(userId: number): Promise<HfBalance>;
  /** Movimientos de créditos de la cuenta desde `since` (más recientes primero). Solo lectura. */
  transactions?(userId: number, since: Date, maxPages?: number): Promise<HfTransaction[]>;
  /** Sube el archivo y lo confirma; el `mediaId` sirve después como entrada de una generación. */
  uploadMedia(userId: number, file: HfMediaFile): Promise<{ mediaId: string }>;
  /** Respuestas en crudo de las herramientas gratuitas, para el informe. Sin secretos. */
  diagnostics(userId: number): Promise<Record<string, unknown>>;
  /** Presupuesto (no gasta) de `count` imágenes con la misma petición. */
  quoteImages(userId: number, request: HfImageRequest, count: number): Promise<HfQuote>;
  /** Presupuesto (no gasta) de un clip. */
  quoteVideo(userId: number, request: HfVideoRequest): Promise<HfQuote>;
  /**
   * GASTA: envía `count` imágenes, una petición por candidata. Lanza `HiggsfieldRejectedError`
   * si Higgsfield dijo que no, `HiggsfieldConnectError` si no se llegó a llamar (las dos: seguro que
   * no se envió nada) y `HiggsfieldUnknownOutcomeError` si no se sabe.
   */
  submitImages(userId: number, request: HfImageRequest, count: number): Promise<HfSubmitResult>;
  /** GASTA: envía un clip; con `quoteRef`, exactamente el presupuestado. Mismos errores que `submitImages`. */
  submitVideo(userId: number, request: HfVideoRequest, options?: { quoteRef?: string | null }): Promise<HfSubmitResult>;
  /** Presupuesto (no gasta) de un doblaje. */
  quoteDubbing(userId: number, request: HfDubRequest): Promise<HfQuote>;
  /** GASTA: envía un doblaje. Mismos errores que `submitImages`. */
  submitDubbing(userId: number, request: HfDubRequest): Promise<HfSubmitResult>;
  /** Estado de los trabajos, esperando como mucho `waitSeconds` (0–15). En el orden pedido. */
  jobs(userId: number, jobIds: string[], waitSeconds: number): Promise<HfJob[]>;
  /**
   * Generaciones de la persona, de la más reciente a la más antigua. Por defecto en cualquier
   * estado (para reconciliar un envío dudoso); con `onlyCompleted`, solo las terminadas (para la
   * biblioteca de clips).
   */
  history(
    userId: number,
    type: "image" | "video",
    limit: number,
    cursor?: HfHistoryCursor | null,
    options?: { onlyCompleted?: boolean },
  ): Promise<HfHistoryPage>;
}

/** La persona no tiene su Higgsfield conectado. */
export class HiggsfieldNotConnectedError extends Error {
  constructor(message = "Conecta tu Higgsfield en Ajustes.") {
    super(message);
    this.name = "HiggsfieldNotConnectedError";
  }
}

/** El permiso caducó o Higgsfield lo rechazó: hay que volver a conectar (no se reintenta solo). */
export class HiggsfieldAuthError extends Error {
  constructor() {
    super("Tu conexión con Higgsfield ha caducado. Vuelve a conectarla en Ajustes.");
    this.name = "HiggsfieldAuthError";
  }
}

/** Higgsfield no respondió o respondió algo que no se entiende. */
export class HiggsfieldUnavailableError extends Error {
  constructor() {
    super("Higgsfield no responde. Inténtalo dentro de unos minutos.");
    this.name = "HiggsfieldUnavailableError";
  }
}

/** Higgsfield dijo que no a un envío: es seguro que no se envió nada (no se gastó). */
export class HiggsfieldRejectedError extends Error {
  constructor(
    /** El motivo, con el texto de Higgsfield. */
    public reason: string,
    public raw?: unknown,
  ) {
    super(reason);
    this.name = "HiggsfieldRejectedError";
  }
}

/**
 * No se pudo abrir la conexión para un envío (token, refresco, conexión): la herramienta que gasta
 * no se llegó a llamar, así que es seguro que no se envió nada.
 */
export class HiggsfieldConnectError extends Error {
  constructor() {
    super("No se pudo conectar con Higgsfield y no se ha enviado nada. Inténtalo dentro de unos minutos.");
    this.name = "HiggsfieldConnectError";
  }
}

/** No se sabe si un envío llegó a Higgsfield (corte de conexión, respuesta ilegible…). Nunca se reenvía solo. */
export class HiggsfieldUnknownOutcomeError extends Error {
  constructor(public raw?: unknown) {
    super("No sabemos si la petición llegó a Higgsfield.");
    this.name = "HiggsfieldUnknownOutcomeError";
  }
}

export const isHiggsfieldError = (error: unknown): error is Error =>
  error instanceof HiggsfieldNotConnectedError ||
  error instanceof HiggsfieldAuthError ||
  error instanceof HiggsfieldUnavailableError ||
  error instanceof HiggsfieldRejectedError ||
  error instanceof HiggsfieldConnectError ||
  error instanceof HiggsfieldUnknownOutcomeError;
