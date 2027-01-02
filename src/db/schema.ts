import type { ProductPhysicalFacts } from "@/lib/product-physical-facts";
import { sql } from "drizzle-orm";
import {
  bigint,
  bigserial,
  boolean,
  check,
  customType,
  date,
  index,
  integer,
  smallint,
  serial,
  real,
  jsonb,
  pgTable,
  primaryKey,
  text,
  unique,
  uniqueIndex,
  timestamp,
  type AnyPgColumn,
} from "drizzle-orm/pg-core";

const instant = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });

/** Ajustes sueltos de la aplicación: una clave y un valor JSON. */
export const settings = pgTable("settings", {
  key: text("key").primaryKey(),
  value: jsonb("value").notNull(),
  updatedAt: instant("updated_at").notNull().defaultNow(),
});

/** Cuentas. `role` es `dueno` o `colaborador`; una cuenta desactivada conserva sus datos pero no entra. */
export const users = pgTable("users", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  email: text("email").notNull().unique(),
  name: text("name").notNull(),
  passwordHash: text("password_hash").notNull(),
  role: text("role").notNull(),
  /** Tope mensual propio, en micro-dólares; `null` usa el tope por defecto. */
  spendCapMicros: bigint("spend_cap_micros", { mode: "number" }),
  disabledAt: instant("disabled_at"),
  createdAt: instant("created_at").notNull().defaultNow(),
});

/** Sesiones abiertas. Se guarda la huella del identificador, nunca el identificador. */
export const sessions = pgTable(
  "sessions",
  {
    tokenHash: text("token_hash").primaryKey(),
    userId: bigint("user_id", { mode: "number" }).notNull(),
    createdAt: instant("created_at").notNull().defaultNow(),
    lastSeenAt: instant("last_seen_at").notNull().defaultNow(),
    expiresAt: instant("expires_at").notNull(),
  },
  (t) => [index("sessions_user").on(t.userId)],
);

/** Enlaces de un solo uso para que cada persona elija su contraseña. */
export const invites = pgTable("invites", {
  tokenHash: text("token_hash").primaryKey(),
  email: text("email").notNull(),
  name: text("name").notNull(),
  role: text("role").notNull().default("colaborador"),
  invitedBy: bigint("invited_by", { mode: "number" }),
  createdAt: instant("created_at").notNull().defaultNow(),
  expiresAt: instant("expires_at").notNull(),
  usedAt: instant("used_at"),
});

/**
 * Productos. Solo `src/server/access.ts` y `src/server/products.ts` consultan esta tabla y la de
 * asignaciones: así cada consulta respeta qué productos puede ver cada persona.
 */
export const products = pgTable("products", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  phoneId: bigint("phone_id", { mode: "number" }).references((): AnyPgColumn => phones.id),
  instagramAccount: text("instagram_account"),
  facebookAccount: text("facebook_account"),
  /** Horas entre un vídeo publicado y el siguiente en la misma cuenta (3 por defecto; máximo 2 al día). */
  publishGapHours: integer("publish_gap_hours").notNull().default(3),
  name: text("name").notNull(),
  /** Artículo físico o infoproducto de canciones personalizadas. */
  kind: text("kind").$type<"fisico" | "cancion">().notNull().default("fisico"),
  /** La frase de qué hace el producto. */
  summary: text("summary").notNull(),
  bodyRecipe: text("body_recipe"),
  physicalFacts: jsonb("physical_facts").$type<ProductPhysicalFacts>(),
  language: text("language").notNull().default("de"),
  countries: text("countries").array().notNull().default(sql`'{DE,AT,CH}'::text[]`),
  /** Sin clave ajena: el dueño en el propio ordenador (id 0) no tiene fila en `users`. */
  createdBy: bigint("created_by", { mode: "number" }).notNull(),
  createdAt: instant("created_at").notNull().defaultNow(),
  /**
   * Avatar habitual de los vídeos nuevos: `elegido` (la foto de `default_avatar_photo_id` o, si
   * no hay, la primera foto con papel avatar), `sin_sustitucion` o `nadie`.
   */
  defaultAvatarMode: text("default_avatar_mode").notNull().default("elegido"),
  defaultAvatarPhotoId: bigint("default_avatar_photo_id", { mode: "number" }).references((): AnyPgColumn => productPhotos.id, {
    onDelete: "set null",
  }),
  /** Emoji que acompaña al nombre en toda la web (1–16 caracteres, para los compuestos). */
  emoji: text("emoji"),
  /** Archivado por el dueño: sale de las listas y selectores, pero no se borra nada. */
  archivedAt: instant("archived_at"),
  /** Enlace del que salió (reel, cuenta o AliExpress), si se creó desde un enlace. */
  sourceUrl: text("source_url"),
  /** Nicho, audiencia y ángulo con los que se trabaja ahora (los elige la persona). */
  niche: text("niche"),
  audience: text("audience"),
  angle: text("angle"),
}, (t) => [
  check("products_kind_valid", sql`${t.kind} in ('fisico', 'cancion')`),
  check("products_emoji_length", sql`${t.emoji} is null or char_length(${t.emoji}) between 1 and 16`),
  check("products_default_avatar_mode_valid", sql`${t.defaultAvatarMode} in ('elegido', 'sin_sustitucion', 'nadie')`),
  check("products_default_avatar_only_chosen", sql`${t.defaultAvatarMode} = 'elegido' or ${t.defaultAvatarPhotoId} is null`),
]);

/** Qué colaborador puede ver qué producto. El dueño los ve todos sin necesidad de asignación. */
export const productAssignments = pgTable(
  "product_assignments",
  {
    productId: bigint("product_id", { mode: "number" })
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    userId: bigint("user_id", { mode: "number" })
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    assignedBy: bigint("assigned_by", { mode: "number" }).notNull(),
    assignedAt: instant("assigned_at").notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.productId, t.userId] }), index("product_assignments_user").on(t.userId)],
);

const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType: () => "bytea",
});

/**
 * Fotos de los productos, guardadas en la propia base de datos. Solo `src/server/photos.ts`
 * las lee o escribe, y siempre después de comprobar el producto con `getProductFor`.
 */
export const productPhotos = pgTable(
  "product_photos",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    productId: bigint("product_id", { mode: "number" })
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    mime: text("mime").notNull(),
    size: integer("size").notNull(),
    data: bytea("data").notNull(),
    /** Papel de la foto (`PHOTO_ROLES` en `src/server/photos.ts`); el servidor valida el valor. */
    role: text("role").notNull().default("articulo"),
    /** Sin clave ajena, igual que `products.created_by`: el dueño local (id 0) no tiene fila en `users`. */
    createdBy: bigint("created_by", { mode: "number" }).notNull(),
    createdAt: instant("created_at").notNull().defaultNow(),
  },
  (t) => [
    index("product_photos_product").on(t.productId, t.id),
    check("product_photos_role_valid", sql`${t.role} in ('articulo', 'embalaje', 'avatar', 'entorno', 'funcionamiento', 'marca', 'logo_web', 'otro')`),
  ],
);

/** Tope de la imagen de un avatar de la biblioteca (el mismo que el de una foto de producto). */
export const MAX_AVATAR_BYTES = 8 * 1024 * 1024;

/**
 * Biblioteca global de avatares: las personas que pueden salir en los vídeos de cualquier
 * producto. Todos los ven; solo el dueño los sube o cambia. Solo `src/server/avatars.ts` lee o
 * escribe esta tabla. No se borran: se retiran (`retired`), y un avatar retirado ya no se elige
 * solo ni sale en los selectores, pero los vídeos que ya lo llevan lo conservan.
 */
export const avatars = pgTable(
  "avatars",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    /** El selector de siempre («mujer 7»): único. */
    name: text("name").notNull(),
    /** `mujer`, `hombre`, `nina`, `nino` u `otro`. */
    group: text("group").notNull(),
    /** El número dentro de su grupo («mujer 7» → 7), si lo tiene. */
    number: integer("number"),
    /** Edad aproximada en años; `null` hasta que el dueño la ponga. */
    ageYears: integer("age_years"),
    /** Rasgos o región (`aleman`, `nordico`, `latino`…), en minúsculas y sin tildes. */
    tags: text("tags").array().notNull().default(sql`'{}'::text[]`),
    description: text("description"),
    /** `image/jpeg`, `image/png` o `image/webp`, según el contenido. */
    mime: text("mime").notNull(),
    size: integer("size").notNull(),
    sha256: text("sha256").notNull(),
    data: bytea("data").notNull(),
    /** El identificador en el Higgsfield del dueño, si ya lo tenía (informativo: cada persona sube el suyo con `ensureMedia`). */
    higgsfieldMediaId: text("higgsfield_media_id"),
    retired: boolean("retired").notNull().default(false),
    /** Sin clave ajena, igual que `products.created_by`. */
    createdBy: bigint("created_by", { mode: "number" }).notNull(),
    createdAt: instant("created_at").notNull().defaultNow(),
    updatedAt: instant("updated_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("avatars_sha256").on(t.sha256),
    uniqueIndex("avatars_name").on(t.name),
    check("avatars_group_valid", sql`${t.group} in ('mujer', 'hombre', 'nina', 'nino', 'otro')`),
    check("avatars_name_length", sql`char_length(${t.name}) between 1 and 60`),
    check("avatars_age_valid", sql`${t.ageYears} is null or ${t.ageYears} between 0 and 120`),
    check("avatars_number_valid", sql`${t.number} is null or ${t.number} > 0`),
    check("avatars_description_length", sql`${t.description} is null or char_length(${t.description}) <= 500`),
    check("avatars_size_valid", sql`${t.size} > 0 and ${t.size} <= ${sql.raw(String(MAX_AVATAR_BYTES))}`),
    check("avatars_mime_valid", sql`${t.mime} in ('image/jpeg', 'image/png', 'image/webp')`),
  ],
);

/**
 * Variantes de un producto (colores, modelos): qué fotos de artículo (en orden) y qué foto de
 * embalaje la representan. Un vídeo con variante usa solo esas fotos. Solo `src/server/variants.ts`
 * lee o escribe esta tabla, siempre después de comprobar el producto con `getProductFor`. Las fotos
 * de artículo van en una lista (sin clave ajena): una foto borrada deja de salir sola.
 */
export const productVariants = pgTable(
  "product_variants",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    productId: bigint("product_id", { mode: "number" })
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    articlePhotoIds: bigint("article_photo_ids", { mode: "number" }).array().notNull().default(sql`'{}'::bigint[]`),
    packagingPhotoId: bigint("packaging_photo_id", { mode: "number" }).references(() => productPhotos.id, { onDelete: "set null" }),
    createdBy: bigint("created_by", { mode: "number" }).notNull(),
    createdAt: instant("created_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("product_variants_product_name").on(t.productId, t.name),
    check("product_variants_name_length", sql`char_length(${t.name}) between 1 and 60`),
  ],
);

/**
 * Credenciales de terceros por persona (p. ej. Higgsfield). `secret_enc` es cifrado en sobre
 * (`src/lib/vault.ts`) ligado a `user_id:kind`. Solo `src/server/credentials.ts` la toca.
 * Sin clave ajena, igual que `products.created_by`: el dueño local (id 0) no tiene fila en `users`.
 */
export const credentials = pgTable(
  "credentials",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    userId: bigint("user_id", { mode: "number" }).notNull(),
    kind: text("kind").notNull(),
    secretEnc: text("secret_enc").notNull(),
    /** Datos no secretos que sí pueden verse (p. ej. el nombre de la cuenta conectada). */
    meta: jsonb("meta").notNull().default(sql`'{}'::jsonb`),
    createdAt: instant("created_at").notNull().defaultNow(),
    updatedAt: instant("updated_at").notNull().defaultNow(),
  },
  (t) => [unique("credentials_user_kind").on(t.userId, t.kind)],
);

/**
 * Libro de gasto: cada llamada de pago reserva antes de llamar y luego se liquida con el coste
 * real (o se libera si no llegó a gastar). Solo `src/server/spend.ts` la toca. Importes en
 * micro-dólares. Sin claves ajenas: un cargo no debe desaparecer al borrar un producto, y el
 * dueño local (id 0) no tiene fila en `users`.
 */
export const spendEntries = pgTable(
  "spend_entries",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    createdAt: instant("created_at").notNull().defaultNow(),
    settledAt: instant("settled_at"),
    userId: bigint("user_id", { mode: "number" }).notNull(),
    productId: bigint("product_id", { mode: "number" }),
    /** `claude` o `datos`. */
    provider: text("provider").notNull(),
    model: text("model"),
    stepKey: text("step_key").notNull(),
    /** `reserved`, `settled` o `released`. */
    status: text("status").notNull(),
    reservedMicros: bigint("reserved_micros", { mode: "number" }).notNull(),
    costMicros: bigint("cost_micros", { mode: "number" }),
    inputTokens: integer("input_tokens"),
    outputTokens: integer("output_tokens"),
    cacheReadTokens: integer("cache_read_tokens"),
    cacheWriteTokens: integer("cache_write_tokens"),
    detail: jsonb("detail"),
  },
  (t) => [index("spend_entries_created").on(t.createdAt), index("spend_entries_step").on(t.stepKey)],
);

/** Documentos de reglas que el dueño puede editar (p. ej. el criterio de ángulos de venta). Solo `src/server/rules.ts` los toca. */
export const ruleDocs = pgTable("rule_docs", {
  slug: text("slug").primaryKey(),
  title: text("title").notNull(),
  description: text("description").notNull(),
  position: integer("position").notNull().default(0),
});

/**
 * Cada guardado de una regla es una versión nueva; la vigente es la de número más alto y las
 * anteriores no se tocan. `created_by` es nulo cuando guarda el dueño local (id 0, sin fila en `users`)
 * o cuando es la versión 1 sembrada desde `reglas/`. Sin claves ajenas, igual que el libro de gasto.
 */
export const ruleVersions = pgTable(
  "rule_versions",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    slug: text("slug").notNull(),
    version: integer("version").notNull(),
    body: text("body").notNull(),
    note: text("note").notNull().default(""),
    createdBy: bigint("created_by", { mode: "number" }),
    createdAt: instant("created_at").notNull().defaultNow(),
  },
  (t) => [unique("rule_versions_slug_version").on(t.slug, t.version)],
);

/**
 * Pasos de los trabajos en segundo plano: una fila por paso, con clave única, que se confirma
 * antes de tocar un servicio externo. Un paso hecho guarda su resultado y no se vuelve a
 * ejecutar. `payload` son los datos con los que se encoló el trabajo (lo que hace falta para
 * volver a encolarlo); un paso que no viene de un trabajo encolado no lo tiene. Solo `src/jobs/`
 * la toca. Sin claves ajenas, igual que el libro de gasto.
 */
export const jobSteps = pgTable(
  "job_steps",
  {
    key: text("key").primaryKey(),
    jobName: text("job_name").notNull(),
    userId: bigint("user_id", { mode: "number" }).notNull(),
    productId: bigint("product_id", { mode: "number" }),
    /** `pending`, `queued`, `running`, `done`, `failed` o `paused_cap`. */
    status: text("status").notNull(),
    attempts: integer("attempts").notNull().default(0),
    payload: jsonb("payload"),
    result: jsonb("result"),
    error: text("error"),
    startedAt: instant("started_at"),
    /** Última señal de vida del proceso que lo ejecuta; se renueva mientras el paso está en marcha. */
    heartbeatAt: instant("heartbeat_at"),
    finishedAt: instant("finished_at"),
    updatedAt: instant("updated_at").notNull().defaultNow(),
  },
  (t) => [index("job_steps_status").on(t.status)],
);

/**
 * Conexiones de Higgsfield a medio hacer: una fila por cada «Conectar» pulsado, hasta que vuelve
 * la persona (o caduca a los 10 minutos). Se guarda la huella del `state`, nunca el `state`, y el
 * verificador PKCE cifrado y ligado a la persona y a esa huella. Un `state` vale una sola vez
 * (`delete … returning`). Solo `src/connectors/higgsfield/oauth.ts` la toca. Sin clave ajena,
 * igual que `credentials`.
 */
export const oauthPending = pgTable(
  "oauth_pending",
  {
    stateHash: text("state_hash").primaryKey(),
    userId: bigint("user_id", { mode: "number" }).notNull(),
    verifierEnc: text("verifier_enc").notNull(),
    createdAt: instant("created_at").notNull().defaultNow(),
    expiresAt: instant("expires_at").notNull(),
  },
  (t) => [index("oauth_pending_user").on(t.userId)],
);

/**
 * Sonda periódica de cada conexión de Higgsfield (cuánto dura el permiso, si refrescar funciona).
 * Nunca guarda permisos: solo si fue bien, si hubo refresco y un detalle corto.
 * Solo `src/server/higgsfield.ts` la toca.
 */
export const higgsfieldProbeLog = pgTable(
  "higgsfield_probe_log",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    at: instant("at").notNull().defaultNow(),
    userId: bigint("user_id", { mode: "number" }).notNull(),
    ok: boolean("ok").notNull(),
    refreshed: boolean("refreshed").notNull(),
    detail: text("detail"),
  },
  (t) => [index("higgsfield_probe_log_user").on(t.userId, t.at)],
);

/**
 * Archivos ya subidos al Higgsfield de cada persona, por su huella SHA-256: el mismo archivo de
 * la misma persona no se sube dos veces. Solo `src/server/higgsfield.ts` la toca. Sin clave ajena,
 * igual que `credentials`.
 */
export const higgsfieldMedia = pgTable(
  "higgsfield_media",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    userId: bigint("user_id", { mode: "number" }).notNull(),
    sha256: text("sha256").notNull(),
    /** `image` o `video`. */
    type: text("type").notNull(),
    mediaId: text("media_id").notNull(),
    createdAt: instant("created_at").notNull().defaultNow(),
  },
  (t) => [
    unique("higgsfield_media_user_sha256").on(t.userId, t.sha256),
    check("higgsfield_media_type_valid", sql`${t.type} in ('image', 'video')`),
  ],
);

/**
 * Lotes: una lista de vídeos (de uno o varios productos) que se trabajan a la vez. Lo ve quien lo
 * creó y el dueño; dentro, cada persona solo ve los vídeos de los productos que ve. Solo
 * `src/server/videos/` toca esta tabla. `created_by` sin clave ajena, igual que en `videos`.
 */
export const batches = pgTable(
  "batches",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    name: text("name").notNull(),
    createdBy: bigint("created_by", { mode: "number" }).notNull(),
    createdAt: instant("created_at").notNull().defaultNow(),
    /** «Desglosar al subir»: pedir el desglose de cada vídeo en cuanto su referencia está lista. */
    autoAnalyze: boolean("auto_analyze").notNull().default(true),
    /**
     * «Enviar lote» (`src/server/videos/lote.ts`): `borrador` → `preguntas` → `imagenes` →
     * `revision_imagenes` → `clips` → `listo` (clips hechos; se montan en el Mac) → `montado` (cada
     * montaje terminado o fallido con su motivo), o `pausado` (con `pause`) por saldo, precio o un fallo.
     */
    status: text("status").notNull().default("borrador"),
    /** El total que autorizó quien envió el lote (imágenes + estimación de los clips), en créditos. */
    budgetCredits: integer("budget_credits"),
    /** Lo previsto por vídeo al confirmar: `{ [videoId]: { frame, clip } }`, en créditos. */
    estimates: jsonb("estimates").$type<Record<string, { frame: number; clip: number }>>(),
    /** Por qué está en pausa y desde qué estado (`from`); `null` si no lo está. */
    pause: jsonb("pause").$type<{
      kind: "saldo" | "precio" | "presupuesto" | "fallo";
      reason: string;
      from: string;
      /** Créditos de más que hay que autorizar para seguir (precio o presupuesto). */
      extraCredits: number;
      /** El vídeo que lo causó, si es uno (para «Saltar»). */
      videoId: number | null;
      /** Precio nuevo de ese vídeo, si la pausa es por precio. */
      kindOf: "frame" | "clip" | null;
      quoted: number | null;
    }>(),
    sentAt: instant("sent_at"),
    /** Cuándo se confirmó el presupuesto: lo que se pide desde entonces cuenta contra él. */
    confirmedAt: instant("confirmed_at"),
    /** Último «Continuar»: lo que falló antes se puede volver a pedir. */
    resumedAt: instant("resumed_at"),
    /** Reserva de quien está avanzando el lote (un solo avance a la vez). */
    advancingAt: instant("advancing_at"),
    /** Imágenes iniciales por vídeo (1–4) para los vídeos del lote que no piden otra cifra. Por defecto 1. */
    frameCount: integer("frame_count").notNull().default(1),
    /**
     * Con todo respondido, el presupuesto se autoriza solo (sin «Confirmar»): «Enviar lote» ya lo
     * autoriza. Desde la migración 0040 todos los lotes están en `true`.
     */
    autoConfirm: boolean("auto_confirm").notNull().default(true),
    /** «Traducción» de todo el lote marcada en el borrador (29/11/2026). Solo se guarda: manda la de cada vídeo (`videos.dub_dialogue`). */
    dubDialogue: boolean("dub_dialogue").notNull().default(false),
  },
  (t) => [
    index("batches_created_by").on(t.createdBy, t.createdAt),
    index("batches_status").on(t.status),
    check(
      "batches_status_valid",
      sql`${t.status} in ('borrador', 'preguntas', 'imagenes', 'revision_imagenes', 'clips', 'listo', 'montado', 'pausado')`,
    ),
    check("batches_budget_valid", sql`${t.budgetCredits} is null or ${t.budgetCredits} >= 0`),
  ],
);

/**
 * Lo que un lote dice de uno de sus productos: las «Indicaciones para los vídeos de {producto}»
 * (llegan al desglose de cada vídeo de ese producto en ese lote) y la «Edición de referencia» del
 * grupo (la que usan los vídeos del grupo que no tienen la suya). La fila existe mientras tenga
 * alguna de las dos. Solo `src/server/videos/` toca esta tabla.
 */
export const batchProducts = pgTable(
  "batch_products",
  {
    batchId: bigint("batch_id", { mode: "number" })
      .notNull()
      .references(() => batches.id, { onDelete: "cascade" }),
    productId: bigint("product_id", { mode: "number" })
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    notes: text("notes"),
    /** «Edición de referencia» del grupo: un enlace admitido (como `videos.edit_reference_url`) o `null`. */
    editReferenceUrl: text("edit_reference_url"),
    /**
     * Cómo se genera la réplica en los vídeos del grupo (`src/lib/clip-models.ts`); `null`: sin
     * elección del grupo. Pasa a los vídeos del grupo que no tienen una propia.
     */
    clipModel: text("clip_model"),
    updatedAt: instant("updated_at").notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.batchId, t.productId] }),
    check(
      "batch_products_clip_model_valid",
      sql`${t.clipModel} is null or ${t.clipModel} in ('auto', 'seedance_2_5', 'seedance_2_6', 'hf_mult_motion_control', 'hf_mult_replace_object', 'wan3_0_prime', 'happy_wan_prime', 'muse_video_2_0')`,
    ),
    check("batch_products_notes_length", sql`${t.notes} is null or char_length(${t.notes}) between 1 and 4000`),
    check(
      "batch_products_edit_reference_url_valid",
      sql`${t.editReferenceUrl} is null or (char_length(${t.editReferenceUrl}) <= 2000 and ${t.editReferenceUrl} like 'https://%')`,
    ),
    check("batch_products_not_empty", sql`${t.notes} is not null or ${t.editReferenceUrl} is not null or ${t.clipModel} is not null`),
  ],
);

/**
 * Vídeos de un producto: cada uno parte de un vídeo de referencia y lo continúa (y lo paga, con
 * su Higgsfield) solo quien lo creó. Solo `src/server/videos/` toca esta tabla y las dos
 * siguientes, y siempre después de comprobar el producto con `getProductFor`. `created_by` sin
 * clave ajena, igual que `products.created_by`.
 */
/** Tope de una canción guardada (la mayor de la biblioteca real pesa 13 MB). */
export const MAX_SONG_BYTES = 25 * 1024 * 1024;
/** Lo más que pesa un vídeo montado (`edits.data`). */
export const MAX_EDIT_BYTES = 200 * 1024 * 1024;
/** Lo más largo de cada rótulo del montaje. */
export const MAX_EDIT_TEXT = 200;

/**
 * Biblioteca de canciones, común a todas las personas: todos las ven y las eligen; solo el dueño
 * las sube, cambia o borra. Solo `src/server/songs.ts` lee o escribe esta tabla. El audio va en la
 * propia base de datos, como las fotos. `drop_ms` es el marcador humano del drop (el ancla que se
 * alinea con el primer fotograma del cuerpo) y `start_ms`, el segundo desde el que suena.
 */
export const songs = pgTable(
  "songs",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    title: text("title").notNull(),
    /** El número con el que se pide («canción 12»). Si no viene, la base de datos pone el siguiente (0106_numerar_canciones). */
    number: integer("number"),
    /** Secciones o carpetas de la biblioteca («navideñas», «eiswerk»…). */
    sections: text("sections").array().notNull().default(sql`'{}'::text[]`),
    durationMs: integer("duration_ms").notNull(),
    sha256: text("sha256").notNull(),
    /** `audio/mpeg`, `audio/mp4` o `audio/wav`, según el contenido. */
    mime: text("mime").notNull(),
    size: integer("size").notNull(),
    data: bytea("data").notNull(),
    dropMs: integer("drop_ms"),
    startMs: integer("start_ms").notNull().default(0),
    /** Sin clave ajena: el dueño en el propio ordenador (id 0) no tiene fila en `users`. */
    createdBy: bigint("created_by", { mode: "number" }).notNull(),
    createdAt: instant("created_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("songs_sha256").on(t.sha256),
    check("songs_title_length", sql`char_length(${t.title}) between 1 and 200`),
    check("songs_size_valid", sql`${t.size} > 0 and ${t.size} <= ${sql.raw(String(MAX_SONG_BYTES))}`),
    check("songs_mime_valid", sql`${t.mime} in ('audio/mpeg', 'audio/mp4', 'audio/wav')`),
    check("songs_duration_valid", sql`${t.durationMs} > 0`),
    check("songs_drop_valid", sql`${t.dropMs} is null or (${t.dropMs} >= 0 and ${t.dropMs} <= ${t.durationMs})`),
    check("songs_start_valid", sql`${t.startMs} >= 0 and ${t.startMs} <= ${t.durationMs}`),
    check("songs_number_valid", sql`${t.number} is null or ${t.number} > 0`),
  ],
);

/** Letra y alineación de la canción personalizada; se borran con su audio. */
export const songLyrics = pgTable("song_lyrics", {
  songId: bigint("song_id", { mode: "number" }).primaryKey().references(() => songs.id, { onDelete: "cascade" }),
  lyrics: text("lyrics").notNull(),
  sections: jsonb("sections").$type<string[]>().notNull(),
  words: jsonb("words").$type<Array<{ word: string; startMs: number; endMs: number }>>().notNull(),
});

export const videos = pgTable(
  "videos",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    productId: bigint("product_id", { mode: "number" })
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    createdBy: bigint("created_by", { mode: "number" }).notNull(),
    title: text("title").notNull(),
    /** `none`, `uploading`, `processing`, `ready` o `failed`. */
    referenceStatus: text("reference_status").notNull().default("none"),
    /** Por qué falló la referencia, en español y apto para la persona. */
    referenceError: text("reference_error"),
    /** `file` (subida desde el navegador) o `link` (descargada por el agente del Mac). */
    referenceSource: text("reference_source"),
    referenceUrl: text("reference_url"),
    referenceDurationMs: integer("reference_duration_ms"),
    referenceWidth: integer("reference_width"),
    referenceHeight: integer("reference_height"),
    /** El recorte normalizado, ya subido al Higgsfield de quien creó el vídeo. */
    referenceMediaId: text("reference_media_id"),
    /**
     * El vídeo de referencia ENTERO en el almacén (`referencias/<vídeo>/<subida>.<ext>`), guardado al
     * prepararlo: sin «referencia de edición», la edición se copia de él (`edits.ts`). `null` en los de
     * antes del 23/11/2026 (entonces se usa su enlace, si lo hay) o sin almacén.
     */
    referenceStorageKey: text("reference_storage_key"),
    /** Tramo de la referencia que se usa: su duración, con tope de 30 s. */
    segmentDurationMs: integer("segment_duration_ms"),
    /** Cortes de plano dentro del tramo, en milisegundos. */
    cutsMs: jsonb("cuts_ms").$type<number[]>(),
    /** Si se borra la foto, la elección se queda vacía. */
    avatarPhotoId: bigint("avatar_photo_id", { mode: "number" }).references(() => productPhotos.id, { onDelete: "set null" }),
    environmentPhotoId: bigint("environment_photo_id", { mode: "number" }).references(() => productPhotos.id, {
      onDelete: "set null",
    }),
    /**
     * Quién sale: `elegido` (el avatar de `avatar_photo_id`), `biblioteca` (el avatar de la
     * biblioteca `avatar_library_id`), `automatico` (lo elige el desglose, parecido a la persona de
     * la referencia), `sin_sustitucion` (se conservan las personas de la referencia) o `nadie`.
     * Solo con `elegido` hay foto de avatar y solo con `biblioteca`, avatar de la biblioteca.
     */
    avatarMode: text("avatar_mode").notNull().default("elegido"),
    /** El avatar de la biblioteca (con `avatarMode = biblioteca`). */
    avatarLibraryId: bigint("avatar_library_id", { mode: "number" }).references(() => avatars.id, { onDelete: "set null" }),
    /** La variante del producto; `null`: las fotos de siempre del producto. */
    variantId: bigint("variant_id", { mode: "number" }).references(() => productVariants.id, { onDelete: "set null" }),
    postDescription: text("post_description"),
    /** `replicar` (por defecto), `adaptacion_concepto`, `solo_gancho`, `desde_cero` o `adaptar_referencia` (idea opcional). */
    kind: text("kind").notNull().default("replicar"),
    /**
     * «Qué adaptación quieres» (máx. 12.000 caracteres). Solo cuenta con `kind = adaptacion_concepto`;
     * si se pasa a `replicar` se conserva sin usarse, para no perderla por un clic.
     */
    conceptSnapshot: jsonb("concept_snapshot").$type<import("@/lib/concept-snapshot").ConceptSnapshot>(),
    adaptedFrom: jsonb("adapted_from").$type<import("@/server/videos/adaptacion-cuentas").AdaptedFrom>(),
    adaptation: text("adaptation"),
    /**
     * Duración del gancho en segundos (2–8). Solo cuenta con `kind = solo_gancho`: la referencia se
     * recorta a esa duración al prepararse (`segmentMsFor`).
     */
    hookSeconds: integer("hook_seconds").notNull().default(4),
    /**
     * Los cuerpos (`product_bodies.id`) que se pegan detrás del gancho, en orden. Solo cuentan con
     * `kind = solo_gancho` o `adaptacion_concepto`. Sin clave ajena (es una lista): un cuerpo desmarcado deja de salir.
     */
    bodyClipTrims: jsonb("body_clip_trims").$type<Record<string, { fromS: number; toS: number; automatic?: true }>>().notNull().default({}),
    bodyClipIds: jsonb("body_clip_ids").$type<number[]>().notNull().default([]),
    /** Prompt de la imagen inicial (en inglés): lo propone el desglose y la persona lo puede cambiar. */
    imagePrompt: text("image_prompt"),
    /** Prompt del clip (en inglés, con `@Video1` y `@ImageN`). */
    videoPrompt: text("video_prompt"),
    /** Cómo usa el clip la imagen aprobada: `start_image` (primer fotograma) o `contextual_reference`. */
    frameUse: text("frame_use").notNull().default("start_image"),
    /** Resolución del clip: `480p` (por defecto), `720p` o `1080p`. */
    clipResolution: text("clip_resolution").notNull().default("480p"),
    /**
     * Sin elección (null o auto) se genera con Muse Video 2.0. Los trabajos conservan su modelo.
     */
    clipModel: text("clip_model").default("muse_video_2_0"),
    /** null: sin respuesta. false: eligió Muse. true: confirmó la emergencia para este vídeo. */
    seedanceConfirmed: boolean("seedance_confirmed"),
    /** La imagen inicial aprobada (un resultado de una generación `frame` de este vídeo). */
    approvedFrameResultId: bigint("approved_frame_result_id", { mode: "number" }).references(
      (): AnyPgColumn => generationResults.id,
      { onDelete: "set null" },
    ),
    /** El clip aprobado (un resultado de una generación `clip` de este vídeo). */
    approvedClipResultId: bigint("approved_clip_result_id", { mode: "number" }).references(
      (): AnyPgColumn => generationResults.id,
      { onDelete: "set null" },
    ),
    /**
     * Lo aprobado de cada sitio extra de la referencia (regla del 24/11/2026, `tramos.ts`): por tipo
     * de generación con su sitio («frame:1», «clip:1»…), el resultado aprobado. El primer sitio usa
     * `approvedFrameResultId` y `approvedClipResultId`.
     */
    tramoApprovals: jsonb("tramo_approvals").$type<Record<string, number>>().notNull().default({}),
    /**
     * El enlace pegado que este vídeo espera del Mac, o el último que falló (su tarea en
     * `agent_tasks`): es lo que enseña la pantalla. `null` si no hay ninguno. Mientras tanto, una
     * referencia que ya estaba lista sigue lista. Se vacía al entregarse el archivo o al subir uno.
     */
    linkTaskId: bigint("link_task_id", { mode: "number" }).references((): AnyPgColumn => agentTasks.id, { onDelete: "set null" }),
    /**
     * El desglose automático del lote no se pide para este vídeo hasta que se cambie (un duplicado
     * sin desglose válido que copiar: así no se gasta antes de editarlo).
     */
    skipAutoAnalysis: boolean("skip_auto_analysis").notNull().default(false),
    /** El lote al que pertenece, si se creó desde un lote. */
    batchId: bigint("batch_id", { mode: "number" }).references(() => batches.id, { onDelete: "set null" }),
    /** «Cambios específicos» para este vídeo (máx. 6.000 caracteres, varias líneas); llega al desglose. */
    note: text("note"),
    /**
     * Respuestas a las «Preguntas del lote» (`OwnerAnswer` en `brief.ts`). Las que llevan `inBrief`
     * llegan al desglose; cambiarlas deja el desglose por repetir.
     */
    ownerAnswers: jsonb("owner_answers")
      .$type<Array<{ key: string; question: string; answer: string; inBrief: boolean }>>()
      .notNull()
      .default([]),
    /** «Saltar este vídeo»: el envío automático del lote no lo toca. */
    autoSkipped: boolean("auto_skipped").notNull().default(false),
    /**
     * La canción elegida para el montaje (no cambia la generación). Si se borra la canción, el
     * vídeo vuelve a «Audio original» (`deleteSong` lo hace antes de borrarla).
     */
    songId: bigint("song_id", { mode: "number" }).references((): AnyPgColumn => songs.id, { onDelete: "set null" }),
    /** `original` (por defecto), `sin_cancion` (elegido en un vídeo por tomas: solo el sonido de los clips) o `cancion`. La canción elegida manda: con canción, siempre `cancion`. */
    audioMode: text("audio_mode").notNull().default("original"),
    /**
     * «Referencia de edición»: un enlace (de los sitios admitidos) a un vídeo cuyo montaje se
     * quiere imitar. Solo se guarda; lo usará el montador. `null` si no hay.
     */
    editReferenceUrl: text("edit_reference_url"),
    /**
     * Montaje automático en la nube (`src/server/videos/edits.ts`): `null` (nunca se pidió),
     * `en_marcha` (su montaje `edit_run_id` espera o se está haciendo), `hecho` (la última versión está
     * en `edits`) o `fallido` (con `edit_error`, apto para la persona).
     */
    editStatus: text("edit_status"),
    editError: text("edit_error"),
    /** Antiguo: la tarea del Mac del último montaje pedido cuando se montaba en el Mac (hasta el 23/11/2026). */
    editTaskId: bigint("edit_task_id", { mode: "number" }).references((): AnyPgColumn => agentTasks.id, { onDelete: "set null" }),
    /** El último montaje pedido (`edit_runs`). */
    review: jsonb("review").$type<import("@/server/videos/revisor").VideoReview>(),
    editRunId: bigint("edit_run_id", { mode: "number" }).references((): AnyPgColumn => editRuns.id, { onDelete: "set null" }),
    /** Rótulos del montaje (el principal y el CTA). Los propone el desglose; quien creó el vídeo o el dueño los cambia. */
    autoEditTexts: jsonb("auto_edit_texts").$type<{ main?: string; cta?: string }>().default({}),
    editMainText: text("edit_main_text"),
    editCtaText: text("edit_cta_text"),
    /**
     * «¿Qué quieres cambiar?» del montaje (`cambio-montaje.ts`): el cambio pedido que el próximo montaje aplica con
     * Claude (`pendiente`), los rótulos de la referencia ya cambiados que usan los montajes siguientes (`rotulos`) y
     * lo que se pidió antes (`cambios`).
     */
    editReview: text("edit_review").$type<"pendiente" | "aprobado" | "rechazado">(),
    editReviewReason: text("edit_review_reason"),
    editOverride: jsonb("edit_override").$type<EditOverride>(),
    /**
     * Imágenes iniciales por ronda que pidió el dueño en la tarjeta (1–4). `null`: las del lote o,
     * sin lote, 1 (regla fija del dueño: una imagen por vídeo salvo que pida más).
     */
    frameCount: integer("frame_count"),
    /**
     * «Traducción» (`doblaje.ts`): el montaje separa la voz de la música del «Audio original», dobla solo
     * la voz al idioma del producto con ElevenLabs y deja la canción igual. Solo con `true` (marcada en el borrador
     * del lote o en la tarjeta; apagada por defecto desde el 29/11/2026). Cambiarla con el vídeo ya montado rehace
     * solo el montaje (`remountForTranslation`).
     */
    dubDialogue: boolean("dub_dialogue"),
    /** País elegido al activar «Traducción» en el lote (`lib/mercados.ts`); `null`: el país y el idioma del producto. */
    targetCountry: text("target_country"),
    /**
     * Desde cuándo el vídeo va solo (`autopilot.ts`): desglose → imagen → clip → montaje sin botones.
     * Los vídeos nuevos nacen con la fecha; los de antes del 23/11/2026 quedan `null` hasta que quien
     * los creó los abre (así publicar no gasta créditos en vídeos viejos).
     */
    autoSince: instant("auto_since").defaultNow(),
    /** Por qué el flujo automático se ha parado en este vídeo (p. ej. sin saldo), apto para la persona; `null` si sigue. */
    autoStop: text("auto_stop"),
    /** Petición explícita del dueño; persiste mientras Pinterest prepara la nueva apertura. */
    ownerRedo: jsonb("owner_redo").$type<{ kind: "frame" | "clip"; afterId: number; sceneIndex?: number; clipIndices?: number[]; clipCorrection?: string; promptTries?: number }>(),
    createdAt: instant("created_at").notNull().defaultNow(),
    updatedAt: instant("updated_at").notNull().defaultNow(),
  },
  (t) => [
    index("videos_product").on(t.productId, t.createdAt),
    index("videos_song").on(t.songId),
    check("videos_target_country_valid", sql`${t.targetCountry} is null or ${t.targetCountry} in ('DE', 'FR', 'IT', 'AT', 'CH', 'US')`),
    check("videos_audio_mode_valid", sql`${t.audioMode} in ('cancion', 'original', 'sin_cancion')`),
    check("videos_audio_mode_song", sql`(${t.songId} is null) = (${t.audioMode} <> 'cancion')`),
    index("videos_reference_status").on(t.referenceStatus),
    index("videos_batch").on(t.batchId),
    index("videos_link_task").on(t.linkTaskId),
    check("videos_note_length", sql`${t.note} is null or char_length(${t.note}) <= 6000`),
    check("videos_edit_status_valid", sql`${t.editStatus} is null or ${t.editStatus} in ('en_marcha', 'hecho', 'fallido')`),
    check(
      "videos_edit_texts_length",
      sql`(${t.editMainText} is null or char_length(${t.editMainText}) <= ${sql.raw(String(MAX_EDIT_TEXT))}) and (${t.editCtaText} is null or char_length(${t.editCtaText}) <= ${sql.raw(String(MAX_EDIT_TEXT))})`,
    ),
    check(
      "videos_edit_reference_url_valid",
      sql`${t.editReferenceUrl} is null or (char_length(${t.editReferenceUrl}) <= 2000 and ${t.editReferenceUrl} like 'https://%')`,
    ),
    check("videos_kind_valid", sql`${t.kind} in ('replicar', 'adaptacion_concepto', 'solo_gancho', 'desde_cero', 'adaptar_referencia')`),
    check("videos_hook_seconds_valid", sql`${t.hookSeconds} between 2 and 8`),
    check("videos_adaptation_length", sql`${t.adaptation} is null or char_length(${t.adaptation}) <= 12000`),
    check("videos_avatar_mode_valid", sql`${t.avatarMode} in ('elegido', 'biblioteca', 'automatico', 'sin_sustitucion', 'nadie')`),
    check("videos_avatar_only_chosen", sql`${t.avatarMode} = 'elegido' or ${t.avatarPhotoId} is null`),
    check("videos_avatar_library_only_biblioteca", sql`${t.avatarMode} = 'biblioteca' or ${t.avatarLibraryId} is null`),
    index("videos_variant").on(t.variantId),
    check("videos_scratch_reference_valid", sql`${t.referenceStatus} <> 'not_required' or ((${t.kind} = 'desde_cero' or (${t.conceptSnapshot} is not null and ${t.kind} in ('adaptacion_concepto', 'solo_gancho'))) and ${t.referenceMediaId} is null and ${t.referenceUrl} is null and ${t.referenceStorageKey} is null)`),
    check("videos_reference_status_valid", sql`${t.referenceStatus} in ('none', 'uploading', 'processing', 'ready', 'failed', 'not_required')`),
    check("videos_reference_source_valid", sql`${t.referenceSource} is null or ${t.referenceSource} in ('file', 'link')`),
    check("videos_frame_use_valid", sql`${t.frameUse} in ('start_image', 'contextual_reference')`),
    check("videos_clip_resolution_valid", sql`${t.clipResolution} in ('480p', '720p', '1080p')`),
    check(
      "videos_clip_model_valid",
      sql`${t.clipModel} in ('auto', 'seedance_2_5', 'seedance_2_6', 'hf_mult_motion_control', 'hf_mult_replace_object', 'wan3_0_prime', 'happy_wan_prime', 'muse_video_2_0')`,
    ),
  ],
);

/** Fotogramas de la referencia (JPEG), en la propia base de datos. El vídeo en sí no se guarda. */
export const videoFrames = pgTable(
  "video_frames",
  {
    videoId: bigint("video_id", { mode: "number" })
      .notNull()
      .references(() => videos.id, { onDelete: "cascade" }),
    index: integer("index").notNull(),
    timeMs: integer("time_ms").notNull(),
    mime: text("mime").notNull(),
    size: integer("size").notNull(),
    data: bytea("data").notNull(),
  },
  (t) => [unique("video_frames_video_index").on(t.videoId, t.index)],
);

/** Tope de la pista de audio guardada de una referencia (AAC; 60 s a 128 kb/s son ~1 MB). */
export const MAX_REFERENCE_AUDIO_BYTES = 5 * 1024 * 1024;

/**
 * La pista de audio del vídeo de referencia (M4A/AAC, desde 0 y 60 s como mucho), sacada al
 * preparar la referencia: el vídeo no se guarda, y «Audio original» en el montaje es el audio de
 * la referencia (los clips de Seedance salen mudos). Una por vídeo; sin fila si la referencia no
 * trae audio o no se pudo sacar. Solo `src/server/videos/` toca esta tabla.
 */
export const videoReferenceAudio = pgTable(
  "video_reference_audio",
  {
    videoId: bigint("video_id", { mode: "number" })
      .primaryKey()
      .references(() => videos.id, { onDelete: "cascade" }),
    mime: text("mime").notNull(),
    size: integer("size").notNull(),
    durationMs: integer("duration_ms").notNull(),
    data: bytea("data").notNull(),
    createdAt: instant("created_at").notNull().defaultNow(),
  },
  (t) => [check("video_reference_audio_size", sql`${t.size} between 1 and ${sql.raw(String(MAX_REFERENCE_AUDIO_BYTES))}`)],
);

/**
 * Desgloses del vídeo de referencia hechos por Claude: cada «Repetir desglose» es una versión
 * nueva y las anteriores no se tocan. Como mucho uno en marcha por vídeo (índice único parcial).
 * `result` es el desglose validado (`Analysis` en `src/server/videos/analysis.ts`); el coste está
 * en el libro de gasto (`spend_entry_id`, sin clave ajena, igual que el libro).
 */
export const videoAnalyses = pgTable(
  "video_analyses",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    videoId: bigint("video_id", { mode: "number" })
      .notNull()
      .references(() => videos.id, { onDelete: "cascade" }),
    version: integer("version").notNull(),
    /** `queued`, `running`, `done`, `failed` o `paused` (esperando saldo). */
    status: text("status").notNull().default("queued"),
    /** Por qué falló o está en pausa, en español y apto para la persona. */
    error: text("error"),
    result: jsonb("result"),
    /** La referencia (recorte subido a Higgsfield) de la que sale el desglose: si el vídeo cambia de referencia, ya no vale. */
    referenceMediaId: text("reference_media_id"),
    exampleIds: jsonb("example_ids").$type<number[]>().notNull().default([]),
    ruleVersions: jsonb("rule_versions").$type<Record<string, number>>(),
    /**
     * Las indicaciones del vídeo con las que se hizo (copia de `videos`): si cambian después, el
     * desglose ya no vale, igual que con la referencia. `adaptation` solo con `adaptacion_concepto`.
     */
    kind: text("kind").notNull().default("replicar"),
    avatarMode: text("avatar_mode").notNull().default("elegido"),
    /**
     * El avatar y la variante con los que se hizo (copia de `videos`, sin clave ajena: es una
     * instantánea). Cambiarlos deja el desglose por repetir. `avatar_photo_id` solo con `elegido`
     * (los desgloses de antes de guardarlo lo tienen vacío y no se comparan) y `avatar_library_id`
     * solo con `biblioteca`.
     */
    avatarPhotoId: bigint("avatar_photo_id", { mode: "number" }),
    avatarLibraryId: bigint("avatar_library_id", { mode: "number" }),
    variantId: bigint("variant_id", { mode: "number" }),
    /** Con `automatico`: el avatar que eligió el código a partir del desglose; `null` si ninguno encaja (hay pregunta). */
    autoAvatarId: bigint("auto_avatar_id", { mode: "number" }).references(() => avatars.id, { onDelete: "set null" }),
    note: text("note"),
    adaptation: text("adaptation"),
    /** Duración del gancho con la que se hizo; solo con `solo_gancho`. */
    hookSeconds: integer("hook_seconds"),
    /** «Indicaciones» del lote para el producto del vídeo, si las había. */
    productNotes: text("product_notes"),
    /** Las respuestas del dueño a las preguntas del lote que llevaba (texto, como se mandó). */
    answers: text("answers"),
    /**
     * El modelo del clip para el que se escribió el prompt (ya resuelto, nunca `auto`). `null`: un
     * desglose de antes del 23/11/2026, escrito para Seedance.
     */
    clipModel: text("clip_model"),
    spendEntryId: bigint("spend_entry_id", { mode: "number" }),
    createdBy: bigint("created_by", { mode: "number" }).notNull(),
    createdAt: instant("created_at").notNull().defaultNow(),
    updatedAt: instant("updated_at").notNull().defaultNow(),
  },
  (t) => [
    unique("video_analyses_video_version").on(t.videoId, t.version),
    uniqueIndex("video_analyses_one_active")
      .on(t.videoId)
      .where(sql`${t.status} in ('queued', 'running', 'paused')`),
    index("video_analyses_status").on(t.status, t.updatedAt),
    check("video_analyses_status_valid", sql`${t.status} in ('queued', 'running', 'done', 'failed', 'paused')`),
    check("video_analyses_kind_valid", sql`${t.kind} in ('replicar', 'adaptacion_concepto', 'solo_gancho', 'desde_cero', 'adaptar_referencia')`),
    check("video_analyses_avatar_mode_valid", sql`${t.avatarMode} in ('elegido', 'biblioteca', 'automatico', 'sin_sustitucion', 'nadie')`),
  ],
);

/**
 * Generaciones en Higgsfield (imagen inicial `frame` o clip `clip`), una fila por ronda. La
 * intención se confirma aquí antes de llamar: `intent` → `submitting` (llamada en curso) →
 * `submitted` (identificadores guardados) → `done` | `failed`. `not_sent`: seguro que no llegó (no
 * gasta ronda, por eso queda fuera del índice único). `unknown`: no se sabe si llegó; se
 * reconcilia contra el historial de Higgsfield y nunca se reenvía sola. Los créditos son enteros.
 */
export const generations = pgTable(
  "generations",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    videoId: bigint("video_id", { mode: "number" })
      .notNull()
      .references(() => videos.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(),
    round: integer("round").notNull(),
    ownerOverride: boolean("owner_override").notNull().default(false),
    status: text("status").notNull().default("intent"),
    /** Quien paga (con su Higgsfield): siempre quien creó el vídeo. */
    userId: bigint("user_id", { mode: "number" }).notNull(),
    /** La cuenta de Higgsfield con la que se preparó y envió (`userId:kind`); sus trabajos solo se citan desde ella. */
    hfAccount: text("hf_account"),
    /** La petición tal cual se presupuestó y se envía (`HfImageRequest` o `HfVideoRequest`). */
    request: jsonb("request").notNull(),
    count: integer("count").notNull(),
    quotedCredits: integer("quoted_credits").notNull(),
    creditsSpent: integer("credits_spent"),
    /** Cobros del historial de la cuenta (`transactions`) atribuidos a esta generación; evita contarlos dos veces. */
    creditTx: jsonb("credit_tx").$type<string[]>(),
    jobIds: jsonb("job_ids").$type<string[]>().notNull().default([]),
    /** Por qué falló o no se envió, en español y apto para la persona. */
    error: text("error"),
    /** Por qué la persona rechazó esta ronda (una línea); hace falta para regenerar. */
    rejectReason: text("reject_reason"),
    /** La última respuesta de Higgsfield en crudo, recortada a 20 000 caracteres. */
    raw: jsonb("raw"),
    intentAt: instant("intent_at").notNull().defaultNow(),
    submitStartedAt: instant("submit_started_at"),
    submittedAt: instant("submitted_at"),
    finishedAt: instant("finished_at"),
    lastPolledAt: instant("last_polled_at"),
    /** Reserva del trabajo que descarga los resultados y hace las miniaturas (`video.finalizar`). */
    finalizingAt: instant("finalizing_at"),
    /**
     * Hasta cuándo se vuelve a mirar una generación `failed` por tope de una hora o porque
     * Higgsfield no encontraba sus trabajos: si terminan tarde, no se pierden.
     */
    recheckUntil: instant("recheck_until"),
    /**
     * En duda: trabajos del historial que se parecen pero no se pueden adoptar con seguridad
     * (`{ jobId, createdAt, model, thumbUrl }`), para que la persona elija si es uno de ellos.
     */
    candidates: jsonb("candidates").$type<Array<{ jobId: string; createdAt: string | null; model: string; thumbUrl: string | null; creditsSpent?: number }>>(),
    /** Quién y cuándo resolvió a mano una duda, y cómo (`adoptado` o `no_esta`). */
    resolvedBy: bigint("resolved_by", { mode: "number" }),
    resolvedAt: instant("resolved_at"),
    resolvedAs: text("resolved_as"),
  },
  (t) => [
    uniqueIndex("generations_video_kind_round")
      .on(t.videoId, t.kind, t.round)
      .where(sql`${t.status} <> 'not_sent'`),
    // Como mucho una en marcha o en duda por tipo y vídeo.
    uniqueIndex("generations_one_active")
      .on(t.videoId, t.kind)
      .where(sql`${t.status} in ('intent', 'submitting', 'submitted', 'unknown')`),
    index("generations_status").on(t.status),
    index("generations_video_kind").on(t.videoId, t.kind, t.id),
    index("generations_job_ids").using("gin", t.jobIds),
    // `frame:N`, `clip:N`, `upscale:N`: los del sitio N de la referencia (N ≥ 1; ver `tramos.ts`).
    check("generations_kind_valid", sql`${t.kind} ~ '^(frame|clip|upscale)(:[1-9][0-9]?)?$'`),
    check(
      "generations_status_valid",
      sql`${t.status} in ('intent', 'submitting', 'submitted', 'done', 'failed', 'not_sent', 'unknown')`,
    ),
    check("generations_count_valid", sql`${t.count} between 1 and 12`),
    check("generations_round_valid", sql`${t.round} >= 1`),
    check("generations_resolved_as_valid", sql`${t.resolvedAs} is null or ${t.resolvedAs} in ('adoptado', 'no_esta')`),
    check("generations_credits_valid", sql`${t.quotedCredits} >= 0 and (${t.creditsSpent} is null or ${t.creditsSpent} >= 0)`),
  ],
);

/** Un resultado por trabajo de una generación, con su miniatura (JPEG) en la propia base de datos. */
export const generationResults = pgTable(
  "generation_results",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    generationId: bigint("generation_id", { mode: "number" })
      .notNull()
      .references(() => generations.id, { onDelete: "cascade" }),
    index: integer("index").notNull(),
    jobId: text("job_id").notNull(),
    ok: boolean("ok").notNull(),
    url: text("url"),
    error: text("error"),
    thumbMime: text("thumb_mime"),
    thumb: bytea("thumb"),
  },
  (t) => [unique("generation_results_generation_index").on(t.generationId, t.index), unique("generation_results_job").on(t.jobId)],
);

/**
 * Subidas por trozos de un vídeo de referencia. El identificador es aleatorio y es también el
 * nombre del archivo temporal; `received` cuenta los trozos ya escritos. La sube la persona
 * (`user_id`, siempre quien creó el vídeo) o, en su nombre, una tarea del agente del Mac
 * (`agent_task_id`; si la tarea se borra, su sesión también). Las de más de 24 h se borran con su
 * archivo.
 */
export const uploadSessions = pgTable(
  "upload_sessions",
  {
    id: text("id").primaryKey(),
    videoId: bigint("video_id", { mode: "number" })
      .notNull()
      .references(() => videos.id, { onDelete: "cascade" }),
    userId: bigint("user_id", { mode: "number" }).notNull(),
    /** La tarea del Mac que entrega el archivo (enlace pegado); `null` si lo sube la persona. */
    agentTaskId: bigint("agent_task_id", { mode: "number" }).references((): AnyPgColumn => agentTasks.id, { onDelete: "cascade" }),
    filename: text("filename").notNull(),
    /** Lo anuncia el navegador al empezar. El Mac no sabe el tamaño hasta descargar: `null`. */
    totalBytes: integer("total_bytes"),
    received: integer("received").notNull().default(0),
    /** Tipo comprobado por el contenido del primer trozo. */
    mime: text("mime"),
    createdAt: instant("created_at").notNull().defaultNow(),
  },
  (t) => [
    index("upload_sessions_video").on(t.videoId),
    index("upload_sessions_created").on(t.createdAt),
    index("upload_sessions_agent_task").on(t.agentTaskId),
  ],
);

/**
 * Biblioteca de clips: copia en caché del historial de vídeos de Higgsfield de cada persona (una
 * fila por persona y trabajo), para que la pantalla cargue al instante. Solo guarda direcciones
 * `https` de `*.cloudfront.net` (`servableClipUrl`). `video_id` marca los clips que salieron de un
 * vídeo de PRINCIPAL. Solo `src/server/videos/` toca esta tabla y la siguiente. `user_id` sin
 * clave ajena, igual que `credentials`.
 */
export const libraryClips = pgTable(
  "library_clips",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    userId: bigint("user_id", { mode: "number" }).notNull(),
    /** El `job_id` de Higgsfield (el `id` de la entrada del historial). */
    jobId: text("job_id").notNull(),
    /** Miniatura (`results.minUrl`), si es servible. */
    thumbUrl: text("thumb_url"),
    /** El vídeo (`results.rawUrl`). */
    videoUrl: text("video_url").notNull(),
    model: text("model").notNull().default(""),
    /** Cuándo se generó en Higgsfield (`createdAt`). */
    createdAtHf: instant("created_at_hf").notNull(),
    /**
     * Principio del prompt (máx. 300 caracteres, recortado en `library.ts`), para reconocer el
     * clip. Sin CHECK: es texto de fuera y un recuento distinto no debe tumbar la actualización.
     */
    prompt: text("prompt"),
    /** El vídeo de PRINCIPAL del que salió, si su trabajo coincide con un resultado de una generación. */
    videoId: bigint("video_id", { mode: "number" }).references((): AnyPgColumn => videos.id, { onDelete: "set null" }),
    /** Última vez que se vio en el historial. */
    fetchedAt: instant("fetched_at").notNull().defaultNow(),
    detectedProductId: bigint("detected_product_id", { mode: "number" }).references(() => products.id, { onDelete: "set null" }),
    classifiedRole: text("classified_role"),
    confidence: integer("confidence"),
    classifiedAt: instant("classified_at"),
    classificationMethod: text("classification_method"),
  },
  (t) => [
    unique("library_clips_user_job").on(t.userId, t.jobId),
    index("library_clips_user_created").on(t.userId, t.createdAtHf, t.id),
  ],
);

/**
 * Cuerpos de un producto: clips de la biblioteca marcados para pegarse detrás de un gancho
 * (`videos.body_clip_ids`). Los ve quien ve el producto; cada persona marca solo sus propios clips.
 * `created_by` sin clave ajena, igual que `products.created_by`.
 */
export const productBodies = pgTable(
  "product_bodies",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    productId: bigint("product_id", { mode: "number" })
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    libraryClipId: bigint("library_clip_id", { mode: "number" })
      .notNull()
      .references(() => libraryClips.id, { onDelete: "cascade" }),
    /** Nombre corto para reconocerlo en el selector (1–60 caracteres). */
    label: text("label").notNull(),
    auto: boolean("auto").notNull().default(false),
    createdBy: bigint("created_by", { mode: "number" }).notNull(),
    createdAt: instant("created_at").notNull().defaultNow(),
  },
  (t) => [
    unique("product_bodies_product_clip").on(t.productId, t.libraryClipId),
    index("product_bodies_clip").on(t.libraryClipId),
    check("product_bodies_label_length", sql`char_length(${t.label}) between 1 and 60`),
  ],
);

/**
 * Programas del Mac («agentes»): descargan los enlaces pegados, que la nube no puede alcanzar.
 * Cada uno entra con una ficha que se enseña una sola vez; aquí solo queda su huella SHA-256. El
 * programa es de quien creó la ficha y solo atiende sus tareas. Solo `src/server/agent.ts` toca
 * esta tabla. `created_by` sin clave ajena, igual que en `videos`.
 */
export const agents = pgTable(
  "agents",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    name: text("name").notNull(),
    tokenHash: text("token_hash").notNull().unique(),
    createdBy: bigint("created_by", { mode: "number" }).notNull(),
    createdAt: instant("created_at").notNull().defaultNow(),
    /** Último latido; «conectado» es uno en los últimos 90 segundos. */
    lastSeenAt: instant("last_seen_at"),
    /** Lo que el programa dice de sí mismo en cada latido. */
    /** `claude`: la versión de Claude Code si tiene sesión y hace las llamadas del dueño (1.8.0); si no, `null`. */
    info: jsonb("info").$type<{ version: string; ytDlp: string | null; claude?: string | null; claudeMotivo?: string | null; codex?: string | null }>(),
    revokedAt: instant("revoked_at"),
  },
  (t) => [index("agents_created_by").on(t.createdBy)],
);

/**
 * Tareas para el programa del Mac. `link_download`: descargar el enlace pegado como referencia de
 * un vídeo (`videoId`) y entregar el archivo por una sesión de `upload_sessions`. `song_download`:
 * descargar el audio (MP3) de un enlace pegado en «Canciones» (sin vídeo) y entregarlo por la
 * subida propia de la tarea (`uploadId`, `uploadReceived`); al terminar crea la canción (`songId`). `queued` → `leased` (un Mac la tiene reservada y
 * la mantiene con latidos) → `done` | `failed`; una reserva sin latido vuelve a `queued` hasta
 * agotar los intentos. `montaje`: montar el vídeo `videoId` en el Mac con la «ficha de montaje»
 * (`payload`, hecha en el servidor) y entregar el MP4 por la subida propia de la tarea, como una
 * canción; al terminar queda en `edits`. Como mucho una tarea viva de cada tipo por vídeo. `error` es el detalle técnico, solo
 * para el dueño: a la persona se le enseña un texto fijo en el vídeo. La escribe
 * `src/server/agent.ts`; la capa de vídeos solo cancela la tarea viva de un vídeo y lee su enlace,
 * por `src/server/agent-tasks.ts`.
 */
export const agentTasks = pgTable(
  "agent_tasks",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    kind: text("kind").notNull().default("link_download"),
    /** El vídeo cuya referencia trae (`link_download`) o que monta (`montaje`); `null` en una canción. */
    videoId: bigint("video_id", { mode: "number" }).references(() => videos.id, { onDelete: "cascade" }),
    /** La canción que creó (`song_download` terminada); `null` mientras tanto o si se borró. */
    songId: bigint("song_id", { mode: "number" }).references((): AnyPgColumn => songs.id, { onDelete: "set null" }),
    /**
     * La sesión de subida de la reserva en curso de una canción (cada reserva abre una nueva) y
     * cuántos trozos han llegado. El archivo vive en la carpeta temporal de subidas.
     */
    uploadId: text("upload_id"),
    uploadReceived: integer("upload_received").notNull().default(0),
    /** La ficha de montaje (`EditSpec` en `src/server/videos/edits.ts`) de una tarea `montaje`. */
    payload: jsonb("payload"),
    url: text("url").notNull(),
    status: text("status").notNull().default("queued"),
    /** Quien pegó el enlace (quien creó el vídeo): la atiende un Mac suyo. */
    createdBy: bigint("created_by", { mode: "number" }).notNull(),
    /** El Mac que la tiene reservada (o el último que la tuvo). */
    agentId: bigint("agent_id", { mode: "number" }).references(() => agents.id),
    leaseExpiresAt: instant("lease_expires_at"),
    /** Cuándo se reservó por última vez: una reserva no dura más de 30 minutos, con latidos o sin ellos. */
    leasedAt: instant("leased_at"),
    /** Veces que se ha reservado. */
    attempts: integer("attempts").notNull().default(0),
    /**
     * Reintento automático: `link_download`, 0..3 (`MAX_LINK_RETRIES`); `claude_code`,
     * 0..2 cortes de ejecución recuperados conservando el mensaje (`MAX_MAC_RETRIES`).
     */
    autoRetry: integer("auto_retry").notNull().default(0),
    /** Un reintento automático no se reserva antes de esta hora (`null`: en cuanto haya un Mac). */
    availableAt: instant("available_at"),
    error: text("error"),
    createdAt: instant("created_at").notNull().defaultNow(),
    updatedAt: instant("updated_at").notNull().defaultNow(),
  },
  (t) => [
    index("agent_tasks_queue").on(t.status, t.createdBy, t.id),
    uniqueIndex("agent_tasks_one_active_per_video")
      .on(t.videoId)
      .where(sql`${t.kind} = 'link_download' and ${t.status} in ('queued', 'leased')`),
    uniqueIndex("agent_tasks_one_active_montaje")
      .on(t.videoId)
      .where(sql`${t.kind} = 'montaje' and ${t.status} in ('queued', 'leased')`),
    uniqueIndex("agent_tasks_one_active_song_link")
      .on(t.createdBy, t.url)
      .where(sql`${t.kind} = 'song_download' and ${t.status} in ('queued', 'leased')`),
    uniqueIndex("agent_tasks_one_active_media_fetch")
      .on(t.url)
      .where(sql`${t.kind} = 'media_fetch' and ${t.status} in ('queued', 'leased')`),
    uniqueIndex("agent_tasks_one_active_market_data")
      .on(t.url)
      .where(sql`${t.kind} = 'market_data' and ${t.status} in ('queued', 'leased')`),
    uniqueIndex("agent_tasks_one_active_profile_fetch")
      .on(t.url)
      .where(sql`${t.kind} = 'profile_fetch' and ${t.status} in ('queued', 'leased')`),
    uniqueIndex("agent_tasks_one_active_pinterest_search")
      .on(t.url)
      .where(sql`${t.kind} = 'pinterest_search' and ${t.status} in ('queued', 'leased')`),
    check("agent_tasks_kind_valid", sql`${t.kind} in ('link_download', 'song_download', 'montaje', 'media_fetch', 'profile_fetch', 'pinterest_search', 'market_data', 'claude_code', 'phone_publish', 'phone_screen', 'url_download')`),
    // Una referencia y un montaje son siempre de un vídeo; una canción, de ninguno.
    check("agent_tasks_target_valid", sql`(${t.kind} in ('link_download', 'montaje')) = (${t.videoId} is not null)`),
    check("agent_tasks_status_valid", sql`${t.status} in ('queued', 'leased', 'done', 'failed')`),
    // Una tarea reservada siempre dice quién la tiene y hasta cuándo.
    check("agent_tasks_lease_complete", sql`${t.status} <> 'leased' or (${t.agentId} is not null and ${t.leaseExpiresAt} is not null)`),
  ],
);

/**
 * Vídeos montados en el Mac (`src/server/videos/edits.ts`): una versión por montaje terminado
 * («Volver a montar» añade otra). El MP4 va en la propia base de datos (máx. 200 MB), con su
 * duración (medida aquí con ffprobe) y la autocomprobación del montador. Solo `src/server/videos/`
 * toca esta tabla.
 */
export const edits = pgTable(
  "edits",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    videoId: bigint("video_id", { mode: "number" })
      .notNull()
      .references(() => videos.id, { onDelete: "cascade" }),
    version: integer("version").notNull(),
    size: integer("size").notNull(),
    /** El MP4 en la base de datos: solo los montajes antiguos o si no hay almacén de objetos. */
    data: bytea("data"),
    /** Dónde está el MP4 en el almacén de objetos (`montajes/<vídeo>/<montaje>.mp4`). */
    storageKey: text("storage_key"),
    durationMs: integer("duration_ms").notNull(),
    /** Resumen de la autocomprobación del montador (planos, cortes en beat, avisos). */
    selfCheck: jsonb("self_check"),
    /** El montaje (`edit_runs`) que lo hizo, o la tarea del Mac en los antiguos (sin clave ajena: es un apunte). */
    taskId: bigint("task_id", { mode: "number" }),
    createdAt: instant("created_at").notNull().defaultNow(),
  },
  (t) => [
    unique("edits_video_version").on(t.videoId, t.version),
    check("edits_size_valid", sql`${t.size} > 0 and ${t.size} <= ${sql.raw(String(MAX_EDIT_BYTES))}`),
    check("edits_version_valid", sql`${t.version} >= 1`),
    check("edits_duration_valid", sql`${t.durationMs} > 0`),
    check("edits_content_present", sql`${t.data} is not null or ${t.storageKey} is not null`),
  ],
);

/**
 * Copia propia en el almacén de objetos (`src/lib/object-store.ts`) de cada vídeo o imagen que
 * genera Higgsfield: una fila por trabajo (`job_id`, el mismo de `generation_results` y de
 * `library_clips`). `src/server/media/archive.ts` la crea sola para todo lo que aparece en esas
 * dos tablas y la copia en segundo plano, con reintentos: `pending` → `done` | `failed`. Las claves
 * del almacén salen del trabajo, así que repetir una copia sustituye los mismos archivos.
 */
export const storedMedia = pgTable(
  "stored_media",
  {
    jobId: text("job_id").primaryKey(),
    /** `video` o `image`. */
    kind: text("kind").notNull(),
    /** De dónde se copia (dirección de Higgsfield). */
    sourceUrl: text("source_url").notNull(),
    status: text("status").notNull().default("pending"),
    attempts: integer("attempts").notNull().default(0),
    /** No se intenta antes de esta hora (reintentos espaciados). */
    nextAttemptAt: instant("next_attempt_at").notNull().defaultNow(),
    /** Reserva de quien la está copiando (otra copia no la toca hasta que caduque). */
    claimedUntil: instant("claimed_until"),
    /** Claves en el almacén: el archivo tal cual, la miniatura (JPEG) y la vista ligera (MP4 pequeño o JPEG). */
    originalKey: text("original_key"),
    thumbKey: text("thumb_key"),
    previewKey: text("preview_key"),
    mime: text("mime"),
    size: bigint("size", { mode: "number" }),
    durationMs: integer("duration_ms"),
    width: integer("width"),
    height: integer("height"),
    error: text("error"),
    createdAt: instant("created_at").notNull().defaultNow(),
    storedAt: instant("stored_at"),
  },
  (t) => [
    index("stored_media_due").on(t.status, t.nextAttemptAt),
    check("stored_media_kind_valid", sql`${t.kind} in ('video', 'image')`),
    check("stored_media_status_valid", sql`${t.status} in ('pending', 'done', 'failed')`),
    check("stored_media_done_complete", sql`${t.status} <> 'done' or (${t.originalKey} is not null and ${t.thumbKey} is not null and ${t.previewKey} is not null)`),
  ],
);

/**
 * Montajes en la nube (`src/server/videos/montaje-nube.ts`): uno por cada «Montar» / «Volver a
 * montar» o lote listo. `queued` → `running` (un proceso en segundo plano lo tiene reservado y da
 * señales en `heartbeat_at`) → `done` | `failed`. Un montaje cuyo proceso deja de dar señales
 * (reinicio, publicación nueva) vuelve a la cola hasta 3 veces. `spec` es la ficha
 * (`EditSpec` en `edits.ts`). Como mucho uno vivo por vídeo.
 */
export const editRuns = pgTable(
  "edit_runs",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    videoId: bigint("video_id", { mode: "number" })
      .notNull()
      .references((): AnyPgColumn => videos.id, { onDelete: "cascade" }),
    status: text("status").notNull().default("queued"),
    spec: jsonb("spec").notNull(),
    /** Quien lo pidió (o quien creó el lote). Sin clave ajena, como `videos.created_by`. */
    requestedBy: bigint("requested_by", { mode: "number" }).notNull(),
    attempts: integer("attempts").notNull().default(0),
    /** No se empieza antes (espera a que el Mac traiga un enlace). */
    availableAt: instant("available_at").notNull().defaultNow(),
    heartbeatAt: instant("heartbeat_at"),
    startedAt: instant("started_at"),
    finishedAt: instant("finished_at"),
    /** Detalle técnico (para el dueño); a la persona se le enseña `videos.edit_error`. */
    error: text("error"),
    /** Avisos del montaje (referencia que no llegó, Mac apagado…), además de la autocomprobación. */
    notes: jsonb("notes").$type<string[]>(),
    /**
     * Correcciones aprendidas («Mejoras») que usó este montaje: las de rótulos en la lectura de la edición de la
     * referencia (`montaje`) y las de habla o canto en el doblaje (`doblaje`). Para medir antes y después por montaje.
     */
    learnedCorrections: jsonb("learned_corrections").$type<number[]>().notNull().default([]),
    createdAt: instant("created_at").notNull().defaultNow(),
  },
  (t) => [
    index("edit_runs_queue").on(t.status, t.availableAt, t.id),
    uniqueIndex("edit_runs_one_active").on(t.videoId).where(sql`${t.status} in ('queued', 'running')`),
    check("edit_runs_status_valid", sql`${t.status} in ('queued', 'running', 'done', 'failed')`),
  ],
);

/**
 * Doblajes del diálogo al alemán (`src/server/videos/doblaje.ts`, copia del método de Codex del
 * 19/11/2026): la voz separada del «Audio original» con BandIt v2, doblada con el modelo `dubbing` de
 * Higgsfield y mezclada sobre la música y los efectos originales. Una fila por vídeo, audio de partida
 * (`source_sha256`) e idioma: el mismo audio no se paga dos veces. `submitting` → `submitted` →
 * `done` (con `storage_key`, el audio final en el almacén) | `failed` | `unknown` (no se sabe si llegó), o
 * `skipped`: no hacía falta (sin diálogo o ya en el idioma del anuncio; `raw` dice qué oyó Whisper).
 */
export const dubs = pgTable(
  "dubs",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    videoId: bigint("video_id", { mode: "number" })
      .notNull()
      .references((): AnyPgColumn => videos.id, { onDelete: "cascade" }),
    /** Quien paga (con su Higgsfield): quien creó el vídeo. */
    userId: bigint("user_id", { mode: "number" }).notNull(),
    sourceSha256: text("source_sha256").notNull(),
    language: text("language").notNull().default("deu"),
    status: text("status").notNull().default("submitting"),
    mediaId: text("media_id"),
    jobId: text("job_id"),
    quotedCredits: integer("quoted_credits").notNull(),
    creditsSpent: integer("credits_spent"),
    storageKey: text("storage_key"),
    error: text("error"),
    raw: jsonb("raw"),
    createdAt: instant("created_at").notNull().defaultNow(),
    updatedAt: instant("updated_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("dubs_one_live").on(t.videoId, t.sourceSha256, t.language).where(sql`${t.status} in ('submitting', 'submitted', 'done', 'skipped')`),
    index("dubs_video").on(t.videoId, t.id),
    check("dubs_status_valid", sql`${t.status} in ('submitting', 'submitted', 'done', 'failed', 'unknown', 'skipped')`),
    check("dubs_credits_valid", sql`${t.quotedCredits} >= 0 and (${t.creditsSpent} is null or ${t.creditsSpent} >= 0)`),
  ],
);

/**
 * Vídeos de enlaces (Instagram, TikTok…) que hace falta tener para montar: la referencia de
 * edición y, con «Audio original», la referencia de un vídeo que no guardó su audio. Una fila por
 * enlace (`url`), compartida por todos los montajes que lo usan. Se trae en la nube con yt-dlp y,
 * si la nube no puede (Instagram), lo trae el Mac (tarea `media_fetch`). El archivo va al almacén
 * (`enlaces/<id>.<ext>`); `breakdown` es el desglose de rea-video, hecho una sola vez.
 * `pending` → `ready` | `failed`. Solo `src/server/link-media.ts` toca esta tabla.
 */
export const linkMedia = pgTable(
  "link_media",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    url: text("url").notNull().unique(),
    status: text("status").notNull().default("pending"),
    /** Dónde se intentó: la nube primero; después el Mac. */
    cloudTriedAt: instant("cloud_tried_at"),
    agentTaskId: bigint("agent_task_id", { mode: "number" }).references((): AnyPgColumn => agentTasks.id, { onDelete: "set null" }),
    objectKey: text("object_key"),
    mime: text("mime"),
    size: bigint("size", { mode: "number" }),
    durationMs: integer("duration_ms"),
    editCaptions: jsonb("edit_captions"),
    breakdown: jsonb("breakdown"),
    /** `null` (aún no), `done` o `failed` (rea-video no pudo; no se repite). */
    breakdownStatus: text("breakdown_status"),
    error: text("error"),
    /**
     * Portada del enlace para las tarjetas (`src/server/link-thumbs.ts`): `null` (nadie la ha pedido),
     * `pending`, `ready` (JPEG en `thumb` y copia en el almacén, `thumb_key`) o `failed`.
     */
    thumbStatus: text("thumb_status"),
    thumbKey: text("thumb_key"),
    thumb: bytea("thumb"),
    thumbError: text("thumb_error"),
    createdAt: instant("created_at").notNull().defaultNow(),
    updatedAt: instant("updated_at").notNull().defaultNow(),
  },
  (t) => [
    check("link_media_status_valid", sql`${t.status} in ('pending', 'ready', 'failed')`),
    check("link_media_ready_complete", sql`${t.status} <> 'ready' or ${t.objectKey} is not null`),
  ],
);

/**
 * Perfiles de Instagram o TikTok leídos por el Mac del dueño (tarea `profile_fetch`) para el alta
 * de productos: biografía, enlaces y reels con sus vistas (`data`). Una fila por perfil.
 */
export const linkProfiles = pgTable(
  "link_profiles",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    url: text("url").notNull().unique(),
    /** `pending`, `ready` o `failed`. */
    status: text("status").notNull().default("pending"),
    agentTaskId: bigint("agent_task_id", { mode: "number" }).references((): AnyPgColumn => agentTasks.id, { onDelete: "set null" }),
    data: jsonb("data"),
    /** Por qué falló (con el código del Mac entre corchetes, p. ej. `[aviso]`). */
    error: text("error"),
    /** Veces que el Mac no pudo leerlo (se vuelve a pedir solo). */
    failures: integer("failures").notNull().default(0),
    createdAt: instant("created_at").notNull().defaultNow(),
    updatedAt: instant("updated_at").notNull().defaultNow(),
  },
  (t) => [check("link_profiles_status_valid", sql`${t.status} in ('pending', 'ready', 'failed')`)],
);

/**
 * Alta automática de un producto desde un enlace («Nuevo producto» → pegar enlace). Una fila por
 * alta: trae el vídeo si hace falta (nube o Mac), Claude entiende el producto con búsqueda en
 * internet y rellena la ficha y la marca, y se genera el mockup sobre gris en el Higgsfield de
 * quien lo pidió. Lo avanza la tarea programada `producto.altas` (ver `src/server/product-intake.ts`).
 */
export const productIntakes = pgTable(
  "product_intakes",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    productId: bigint("product_id", { mode: "number" })
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    url: text("url").notNull(),
    /** `reel`, `cuenta`, `aliexpress` o `web`. */
    kind: text("kind").notNull(),
    country: text("country").notNull(),
    /** `trayendo` → `analizando` → `mockup` → `listo`; o `fallido`. */
    status: text("status").notNull().default("trayendo"),
    /** Lo que ve la persona ahora (en español, sin detalles técnicos); `null` si nada. */
    message: text("message"),
    linkMediaId: bigint("link_media_id", { mode: "number" }).references((): AnyPgColumn => linkMedia.id, { onDelete: "set null" }),
    /** Con una cuenta: el perfil que lee el Mac y los reels elegidos (los más vistos) para mirarlos. */
    linkProfileId: bigint("link_profile_id", { mode: "number" }).references((): AnyPgColumn => linkProfiles.id, { onDelete: "set null" }),
    reelUrls: text("reel_urls").array(),
    /**
     * Especificaciones de diseño que pone el dueño al crear el producto (p. ej. «el bolso con diseño de Gucci en vez
     * de Louis Vuitton, y la caja a juego»). Mandan sobre la referencia en el artículo y en la caja. `null` si no puso.
     */
    designNotes: text("design_notes"),
    /** Ficha que devolvió Claude (producto, qué hace, nicho, marca, fuentes…). */
    result: jsonb("result"),
    /** Mockup: `pendiente`, `enviado`, `hecho`, `omitido` o `fallido`. */
    mockupStatus: text("mockup_status").notNull().default("pendiente"),
    mockupJobId: text("mockup_job_id"),
    /** Créditos que costaba el mockup según el presupuesto de Higgsfield. */
    mockupCredits: integer("mockup_credits"),
    /** Hasta cuántos créditos aceptó la persona para el mockup (cuando costaba más de lo normal). */
    mockupOkCredits: integer("mockup_ok_credits"),
    mockupPhotoId: bigint("mockup_photo_id", { mode: "number" }).references((): AnyPgColumn => productPhotos.id, { onDelete: "set null" }),
    mockupNote: text("mockup_note"),
    createdBy: bigint("created_by", { mode: "number" }).notNull(),
    /** Hasta cuándo la tiene reservada un proceso (dos procesos nunca avanzan la misma). */
    leaseUntil: instant("lease_until"),
    createdAt: instant("created_at").notNull().defaultNow(),
    updatedAt: instant("updated_at").notNull().defaultNow(),
  },
  (t) => [
    check("product_intakes_kind_valid", sql`${t.kind} in ('reel', 'cuenta', 'aliexpress', 'web')`),
    check("product_intakes_status_valid", sql`${t.status} in ('trayendo', 'analizando', 'mockup', 'listo', 'fallido')`),
    check("product_intakes_mockup_valid", sql`${t.mockupStatus} in ('pendiente', 'enviado', 'hecho', 'omitido', 'fallido')`),
    index("product_intakes_product_idx").on(t.productId),
  ],
);

/**
 * «Buscar nicho / ángulo / audiencia diferente»: una búsqueda con datos reales de internet
 * (Claude con búsqueda web). Guarda las propuestas con sus pruebas; la persona elige.
 */
export const productResearch = pgTable(
  "product_research",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    productId: bigint("product_id", { mode: "number" })
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    /** `nicho`, `angulo` o `audiencia`. */
    kind: text("kind").notNull(),
    /** `en_cola`, `buscando`, `esperando_datos` (el Mac trae las cifras), `hecho` o `fallido`. */
    status: text("status").notNull().default("en_cola"),
    /** Fase 1: candidatos con sus consultas (Claude con búsqueda web). */
    candidates: jsonb("candidates"),
    /** Fase 2: las cifras que trajo el Mac (Amazon, anuncios de Meta, TikTok, YouTube). */
    data: jsonb("data"),
    dataTaskId: bigint("data_task_id", { mode: "number" }),
    /** Rondas hechas sin datos suficientes (se reintenta solo). */
    attempts: integer("attempts").notNull().default(0),
    /** No antes de esta hora (reintento). */
    availableAt: instant("available_at"),
    /** Indicación opcional de la persona («que no sea para niños»…). */
    note: text("note"),
    result: jsonb("result"),
    error: text("error"),
    spendEntryId: bigint("spend_entry_id", { mode: "number" }),
    createdBy: bigint("created_by", { mode: "number" }).notNull(),
    createdAt: instant("created_at").notNull().defaultNow(),
    updatedAt: instant("updated_at").notNull().defaultNow(),
  },
  (t) => [
    check("product_research_kind_valid", sql`${t.kind} in ('nicho', 'angulo', 'audiencia')`),
    check("product_research_status_valid", sql`${t.status} in ('en_cola', 'buscando', 'esperando_datos', 'hecho', 'fallido')`),
    index("product_research_product_idx").on(t.productId),
  ],
);

// ───────────────────────── Referencias de Pinterest ─────────────────────────

/**
 * Las fotos de Pinterest guardadas para reutilizarlas (regla fija del dueño, 23/11/2026: cada
 * imagen inicial lleva referencias reales de Pinterest salvo que él ponga una a mano). Una fila por
 * archivo (por su huella SHA-256): el archivo vive en el almacén (`object_key`) o, sin almacén, en
 * `data`. Ver `src/server/videos/pinterest.ts` y `reglas/referencias-pinterest.md`.
 */
export const pinterestImages = pgTable("pinterest_images", {
  sha256: text("sha256").primaryKey(),
  mime: text("mime").notNull(),
  bytes: integer("bytes").notNull(),
  width: integer("width"),
  height: integer("height"),
  /** Clave en el almacén (`pinterest/<sha256>.jpg`); `null` si no hay almacén y va en `data`. */
  objectKey: text("object_key"),
  data: bytea("data"),
  /** La dirección de la imagen en Pinterest (i.pinimg.com) y el pin. */
  sourceUrl: text("source_url").notNull(),
  pinId: text("pin_id"),
  createdAt: instant("created_at").notNull().defaultNow(),
});

/**
 * La búsqueda de referencias de Pinterest de un vídeo para un desglose: la escena (lugar, época,
 * luz, estilo), las consultas, y las fotos elegidas en orden. Se hace sola al terminar el desglose
 * (y si falta, antes de pedir la imagen); la imagen inicial no se pide sin ella salvo que el vídeo
 * tenga una referencia de entorno puesta a mano.
 */
export const videoPinterestRefs = pgTable(
  "video_pinterest_refs",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    videoId: bigint("video_id", { mode: "number" })
      .notNull()
      .references(() => videos.id, { onDelete: "cascade" }),
    analysisId: bigint("analysis_id", { mode: "number" })
      .notNull()
      .references(() => videoAnalyses.id, { onDelete: "cascade" }),
    /** `pending` (por buscar), `searching`, `waiting_mac` (Pinterest no deja al servidor: lo busca el Mac), `ready`, `failed`. */
    status: text("status").notNull().default("pending"),
    /** El sitio de la referencia (0, el primero; ver `tramos.ts`): cada sitio busca sus propias fotos. */
    tramo: integer("tramo").notNull().default(0),
    scene: jsonb("scene"),
    queries: jsonb("queries"),
    /** Las elegidas, en orden: `{ sha256, query, pinId, sourceUrl, reason }[]`. */
    refs: jsonb("refs"),
    /**
     * El prompt de la imagen reescrito con el método aprobado (ocho párrafos, la sala descrita
     * elemento a elemento), con `{ROOM}` y `{REALISM}` en lugar de los números de las dos fotos.
     * Vale mientras el prompt del vídeo siga siendo el de `basePromptSha`.
     */
    framePrompt: text("frame_prompt"),
    basePromptSha: text("base_prompt_sha"),
    error: text("error"),
    attempts: integer("attempts").notNull().default(0),
    createdAt: instant("created_at").notNull().defaultNow(),
    updatedAt: instant("updated_at").notNull().defaultNow(),
  },
  (t) => [
    unique("video_pinterest_refs_video_analysis_tramo").on(t.videoId, t.analysisId, t.tramo),
    check("video_pinterest_refs_status_valid", sql`${t.status} in ('pending', 'searching', 'waiting_mac', 'ready', 'failed')`),
  ],
);

/**
 * Resultados de una consulta en Pinterest (caché y puente con el Mac): si Pinterest no deja buscar
 * al servidor, la consulta se pide al Mac del dueño (tarea `pinterest_search`) y su respuesta llega aquí.
 */
export const pinterestSearches = pgTable(
  "pinterest_searches",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    query: text("query").notNull().unique(),
    /** `pending` (esperando al Mac), `ready` o `failed`. */
    status: text("status").notNull().default("pending"),
    /** `servidor` o `mac`. */
    via: text("via"),
    results: jsonb("results"),
    agentTaskId: bigint("agent_task_id", { mode: "number" }).references((): AnyPgColumn => agentTasks.id, { onDelete: "set null" }),
    error: text("error"),
    failures: integer("failures").notNull().default(0),
    createdAt: instant("created_at").notNull().defaultNow(),
    updatedAt: instant("updated_at").notNull().defaultNow(),
  },
  (t) => [check("pinterest_searches_status_valid", sql`${t.status} in ('pending', 'ready', 'failed')`)],
);

/**
 * Banco de referencias aprobadas por el dueño (orden del 23/11/2026): de momento la imagen inicial
 * no busca en Pinterest; reutiliza estas fotos, que él ya eligió a mano y aprobó en lotes. El
 * archivo está en `pinterest_images` (por huella). Se siembra desde `reglas/banco-referencias.json`
 * y crece con las referencias de las imágenes que él aprueba (`source = 'aprobada_en_lote'`).
 */
export const referenceBank = pgTable("reference_bank", {
  sha256: text("sha256")
    .primaryKey()
    .references(() => pinterestImages.sha256, { onDelete: "cascade" }),
  /** `R01`… para las del sistema anterior; `V<vídeo>` para las aprobadas aquí. */
  code: text("code").notNull(),
  description: text("description").notNull(),
  /** Cuentas (tiendas) en las que se usó, en mayúsculas (`EISWERK`…). */
  accounts: jsonb("accounts").notNull().default([]),
  /** `aprobada_manual` (sembrada) o `aprobada_en_lote`. */
  source: text("source").notNull(),
  active: boolean("active").notNull().default(true),
  /** Miniatura pequeña para que Claude elija (se hace la primera vez que hace falta). */
  thumb: bytea("thumb"),
  createdAt: instant("created_at").notNull().defaultNow(),
});

/**
 * Referencias de imagen subidas a mano a un vídeo (en la tarjeta del lote, en su grupo o en la
 * pantalla del vídeo), con su papel: `fondo` (por defecto: la sala, que entonces manda y no se
 * elige del banco), `ambiente`, `ropa`, `realismo` u `otro`. El archivo está en `pinterest_images`
 * (por huella, en el almacén).
 */
export const videoReferences = pgTable(
  "video_references",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    videoId: bigint("video_id", { mode: "number" })
      .notNull()
      .references(() => videos.id, { onDelete: "cascade" }),
    sha256: text("sha256")
      .notNull()
      .references(() => pinterestImages.sha256),
    role: text("role").notNull().default("fondo"),
    position: integer("position").notNull(),
    createdAt: instant("created_at").notNull().defaultNow(),
  },
  (t) => [
    index("video_references_video").on(t.videoId, t.position),
    check("video_references_role_valid", sql`${t.role} in ('fondo', 'ambiente', 'ropa', 'realismo', 'otro')`),
  ],
);

/** Ver `videos.edit_override`. */
export interface EditOverride {
  /** `clip`: la corrección con la que se volvió a generar el clip antes de este montaje (orden de Emmanuel, 30/11/2026). */
  pendiente: { texto: string; por: number; reportId: number | null; at: string; clip?: string; automaticReview?: boolean } | null;
  /** `plano`: el plano del montaje en el que empieza (1 = el primero, −1 = el último), si se pidió por planos. */
  /** `posicionPedida`: en el CTA, el dueño dijo dónde va (si no, va en los 2 últimos planos, `ctaInLastTwo`). */
  rotulos: Array<{ desde_s: number; texto: string; cta: boolean; plano?: number | null; fase?: "problem" | "solution" | "other"; motivo?: string; posicionPedida?: boolean }> | null;
  /**
   * Los tiempos de `rotulos` son del VÍDEO MONTADO (el editor tenía el mapa de planos, vídeo 172): el montador los pone
   * tal cual, en su plano o su segundo, en cualquier tipo de montaje. Sin él, son de la referencia (como antes).
   */
  rotulosEnSalida?: boolean;
  /** `comprobacion`: lo que se vio en el vídeo montado tras aplicarlo (si quedó como se pidió o qué no; vídeo 172). */
  cambios: Array<{ texto: string; por: number; reportId: number | null; at: string; resumen: string; comprobacion?: string }>;
  /**
   * Hasta qué segundo se usa el clip replicado delante de los cuerpos (p. ej. «replica solo hasta que saca el buzo de
   * la caja»). Sin él, el clip entero. Opcional: las filas antiguas no lo tienen.
   */
  ganchoHastaS?: number | null;
  /**
   * Indicaciones de voz del doblaje pedidas en «¿Qué quieres cambiar?» (orden de Emmanuel, 30/11/2026; vídeo 165):
   * se acumulan y, por hablante, la última manda. Con ellas el doblaje rehace la voz de esas frases (nunca reutiliza la
   * de antes). Opcional: las filas antiguas no lo tienen.
   */
  voz?: VoiceDirection[];
  /**
   * Desde cuándo la mezcla del doblaje va con el separador fuerte (lo pidió quien revisa: «la música se distorsiona / se
   * oye el diálogo original»; vídeo 165): otra pasada del separador sobre la música de las ventanas y hueco entero.
   */
  separacionFuerte?: string;
  /**
   * Doblar SOLO estas frases de la referencia (sus tiempos en la referencia) y que ninguna otra voz se oiga (vídeo 166: «solo
   * la cuenta atrás… a partir del segundo clip no se tiene que escuchar ninguna voz»). Con la canción elegida, la voz de
   * esas frases va encima de la canción; sin canción, las demás frases se cambian por la música sin voz. `null`/ausente:
   * se dobla todo el diálogo, como siempre.
   */
  dobladoSolo?: { frases: Array<{ desde_s: number; hasta_s: number; texto: string }>; at: string } | null;
}

/** Cómo tiene que sonar la voz doblada de un hablante (`hablante`: el de la referencia por su género, o todos). */
export interface VoiceDirection {
  hablante: "mujer" | "hombre" | "todos";
  /** Género de la voz doblada; `null`: el de la referencia. */
  genero: "mujer" | "hombre" | null;
  /** Energía o emoción; `null`: la de la referencia. */
  energia: "alta" | "normal" | "calma" | null;
  /** Lo demás que pidió, tal cual (p. ej. «que no susurre, que imite la emoción de la referencia»). */
  notas: string;
  at: string;
}

/**
 * Reportes de un problema («Reportar un problema», `src/server/videos/mejoras/`): lo que vio una persona,
 * ligado al objeto concreto (vídeo, generación y resultado, montaje, lote o pantalla) con su versión.
 * Claude (Haiku) lo clasifica: tipo de problema, causa y qué hace falta (regla/prompt, código o nada).
 * Recorrido: `recibido` → `clasificado` → `aplicado` → `comprobado` | `no_mejora`, o `sin_arreglo`.
 */
export const problemReports = pgTable(
  "problem_reports",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    createdBy: bigint("created_by", { mode: "number" }).notNull(),
    createdAt: instant("created_at").notNull().defaultNow(),
    /** `imagen`, `clip`, `montaje`, `lote`, `desglose` o `pantalla`. */
    stage: text("stage").notNull(),
    body: text("body").notNull(),
    screenshotMime: text("screenshot_mime"),
    screenshot: bytea("screenshot"),
    videoId: bigint("video_id", { mode: "number" }).references(() => videos.id, { onDelete: "set null" }),
    generationId: bigint("generation_id", { mode: "number" }).references(() => generations.id, { onDelete: "set null" }),
    resultId: bigint("result_id", { mode: "number" }).references(() => generationResults.id, { onDelete: "set null" }),
    editId: bigint("edit_id", { mode: "number" }).references(() => edits.id, { onDelete: "set null" }),
    batchId: bigint("batch_id", { mode: "number" }).references(() => batches.id, { onDelete: "set null" }),
    productId: bigint("product_id", { mode: "number" }),
    /** La página donde se reportó. */
    page: text("page"),
    /** Qué versión vio: «imagen, ronda 2», «montaje v3»… */
    versionLabel: text("version_label"),
    /** Versión de la web (commit) cuando se reportó. */
    appVersion: text("app_version").notNull(),
    status: text("status").notNull().default("recibido"),
    problemType: text("problem_type"),
    fixKind: text("fix_kind"),
    /** La causa, en español sencillo. */
    cause: text("cause"),
    correctionId: bigint("correction_id", { mode: "number" }),
    classifiedAt: instant("classified_at"),
    classifyAttempts: integer("classify_attempts").notNull().default(0),
    /** No se vuelve a intentar clasificar antes (tope de gasto, Claude sin configurar…). */
    classifyAfter: instant("classify_after"),
    classifyError: text("classify_error"),
    /** Arreglo de código: el commit que lo arregla, cuándo y una nota. */
    codeCommit: text("code_commit"),
    codeFixedAt: instant("code_fixed_at"),
    codeNote: text("code_note"),
    updatedAt: instant("updated_at").notNull().defaultNow(),
  },
  (t) => [
    index("problem_reports_status").on(t.status, t.id),
    index("problem_reports_user").on(t.createdBy, t.id),
    index("problem_reports_video").on(t.videoId),
    check("problem_reports_stage_valid", sql`${t.stage} in ('imagen', 'clip', 'montaje', 'lote', 'desglose', 'pantalla')`),
    check(
      "problem_reports_status_valid",
      sql`${t.status} in ('recibido', 'clasificado', 'aplicado', 'comprobado', 'no_mejora', 'sin_arreglo')`,
    ),
    check("problem_reports_fix_kind_valid", sql`${t.fixKind} is null or ${t.fixKind} in ('regla', 'codigo', 'uso')`),
  ],
);

/**
 * Correcciones aprendidas: una instrucción corta que el motor añade al prompt de la imagen inicial (`frame`) o del
 * clip (`clip`), en inglés como esos prompts, o, en español, a la lectura y adaptación de los rótulos del montaje
 * (`montaje`) o a la decisión de habla o canto del doblaje (`doblaje`); para todos los productos o solo uno.
 * Cada fila es una versión inmutable (`key`, `version`); cambiarla es una versión nueva y la anterior
 * se retira. Se sabe qué generación la llevó porque el texto va literal en su prompt.
 */
export const learnedCorrections = pgTable(
  "learned_corrections",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    key: text("key").notNull(),
    version: integer("version").notNull(),
    stage: text("stage").notNull(),
    problemType: text("problem_type").notNull(),
    productId: bigint("product_id", { mode: "number" }),
    directive: text("directive").notNull(),
    /** Qué corrige, en español sencillo. */
    note: text("note").notNull(),
    /** `activa` o `retirada`. */
    status: text("status").notNull().default("activa"),
    sourceReportId: bigint("source_report_id", { mode: "number" }),
    /** Nulo: la creó la clasificación automática. */
    createdBy: bigint("created_by", { mode: "number" }),
    createdAt: instant("created_at").notNull().defaultNow(),
    retiredAt: instant("retired_at"),
  },
  (t) => [
    unique("learned_corrections_key_version").on(t.key, t.version),
    index("learned_corrections_active").on(t.stage, t.status),
    check("learned_corrections_stage_valid", sql`${t.stage} in ('frame', 'clip', 'montaje', 'doblaje')`),
    check("learned_corrections_status_valid", sql`${t.status} in ('activa', 'retirada')`),
  ],
);

/**
 * Tipo de problema de cada rechazo con motivo (`generations.reject_reason`), clasificado con Haiku en
 * lotes: es lo que permite contar regeneraciones por tipo antes y después de una corrección.
 */
export const rejectionTypes = pgTable("rejection_types", {
  generationId: bigint("generation_id", { mode: "number" })
    .primaryKey()
    .references(() => generations.id, { onDelete: "cascade" }),
  problemType: text("problem_type").notNull(),
  /** El motivo tal como se clasificó (si cambia, se vuelve a clasificar). */
  reason: text("reason").notNull(),
  classifiedAt: instant("classified_at").notNull().defaultNow(),
});

/**
 * Recursos de marca de un producto que se generan solos al crearlo (copiado de Codex,
 * `nuevo-producto`): el logo-emblema (`marca`), el logo en vertical para la web (`logo_web`) y una
 * caja (`caja`) por variante (o una para el producto si no tiene variantes). Ver
 * `src/server/product-brand-assets.ts`.
 */
export const productBrandAssets = pgTable(
  "product_brand_assets",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    productId: bigint("product_id", { mode: "number" })
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(),
    variantId: bigint("variant_id", { mode: "number" }),
    /** `pendiente`, `enviado`, `hecho` o `fallido`. */
    status: text("status").notNull().default("pendiente"),
    packagingReview: jsonb("packaging_review").$type<{ userId: number; correction: string; approved: boolean }>(),
    jobId: text("job_id"),
    credits: integer("credits"),
    photoId: bigint("photo_id", { mode: "number" }).references((): AnyPgColumn => productPhotos.id, { onDelete: "set null" }),
    attempts: integer("attempts").notNull().default(0),
    error: text("error"),
    createdAt: instant("created_at").notNull().defaultNow(),
    updatedAt: instant("updated_at").notNull().defaultNow(),
  },
  (t) => [
    check("product_brand_assets_kind_valid", sql`${t.kind} in ('marca', 'logo_web', 'caja', 'apagado')`),
    check("product_brand_assets_status_valid", sql`${t.status} in ('pendiente', 'enviado', 'hecho', 'fallido')`),
    uniqueIndex("product_brand_assets_one").on(t.productId, t.kind, sql`coalesce(${t.variantId}, 0)`),
  ],
);

/** Una fila por reserva de comparación; los pendientes sobreviven a un reinicio de la web. */
export const llmComparisons = pgTable("llm_comparisons", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  agentTaskId: bigint("agent_task_id", { mode: "number" }).notNull().unique(),
  uploadId: text("upload_id").notNull(),
  stepKey: text("step_key").notNull(),
  paso: text("paso").notNull(),
  claudeMs: integer("claude_ms"),
  codexMs: integer("codex_ms"),
  claudeText: text("claude_text"),
  codexText: text("codex_text"),
  codexError: text("codex_error"),
  codexValid: boolean("codex_valid"),
  codexTruncated: boolean("codex_truncated").notNull().default(false),
  createdAt: instant("created_at").notNull().defaultNow(),
});

/** Móviles compartidos; solo se conserva su última pantalla. */
export const phones = pgTable("phones", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  name: text("name").notNull(),
  wdaUrl: text("wda_url"),
  paused: boolean("paused").notNull().default(false),
  activity: text("activity").notNull().default("Esperando"),
  lastSeenAt: instant("last_seen_at"),
  screenshot: bytea("screenshot"),
  screenshotAt: instant("screenshot_at"),
});

export const publications = pgTable("publications", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  videoId: bigint("video_id", { mode: "number" }).notNull().references(() => videos.id),
  editId: bigint("edit_id", { mode: "number" }).notNull().references(() => edits.id),
  phoneId: bigint("phone_id", { mode: "number" }).notNull().references(() => phones.id),
  network: text("network").$type<"instagram" | "facebook">().notNull(),
  account: text("account").notNull(),
  description: text("description").notNull(),
  status: text("status").$type<"en_cola" | "publicando" | "publicada" | "fallida" | "cancelada">().notNull().default("en_cola"),
  scheduledFor: instant("scheduled_for").notNull(),
  /** Separación del producto al aprobar (horas): se respeta también al reprogramar. */
  gapHours: integer("gap_hours").notNull().default(3),
  startedAt: instant("started_at"),
  finishedAt: instant("finished_at"),
  resultUrl: text("result_url"),
  screenshot: bytea("screenshot"),
  error: text("error"),
  agentTaskId: bigint("agent_task_id", { mode: "number" }).references(() => agentTasks.id),
  createdAt: instant("created_at").notNull().defaultNow(),
}, (t) => [
  unique("publications_edit_network").on(t.editId, t.network),
  index("publications_queue").on(t.phoneId, t.status, t.scheduledFor),
  check("publications_network_valid", sql`${t.network} in ('instagram', 'facebook')`),
  check("publications_status_valid", sql`${t.status} in ('en_cola', 'publicando', 'publicada', 'fallida', 'cancelada')`),
]);


/** Instantáneas de resultados: ejemplos concretos, nunca reglas nuevas. */
export const approvedExamples = pgTable("approved_examples", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  sourceKey: text("source_key").notNull().unique(),
  stage: text("stage").notNull(),
  outcome: text("outcome").notNull(),
  reason: text("reason"),
  videoId: bigint("video_id", { mode: "number" }).notNull().references(() => videos.id, { onDelete: "cascade" }),
  productId: bigint("product_id", { mode: "number" }).notNull(),
  batchId: bigint("batch_id", { mode: "number" }),
  generationId: bigint("generation_id", { mode: "number" }),
  resultId: bigint("result_id", { mode: "number" }),
  editRunId: bigint("edit_run_id", { mode: "number" }),
  cardKind: text("card_kind").notNull(),
  note: text("note"),
  adaptation: text("adaptation"),
  prompt: text("prompt").notNull(),
  references: jsonb("references").$type<Array<{ papel: string; origen: unknown }>>().notNull().default([]),
  model: text("model"),
  settings: jsonb("settings").$type<Record<string, unknown>>().notNull().default({}),
  songId: bigint("song_id", { mode: "number" }),
  variantId: bigint("variant_id", { mode: "number" }),
  sceneTypes: jsonb("scene_types").$type<string[]>().notNull().default([]),
  card: jsonb("card").$type<Record<string, unknown>>().notNull().default({}),
  caseStatus: text("case_status"),
  createdAt: instant("created_at").notNull().defaultNow(),
}, (t) => [
  index("approved_examples_product_stage").on(t.productId, t.stage),
  check("approved_examples_stage_valid", sql`${t.stage} in ('imagen', 'clip', 'montaje')`),
  check("approved_examples_outcome_valid", sql`${t.outcome} in ('aprobado', 'rechazado')`),
  check("approved_examples_case_valid", sql`${t.caseStatus} is null or (${t.stage} = 'montaje' and ${t.outcome} = 'aprobado' and ${t.caseStatus} in ('propuesto', 'creado', 'descartado'))`),
]);

/** Hechos del dueño: origen único tanto en la acción como en el barrido. */
export const learningSignals = pgTable("learning_signals", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  sourceKey: text("source_key").notNull().unique(),
  kind: text("kind").notNull(),
  stage: text("stage").notNull(),
  polarity: smallint("polarity").notNull(),
  videoId: bigint("video_id", { mode: "number" }).references(() => videos.id, { onDelete: "set null" }),
  batchId: bigint("batch_id", { mode: "number" }),
  productId: bigint("product_id", { mode: "number" }),
  country: text("country").notNull().default(""),
  shotType: text("shot_type"),
  userId: bigint("user_id", { mode: "number" }).notNull(),
  text: text("text").notNull().default(""),
  value: jsonb("value"),
  topic: text("topic"),
  occurredAt: instant("occurred_at").notNull().defaultNow(),
  createdAt: instant("created_at").notNull().defaultNow(),
  distilledAt: instant("distilled_at"),
}, (t) => [
  index("learning_signals_video").on(t.videoId),
  index("learning_signals_batch").on(t.batchId),
  index("learning_signals_distilled").on(t.distilledAt),
  check("learning_signals_polarity", sql`${t.polarity} in (-1,0,1)`),
  check("learning_signals_text_length", sql`char_length(${t.text}) <= 4000`),
  check("learning_signals_kind", sql`${t.kind} in ('rechazado','aprobado','candidata_descartada','instruccion_tarjeta','instruccion_lote','respuesta','cambio_pedido','reporte','montaje_aprobado','montaje_rechazado','eleccion','codex')`),
  check("learning_signals_stage", sql`${t.stage} in ('desglose','imagen','pinterest','clip','rotulos','doblaje','montaje','variante','cancion','avatar')`),
]);

/** Preferencias persistidas, con evidencia y peso revisable. */
export const learnedPreferences = pgTable("learned_preferences", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  key: text("key").notNull().unique(),
  scope: text("scope").notNull(),
  scopeValue: text("scope_value").notNull().default(""),
  stages: text("stages").array().notNull(),
  directive: text("directive").notNull(),
  directiveEn: text("directive_en").notNull(),
  polarity: smallint("polarity").notNull(),
  choice: jsonb("choice").$type<{ kind: string; value: string; label: string }>(),
  topic: text("topic").notNull(),
  weight: real("weight").notNull().default(0.5),
  supports: integer("supports").notNull().default(0),
  contradicts: integer("contradicts").notNull().default(0),
  status: text("status").notNull().default("activa"),
  retiredBy: text("retired_by"),
  firstBatchId: bigint("first_batch_id", { mode: "number" }),
  sourceSignalIds: jsonb("source_signal_ids").$type<number[]>().notNull().default([]),
  /**
   * De dónde sale: `principal` (lo que hace en esta web) o `codex` (sus decisiones en la automatización de Codex,
   * cargadas con su consentimiento del 26/11/2026), con su fecha, archivo y cita en `origin_ref`.
   */
  origin: text("origin").notNull().default("principal"),
  originRef: jsonb("origin_ref").$type<{ fecha: string | null; archivo: string; linea: number | null; cita: string }>(),
  /** Solo `true` si él la dio expresamente para todos los vídeos (entonces puede ser `global`). */
  explicitGeneral: boolean("explicit_general").notNull().default(false),
  createdAt: instant("created_at").notNull().defaultNow(),
  updatedAt: instant("updated_at").notNull().defaultNow(),
}, (t) => [
  check("learned_preferences_origin", sql`${t.origin} in ('principal','codex')`),
  check("learned_preferences_scope", sql`${t.scope} in ('global','producto','pais','toma') and (${t.scope} <> 'global' or ${t.scopeValue} = '')`),
  check("learned_preferences_stages", sql`cardinality(${t.stages}) > 0 and ${t.stages} <@ ARRAY['desglose','imagen','pinterest','clip','rotulos','doblaje','montaje','variante','cancion','avatar']::text[]`),
  check("learned_preferences_polarity", sql`${t.polarity} in (-1,1)`),
  check("learned_preferences_status", sql`${t.status} in ('activa','retirada')`),
  check("learned_preferences_retired", sql`${t.retiredBy} is null or ${t.retiredBy} in ('peso','dueno')`),
  check("learned_preferences_weight", sql`${t.weight} between 0 and 1 and ${t.supports} >= 0 and ${t.contradicts} >= 0`),
]);

/** Una aplicación por preferencia, vídeo y paso; su primer resultado es definitivo. */
export const preferenceApplications = pgTable("preference_applications", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  preferenceId: bigint("preference_id", { mode: "number" }).notNull().references(() => learnedPreferences.id, { onDelete: "cascade" }),
  videoId: bigint("video_id", { mode: "number" }).notNull().references(() => videos.id, { onDelete: "cascade" }),
  batchId: bigint("batch_id", { mode: "number" }),
  stage: text("stage").notNull(),
  outcome: text("outcome"),
  signalId: bigint("signal_id", { mode: "number" }).references(() => learningSignals.id, { onDelete: "set null" }),
  createdAt: instant("created_at").notNull().defaultNow(),
  settledAt: instant("settled_at"),
}, (t) => [
  index("preference_applications_video").on(t.videoId),
  unique("preference_applications_once").on(t.preferenceId, t.videoId, t.stage),
  check("preference_applications_outcome", sql`${t.outcome} is null or ${t.outcome} in ('aprobado','corregido')`),
  check("preference_applications_stage", sql`${t.stage} in ('desglose','imagen','pinterest','clip','rotulos','doblaje','montaje','variante','cancion','avatar')`),
]);

/** El cerrojo y la transacción del destilado impiden repetir un lote o día. */
export const learningRuns = pgTable("learning_runs", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  runKey: text("run_key").notNull().unique(),
  trigger: text("trigger").notNull(),
  batchId: bigint("batch_id", { mode: "number" }),
  signalIds: jsonb("signal_ids").$type<number[]>().notNull().default([]),
  createdAt: instant("created_at").notNull().defaultNow(),
  finishedAt: instant("finished_at"),
}, (t) => [check("learning_runs_trigger", sql`${t.trigger} in ('lote','diario')`)]);

/** Cuentas observadas; el corte se fija una sola vez para los últimos N reels. */
export const socialAccounts = pgTable("social_accounts", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  network: text("network").notNull(),
  handle: text("handle").notNull(),
  kind: text("kind").notNull(),
  productId: bigint("product_id", { mode: "number" }).references(() => products.id, { onDelete: "set null" }),
  country: text("country").notNull().default("DE"),
  countFrom: instant("count_from"),
  countLast: integer("count_last"),
  createdAt: instant("created_at").notNull().defaultNow(),
}, (t) => [
  unique("social_accounts_network_handle").on(t.network, t.handle),
  check("social_accounts_network", sql`${t.network} in ('instagram','tiktok','facebook','youtube')`),
  check("social_accounts_kind", sql`${t.kind} in ('propia','competidor')`),
  check("social_accounts_count_last", sql`${t.countLast} is null or ${t.countLast} > 0`),
  check("social_accounts_handle", sql`char_length(${t.handle}) between 1 and 100`),
]);

/** ADN observado; importado nunca equivale a una propuesta sin publicación verificada. */
export type SocialDna = { angulo: string; fondo: string; texto: string; cancion: string; cta?: string; descripcion?: string; producto?: string; pais?: string };
export const socialPosts = pgTable("social_posts", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  accountId: bigint("account_id", { mode: "number" }).notNull().references(() => socialAccounts.id, { onDelete: "cascade" }),
  network: text("network").notNull(),
  shortcode: text("shortcode").notNull(),
  url: text("url").notNull(),
  productId: bigint("product_id", { mode: "number" }).references(() => products.id, { onDelete: "set null" }),
  videoId: bigint("video_id", { mode: "number" }).references(() => videos.id, { onDelete: "set null" }),
  publicationId: bigint("publication_id", { mode: "number" }).references(() => publications.id, { onDelete: "set null" }),
  publishedAt: instant("published_at"),
  caption: text("caption"),
  thumbText: text("thumb_text"),
  thumbnail: text("thumbnail"),
  dna: jsonb("dna").$type<SocialDna>(),
  dnaSource: text("dna_source").$type<"principal" | "estimado" | "importado">(),
  excluded: boolean("excluded").notNull().default(false),
  source: text("source").notNull().default("perfil"),
  createdAt: instant("created_at").notNull().defaultNow(),
}, (t) => [
  unique("social_posts_network_shortcode").on(t.network, t.shortcode),
  index("social_posts_account_date").on(t.accountId, t.publishedAt),
  index("social_posts_product").on(t.productId),
  check("social_posts_network", sql`${t.network} in ('instagram','tiktok','facebook','youtube')`),
  check("social_posts_source", sql`${t.source} in ('perfil','importado','movil')`),
  check("social_posts_dna_source", sql`${t.dnaSource} is null or ${t.dnaSource} in ('principal','estimado','importado')`),
]);

export const socialMetrics = pgTable("social_metrics", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  postId: bigint("post_id", { mode: "number" }).notNull().references(() => socialPosts.id, { onDelete: "cascade" }),
  observedAt: instant("observed_at").notNull(),
  views: bigint("views", { mode: "number" }),
  comments: bigint("comments", { mode: "number" }),
  likes: bigint("likes", { mode: "number" }),
  ageHours: real("age_hours"),
  rounded: boolean("rounded").notNull().default(false),
  source: text("source").notNull(),
  raw: jsonb("raw").notNull(),
}, (t) => [
  unique("social_metrics_post_observed_source").on(t.postId, t.observedAt, t.source),
  index("social_metrics_post_age").on(t.postId, t.ageHours),
  check("social_metrics_counts", sql`(${t.views} is null or ${t.views} >= 0) and (${t.comments} is null or ${t.comments} >= 0) and (${t.likes} is null or ${t.likes} >= 0)`),
  check("social_metrics_age", sql`${t.ageHours} is null or ${t.ageHours} >= 0`),
]);

export const splitTests = pgTable("split_tests", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  basePostId: bigint("base_post_id", { mode: "number" }).notNull().references(() => socialPosts.id),
  pillar: text("pillar").notNull(),
  step: integer("step").notNull().default(1),
  batchId: bigint("batch_id", { mode: "number" }).references(() => batches.id),
  postIds: jsonb("post_ids").$type<number[]>().notNull().default([]),
  status: text("status").notNull().default("en_marcha"),
  result: jsonb("result"),
  createdAt: instant("created_at").notNull().defaultNow(),
}, (t) => [
  index("split_tests_base").on(t.basePostId),
  unique("split_tests_batch").on(t.batchId),
  check("split_tests_step", sql`${t.step} between 1 and 4`),
  check("split_tests_pillar", sql`${t.pillar} in ('gancho','texto','fondo','cancion')`),
  check("split_tests_status", sql`${t.status} in ('en_marcha','ganador','perdedor','pendiente','cancelado')`),
]);

/** Caché visual independiente de los desgloses de producción. */
export const competitorStyleCache = pgTable("competitor_style_cache", {
  key: text("key").primaryKey(),
  productId: bigint("product_id", { mode: "number" }).notNull().references(() => products.id, { onDelete: "cascade" }),
  fingerprint: text("fingerprint").notNull(),
  data: jsonb("data").notNull(),
  updatedAt: instant("updated_at").notNull().defaultNow(),
});

/** Procedencia congelada de una adaptación. Solo se inserta; el origen no es una FK mutable. */
export const videoAdaptationSources = pgTable("video_adaptation_sources", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  videoId: bigint("video_id", { mode: "number" }).notNull().references(() => videos.id, { onDelete: "cascade" }),
  sourceVideoId: bigint("source_video_id", { mode: "number" }).notNull(),
  operation: text("operation").$type<import("@/server/videos/adaptacion-cuentas").AdaptationOperation>().notNull(),
  snapshot: jsonb("snapshot").$type<import("@/server/videos/adaptacion-cuentas").AdaptationSnapshot>().notNull(),
  snapshotSha256: text("snapshot_sha256").notNull(),
  createdAt: instant("created_at").notNull().defaultNow(),
}, (t) => [uniqueIndex("video_adaptation_sources_video").on(t.videoId), check("video_adaptation_sources_operation", sql`${t.operation} in ('misma_cuenta_otro_mercado', 'otra_variante', 'otro_producto', 'idea_nueva')`)]);

/** Auditoría del revisor automático, independiente de la aprobación del dueño. */
export const videoReviewFindings = pgTable("video_review_findings", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  videoId: bigint("video_id", { mode: "number" }).notNull().references(() => videos.id, { onDelete: "cascade" }),
  editRunId: bigint("edit_run_id", { mode: "number" }).notNull().references(() => editRuns.id, { onDelete: "cascade" }),
  tipo: text("tipo").notNull(), detalle: text("detalle").notNull(), repararEn: text("reparar_en").notNull(),
  reparado: boolean("reparado").notNull().default(false),
  createdAt: instant("created_at").notNull().defaultNow(),
}, t => [index("video_review_findings_video").on(t.videoId, t.editRunId)]);

/** Versiones inmutables importadas. Las privadas sin dueño quedan en cuarentena. */
export const conceptTemplates = pgTable("concept_templates", {
  id: text("id").primaryKey(),
  family: text("family").notNull(),
  name: text("name").notNull(),
  type: text("type", { enum: ["gancho", "cuerpo", "secuencia"] }).notNull(),
  version: text("version").notNull(),
  promptHash: text("prompt_hash").notNull(),
  originalPrompt: text("original_prompt").notNull(),
  sourceAccount: text("source_account"),
  ownerId: bigint("owner_id", { mode: "number" }).references(() => users.id),
  definition: jsonb("definition").$type<import("../server/concept-library/catalog").ConceptVersion>().notNull(),
  createdAt: instant("created_at").notNull().defaultNow(),
}, (t) => [
  index("concept_templates_family_idx").on(t.family),
  index("concept_templates_owner_idx").on(t.ownerId),
  check("concept_templates_type_check", sql`${t.type} in ('gancho', 'cuerpo', 'secuencia')`),
  check("concept_templates_version_check", sql`${t.id} = ${t.version}`),
  check("concept_templates_owner_check", sql`${t.sourceAccount} is not null or ${t.ownerId} is null`),
]);

/** Cuenta compartida de Higgsfield (1, 2, 3…) elegida por el dueño para cada colaborador. */
export const higgsfieldAssignments = pgTable("higgsfield_assignments", {
  userId: bigint("user_id", { mode: "number" }).primaryKey().references(() => users.id, { onDelete: "cascade" }),
  ownerId: bigint("owner_id", { mode: "number" }).notNull().references(() => users.id, { onDelete: "cascade" }),
  slot: integer("slot").notNull(),
  updatedAt: instant("updated_at").notNull().defaultNow(),
}, (t) => [check("higgsfield_assignments_slot", sql`${t.slot} >= 1`)]);

/**
 * Cerebro de productos en la base (07/12/2026, conector de Muse): los documentos de `cerebro-productos/`
 * tal como están en el repositorio (se sincronizan al leerlos) y los aprendizajes que apuntan Muse, Claude o
 * Emmanuel. Es conocimiento, nunca reglas del motor. Solo `src/server/muse/cerebro.ts` toca estas tablas.
 */
export const cerebroDocumentos = pgTable("cerebro_documentos", {
  nombre: text("nombre").primaryKey(),
  contenido: text("contenido").notNull(),
  sha256: text("sha256").notNull(),
  updatedAt: instant("updated_at").notNull().defaultNow(),
});

export const cerebroAprendizajes = pgTable("cerebro_aprendizajes", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  fecha: date("fecha", { mode: "string" }).notNull(),
  producto: text("producto").notNull(),
  nicho: text("nicho"),
  resultado: text("resultado").$type<"funciono" | "no_funciono" | "observacion">().notNull(),
  que: text("que").notNull(),
  porQue: text("por_que").notNull(),
  cifras: text("cifras"),
  enlaces: text("enlaces").array().notNull().default(sql`'{}'::text[]`),
  fuente: text("fuente").$type<"Muse" | "Claude" | "Emmanuel">().notNull(),
  createdAt: instant("created_at").notNull().defaultNow(),
}, (t) => [index("cerebro_aprendizajes_fecha").on(t.fecha, t.id)]);

/** El concepto del plan de Muse del que salió cada vídeo, con la descripción para publicarlo. Solo `src/server/muse/`. */
export const museConceptos = pgTable("muse_conceptos", {
  videoId: bigint("video_id", { mode: "number" }).primaryKey().references(() => videos.id, { onDelete: "cascade" }),
  batchId: bigint("batch_id", { mode: "number" }).notNull().references(() => batches.id, { onDelete: "cascade" }),
  concepto: jsonb("concepto").$type<Record<string, unknown>>().notNull(),
  descripcionPost: text("descripcion_post"),
  createdAt: instant("created_at").notNull().defaultNow(),
}, (t) => [index("muse_conceptos_batch").on(t.batchId)]);

/** Conceptos virales privados con vídeos de referencia aportados por su propietario. */
export const viralConcepts = pgTable("viral_concepts", {
  id: serial("id").primaryKey(),
  ownerUserId: bigint("owner_user_id", { mode: "number" }).notNull(),
  name: text("name").notNull(),
  notes: text("notes"),
  referenceUrls: jsonb("reference_urls").$type<string[]>().notNull().default([]),
  active: boolean("active").notNull().default(true),
  position: integer("position").notNull().default(0),
  createdAt: instant("created_at").notNull().defaultNow(),
  updatedAt: instant("updated_at").notNull().defaultNow(),
}, table => [index("viral_concepts_owner_order_idx").on(table.ownerUserId, table.position, table.id)]);

export type ChatFile = { key: string; name: string; mime: string; size: number };

export const chatRequests = pgTable("chat_requests", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  createdBy: bigint("created_by", { mode: "number" }).notNull().references(() => users.id),
  productId: bigint("product_id", { mode: "number" }).notNull().references(() => products.id),
  variantId: bigint("variant_id", { mode: "number" }).references(() => productVariants.id, { onDelete: "set null" }),
  referenceUrl: text("reference_url"),
  referenceFile: jsonb("reference_file").$type<ChatFile>(),
  instructions: text("instructions").notNull(),
  kind: text("kind").notNull(),
  model: text("model").notNull(),
  audioMode: text("audio_mode").notNull(),
  songId: bigint("song_id", { mode: "number" }).references(() => songs.id, { onDelete: "set null" }),
  status: text("status").notNull().default("enviado"),
  createdAt: instant("created_at").notNull().defaultNow(),
  updatedAt: instant("updated_at").notNull().defaultNow(),
  chatReadMessageId: bigint("chat_read_message_id", { mode: "number" }),
  userReadMessageId: bigint("user_read_message_id", { mode: "number" }),
}, (t) => [
  check("chat_kind", sql`${t.kind} in ('desde_cero','replicar','adaptar')`),
  check("chat_audio", sql`${t.audioMode} in ('cancion','original','decide_chat')`),
  check("chat_status", sql`${t.status} in ('enviado','en_proceso','espera_respuesta','entregado','cancelado')`),
  index("chat_status_id").on(t.status, t.id),
  index("chat_creator_id").on(t.createdBy, t.id),
]);

export const chatRequestMessages = pgTable("chat_request_messages", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  requestId: bigint("request_id", { mode: "number" }).notNull().references(() => chatRequests.id, { onDelete: "cascade" }),
  author: text("author").notNull(),
  userId: bigint("user_id", { mode: "number" }).references(() => users.id),
  text: text("text").notNull(),
  files: jsonb("files").$type<ChatFile[]>().notNull().default([]),
  createdAt: instant("created_at").notNull().defaultNow(),
}, (t) => [
  check("chat_author", sql`${t.author} in ('usuario','chat')`),
  index("chat_request_id").on(t.requestId, t.id),
]);

/**
 * Aviso de gasto excesivo en Higgsfield: una fila por vídeo que pasó de 100 créditos, para avisar una
 * sola vez. `baseline` = ya los pasaba al activar el aviso (se apuntaron como avisados, sin avisar).
 * Solo `src/server/videos/gastos-higgsfield.ts` toca esta tabla.
 */
export const higgsfieldSpendAlerts = pgTable("higgsfield_spend_alerts", {
  videoId: bigint("video_id", { mode: "number" })
    .primaryKey()
    .references(() => videos.id, { onDelete: "cascade" }),
  credits: integer("credits").notNull(),
  createdAt: instant("created_at").notNull().defaultNow(),
  notifiedAt: instant("notified_at"),
  baseline: boolean("baseline").notNull().default(false),
});

export interface ConceptoPedido {
  id: number | string;
  ref: string;
  nombre: string;
  url: string;
  idea: string;
  ganchoS?: number | null;
  nota: string;
  cancion: { id: number | "sin_cancion"; titulo: string; dropMs?: number | null; inicioMs?: number } | null;
}

export const panelConceptos = pgTable("panel_conceptos", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  codigo: text("codigo").notNull(),
  url: text("url").notNull(),
  nombre: text("nombre").notNull(),
  idea: text("idea").notNull(),
  grupo: text("grupo").notNull(),
  original: text("original"),
  ganchoS: real("gancho_s"),
  despues: text("despues"),
  textoOriginal: text("texto_original"),
  videoKey: text("video_key"),
  portadaKey: text("portada_key"),
  linkMediaId: bigint("link_media_id", { mode: "number" }),
  estado: text("estado").notNull(),
  error: text("error"),
  createdBy: bigint("created_by", { mode: "number" }).notNull(),
  archivedAt: instant("archived_at"),
  createdAt: instant("created_at").notNull().defaultNow(),
  updatedAt: instant("updated_at").notNull().defaultNow(),
}, (t) => [
  unique().on(t.createdBy, t.codigo),
  unique().on(t.createdBy, t.url),
]);

export const panelAngulos = pgTable("panel_angulos", {
  usuario: bigint("usuario", { mode: "number" }).notNull(),
  productoId: bigint("producto_id", { mode: "number" }).notNull(),
  texto: text("texto").notNull(),
  updatedAt: instant("updated_at").notNull().defaultNow(),
}, (t) => [
  unique().on(t.usuario, t.productoId),
]);

export const panelPedidos = pgTable("panel_pedidos", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  usuario: bigint("usuario", { mode: "number" }).notNull(),
  productoId: bigint("producto_id", { mode: "number" }).notNull(),
  producto: text("producto").notNull(),
  varianteId: bigint("variante_id", { mode: "number" }),
  variante: text("variante").notNull(),
  angulo: text("angulo").notNull(),
  tienda: text("tienda").notNull(),
  nota: text("nota").notNull(),
  conceptos: jsonb("conceptos").$type<ConceptoPedido[]>().notNull(),
  estado: text("estado").notNull(),
  batchId: bigint("batch_id", { mode: "number" }),
  clave: text("clave").notNull(),
  automatico: boolean("automatico").notNull(),
  error: text("error"),
  createdAt: instant("created_at").notNull().defaultNow(),
  updatedAt: instant("updated_at").notNull().defaultNow(),
}, (t) => [
  unique().on(t.usuario, t.clave),
]);

export const panelVideos = pgTable("panel_videos", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  slug: text("slug").notNull(),
  productoId: bigint("producto_id", { mode: "number" }),
  cuenta: text("cuenta").notNull(),
  titulo: text("titulo").notNull(),
  descripcion: text("descripcion").notNull(),
  nota: text("nota").notNull(),
  videoKey: text("video_key").notNull(),
  portadaKey: text("portada_key").notNull(),
  tamano: bigint("tamano", { mode: "number" }).notNull(),
  duracionMs: integer("duracion_ms").notNull(),
  version: integer("version").notNull(),
  huella: text("huella").notNull(),
  createdBy: bigint("created_by", { mode: "number" }).notNull(),
  createdAt: instant("created_at").notNull().defaultNow(),
  updatedAt: instant("updated_at").notNull().defaultNow(),
}, (t) => [
  unique().on(t.slug),
]);

export const panelDescargas = pgTable("panel_descargas", {
  usuario: bigint("usuario", { mode: "number" }).notNull(),
  elemento: text("elemento").notNull(),
  version: integer("version").notNull(),
  updatedAt: instant("updated_at").notNull().defaultNow(),
}, (t) => [
  unique().on(t.usuario, t.elemento),
]);

export const pilares = pgTable("pilares", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  usuario: bigint("usuario", { mode: "number" }).notNull(),
  clave: text("clave").unique(),
  pedido: jsonb("pedido").$type<{ elemento: string; version: number; tipo: "texto" | "audio" | "sitio"; texto?: string; enlace?: string; cancionId?: number; sitio?: string }>().notNull(),
  cuenta: text("cuenta").notNull(),
  titulo: text("titulo").notNull(),
  detalle: text("detalle").notNull(),
  estado: text("estado").notNull().default("en_cola"),
  error: text("error"),
  elemento: text("elemento"),
  version: integer("version"),
  loteId: bigint("lote_id", { mode: "number" }),
  intento: integer("intento").notNull().default(0),
  actualizado: instant("actualizado").notNull().defaultNow(),
  fecha: instant("fecha").notNull().defaultNow(),
});
