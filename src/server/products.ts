import { enMercado } from "@/lib/mercados";
import { isWorkMode, type ProductPhysicalFacts } from "@/lib/product-physical-facts";
import { and, desc, eq, inArray, isNotNull, isNull } from "drizzle-orm";
import { getDb, schema } from "@/db/client";
import { productScope, scopedProducts } from "@/server/access";
import type { AuthUser } from "@/server/auth";
import { HttpError } from "@/server/http";

/** Productos: qué son y para qué idioma y países se preparan. La visibilidad la decide `access.ts`. */

export type Product = typeof schema.products.$inferSelect;

export const LANGUAGES = ["de", "it", "en", "fr"] as const;
export const COUNTRIES = ["DE", "AT", "CH", "IT", "FR", "US"] as const;

const MAX_NAME = 200;
const MAX_SUMMARY = 1000;

const NOT_FOUND = "Producto no encontrado.";

/**
 * Un producto visible para `user`. Si no existe o no es suyo, el mismo 404: una sola consulta
 * con el ámbito incluido, así no se puede distinguir un caso del otro.
 */
export async function getProductFor(user: AuthUser, productId: number): Promise<Product> {
  if (!Number.isSafeInteger(productId) || productId <= 0) throw new HttpError(404, NOT_FOUND);
  const [product] = await scopedProducts(user, eq(schema.products.id, productId));
  if (!product) throw new HttpError(404, NOT_FOUND);
  return product;
}

/** El producto de un vídeo, con el país y el idioma elegidos al activar «Traducción» en su lote (`lib/mercados.ts`). */
export async function getVideoProduct(user: AuthUser, video: { productId: number; targetCountry: string | null }): Promise<Product> {
  return enMercado(await getProductFor(user, video.productId), video.targetCountry);
}

/**
 * Qué productos archivados entran en una lista: `no` (por defecto: listas y selectores), `solo`
 * (la vista de archivados del dueño) o `todos` (para saber qué ids ve una persona, p. ej. al
 * enseñar un lote antiguo con un producto ya archivado).
 */
export type ArchivedFilter = "no" | "solo" | "todos";

/** Nombre para enseñar: con el emoji delante si lo tiene. */
export const productDisplayName = (product: { name: string; emoji: string | null }) =>
  product.emoji ? `${product.emoji} ${product.name}` : product.name;

/** Productos visibles para `user`, los más recientes primero. Sin archivados salvo que se pidan. */
export async function listProductsFor(user: AuthUser, archived: ArchivedFilter = "no"): Promise<Product[]> {
  const where =
    archived === "no" ? isNull(schema.products.archivedAt) : archived === "solo" ? isNotNull(schema.products.archivedAt) : undefined;
  return scopedProducts(user, where).orderBy(desc(schema.products.createdAt), desc(schema.products.id));
}

/**
 * Id y nombre de TODOS los productos activos, sin mirar quién los ve. Solo para reconocer de qué producto es un clip
 * de la biblioteca por su prompt (`body-classifier.ts`); el cuerpo luego lo ve quien ve el producto.
 */
/** Fotos de un producto con esos papeles (análisis de la competencia: verdad física del producto). */
export async function productPhotosWithRoles(productId: number, roles: string[], limit = 8) {
  return getDb().select({ id: schema.productPhotos.id, role: schema.productPhotos.role, mime: schema.productPhotos.mime, data: schema.productPhotos.data }).from(schema.productPhotos)
    .where(and(eq(schema.productPhotos.productId, productId), inArray(schema.productPhotos.role, roles))).limit(limit);
}

/** Quién creó cada producto (para los trabajos que se piden en su nombre). */
export async function productCreators(ids: number[]): Promise<Map<number, number>> {
  if (!ids.length) return new Map();
  const rows = await getDb().select({ id: schema.products.id, by: schema.products.createdBy }).from(schema.products).where(inArray(schema.products.id, ids));
  return new Map(rows.map((r) => [r.id, r.by ?? 1]));
}

export async function listActiveProductNames(): Promise<Array<{ id: number; name: string }>> {
  return getDb().select({ id: schema.products.id, name: schema.products.name }).from(schema.products).where(isNull(schema.products.archivedAt));
}

/** Cuántos productos archivados ve `user`. */
export async function countArchivedProducts(user: AuthUser): Promise<number> {
  return (await scopedProducts(user, isNotNull(schema.products.archivedAt))).length;
}

const MAX_EMOJI = 16;

/**
 * Emoji del producto: `null` lo quita; si no, uno o varios emoji (los compuestos, como 💇‍♀️ o una
 * bandera, cuentan como varios caracteres), hasta 16 caracteres y sin letras, números ni espacios.
 */
export function validateEmoji(value: unknown): string | null {
  if (value === null) return null;
  if (typeof value !== "string") throw new HttpError(400, "Emoji no válido.");
  const emoji = value.trim();
  if (!emoji) return null;
  if ([...emoji].length > MAX_EMOJI) throw new HttpError(400, "Emoji demasiado largo.");
  if (/[\p{L}\p{N}\s]/u.test(emoji) || !/\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(emoji)) {
    throw new HttpError(400, "Emoji no válido.");
  }
  return emoji;
}

const EMPTY_FACTS: ProductPhysicalFacts = { lengthCm: null, widthCm: null, heightCm: null, comparisonObject: null, mountingPoint: null, source: null };

/** Valida medidas reales sin convertir valores vacíos en centímetros inventados. */
export function validatePhysicalFacts(value: unknown): ProductPhysicalFacts | null {
  if (value === null) return null;
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new HttpError(400, "Datos físicos no válidos.");
  const input = value as Record<string, unknown>;
  const dimension = (key: string) => {
    const n = input[key];
    if (n == null) return null;
    if (typeof n !== "number" || !Number.isFinite(n) || n <= 0 || n > 100000) throw new HttpError(400, "Las medidas deben ser números positivos en centímetros.");
    return n;
  };
  const text = (key: string) => {
    const t = input[key];
    if (t == null) return null;
    if (typeof t !== "string" || t.length > 1000) throw new HttpError(400, "Descripción física no válida (máximo 1000 caracteres).");
    return t.trim() || null;
  };
  return { lengthCm: dimension("lengthCm"), widthCm: dimension("widthCm"), heightCm: dimension("heightCm"), comparisonObject: text("comparisonObject"), mountingPoint: text("mountingPoint"), source: text("source"), ...(input.workMode == null ? {} : { workMode: workMode(input.workMode) }) };

  function workMode(mode: unknown) {
    if (!isWorkMode(mode)) throw new HttpError(400, "Forma de funcionar no válida.");
    return mode;
  }
}

/**
 * Las reglas de los datos de un producto (nombre, frase, idioma y países), con los valores por
 * defecto. Lanza 400 con un mensaje para la persona. La usan crear, cambiar y el importador.
 */
export function validateProductInput(input: { name: string; summary: string; language?: string; countries?: string[]; kind?: string; bodyRecipe?: string | null; physicalFacts?: unknown }) {
  const name = input.name.trim();
  const summary = input.summary.trim();
  if (!name) throw new HttpError(400, "Escribe el nombre del producto.");
  if (name.length > MAX_NAME) throw new HttpError(400, `El nombre no puede tener más de ${MAX_NAME} caracteres.`);
  if (!summary) throw new HttpError(400, "Escribe en una frase qué hace el producto.");
  if (summary.length > MAX_SUMMARY) {
    throw new HttpError(400, `La frase no puede tener más de ${MAX_SUMMARY} caracteres.`);
  }
  const kind = input.kind ?? "fisico";
  if (kind !== "fisico" && kind !== "cancion") throw new HttpError(400, "Tipo de producto no válido.");
  const language = input.language ?? "de";
  if (!(LANGUAGES as readonly string[]).includes(language)) throw new HttpError(400, "Idioma no disponible.");
  const countries = [...new Set(input.countries ?? ["DE", "AT", "CH"])];
  if (countries.length === 0) throw new HttpError(400, "Elige al menos un país.");
  if (!countries.every((c) => (COUNTRIES as readonly string[]).includes(c))) {
    throw new HttpError(400, "País no disponible.");
  }
  return { ...(input.bodyRecipe === undefined ? {} : { bodyRecipe: input.bodyRecipe?.trim() || null }), name, summary, language, countries, kind: kind as Product["kind"], ...(input.physicalFacts === undefined ? {} : { physicalFacts: validatePhysicalFacts(input.physicalFacts) }) };
}

/** Crea un producto. Si lo crea un colaborador, queda asignado a él en la misma operación. */
export async function createProduct(
  user: AuthUser,
  input: { name: string; summary: string; language?: string; countries?: string[]; kind?: string; bodyRecipe?: string | null; physicalFacts?: unknown },
  options: {
    /** Enlace del que sale (alta desde un enlace). */
    sourceUrl?: string;
    /** Algo más que debe quedar en la misma operación (p. ej. el alta automática). */
    alsoInTx?: (tx: ProductTx, product: Product) => Promise<void>;
  } = {},
): Promise<Product> {
  const values = validateProductInput(input);
  return getDb().transaction(async (tx) => {
    const [product] = await tx
      .insert(schema.products)
      .values({ ...values, createdBy: user.id, sourceUrl: options.sourceUrl ?? null })
      .returning();
    if (user.role !== "dueno") {
      await tx
        .insert(schema.productAssignments)
        .values({ productId: product.id, userId: user.id, assignedBy: user.id });
    }
    await options.alsoInTx?.(tx, product);
    return product;
  });
}

export type ProductTx = Parameters<Parameters<ReturnType<typeof getDb>["transaction"]>[0]>[0];

/**
 * Lo que el sistema rellena solo (el alta desde un enlace): nombre, frase, nicho, audiencia,
 * ángulo, emoji y enlace de origen. Quien llama ya comprobó el acceso al producto. Recorta a los
 * máximos de siempre; lo que no se envía se queda igual.
 */
export async function setProductFacts(
  productId: number,
  facts: { name?: string; summary?: string; niche?: string | null; audience?: string | null; angle?: string | null; emoji?: string | null; sourceUrl?: string; physicalFacts?: unknown },
): Promise<void> {
  const clip = (value: string | null | undefined, max: number) => (value == null ? value : value.trim().slice(0, max) || null);
  const changes: Partial<typeof schema.products.$inferInsert> = {};
  if (facts.name?.trim()) changes.name = facts.name.trim().slice(0, MAX_NAME);
  if (facts.summary?.trim()) changes.summary = facts.summary.trim().slice(0, MAX_SUMMARY);
  if (facts.niche !== undefined) changes.niche = clip(facts.niche, 300);
  if (facts.audience !== undefined) changes.audience = clip(facts.audience, 300);
  if (facts.angle !== undefined) changes.angle = clip(facts.angle, 300);
  if (facts.emoji !== undefined) {
    try {
      changes.emoji = validateEmoji(facts.emoji);
    } catch {
      // Un emoji que no vale no impide guardar lo demás.
    }
  }
  if (facts.sourceUrl) changes.sourceUrl = facts.sourceUrl;
  if (facts.physicalFacts !== undefined) {
    const next = validatePhysicalFacts(facts.physicalFacts);
    // Volver a analizar el producto no borra la forma de funcionar elegida en la ficha.
    const [current] = await getDb().select({ facts: schema.products.physicalFacts }).from(schema.products).where(eq(schema.products.id, productId));
    const workMode = next?.workMode ?? current?.facts?.workMode;
    changes.physicalFacts = workMode ? { ...(next ?? EMPTY_FACTS), workMode } : next;
  }
  if (Object.keys(changes).length === 0) return;
  await getDb().update(schema.products).set(changes).where(eq(schema.products.id, productId));
}

/** Todos los productos sin archivar, para repasos automáticos que no hace ninguna persona. */
export async function activeProducts(): Promise<Product[]> {
  return getDb().select().from(schema.products).where(isNull(schema.products.archivedAt));
}

/** Nombres de todos los productos (para no repetir raíces al elegir una marca nueva). */
export async function allProductNames(): Promise<string[]> {
  const rows = await getDb().select({ name: schema.products.name }).from(schema.products);
  return [...new Set(rows.map((row) => row.name))];
}

export interface ProductChanges {
  bodyRecipe?: string | null;
  physicalFacts?: unknown;
  kind?: string;
  name?: string;
  summary?: string;
  language?: string;
  countries?: string[];
  /** Avatar habitual de los vídeos nuevos: `elegido` (con una foto de avatar del producto o `null`), `sin_sustitucion` o `nadie`. */
  defaultAvatarMode?: unknown;
  defaultAvatarPhotoId?: unknown;
  /** Texto con el emoji, o `null` para quitarlo. */
  emoji?: unknown;
  /** Archivar (`true`) o desarchivar (`false`). Solo el dueño. */
  archived?: unknown;
  /** Nicho, audiencia y ángulo actuales: texto (hasta 300 caracteres) o `null` para quitarlo. */
  niche?: unknown;
  audience?: unknown;
  /** Memoria del producto para todos sus vídeos: texto (hasta 1500 caracteres) o `null` para quitarla. */
  videoMemory?: unknown;
  angle?: unknown;
}

const MAX_FOCUS = 300;
/** Lo más largo que se guarda de la memoria del producto. */
export const MAX_VIDEO_MEMORY = 1500;

/** Nicho, audiencia o ángulo: texto recortado o `null`. Lanza 400 si no vale. */
function focusText(value: unknown, what: string): string | null {
  if (value === null) return null;
  if (typeof value !== "string") throw new HttpError(400, `${what} no válido.`);
  const text = value.trim();
  if (text.length > MAX_FOCUS) throw new HttpError(400, `${what} no puede tener más de ${MAX_FOCUS} caracteres.`);
  return text || null;
}

/** La memoria del producto: texto recortado o `null`. Lanza 400 si no vale. */
export function memoryText(value: unknown): string | null {
  if (value === null) return null;
  if (typeof value !== "string") throw new HttpError(400, "La memoria del producto tiene que ser texto.");
  const text = value.trim();
  if (text.length > MAX_VIDEO_MEMORY) throw new HttpError(400, `La memoria del producto admite como mucho ${MAX_VIDEO_MEMORY} caracteres.`);
  return text || null;
}

const AVATAR_MODES = ["elegido", "sin_sustitucion", "nadie"];

/** Comprueba el avatar habitual (400 si no vale) y devuelve las columnas que cambian. */
async function checkDefaultAvatar(
  current: Product,
  changes: ProductChanges,
): Promise<{ defaultAvatarMode?: string; defaultAvatarPhotoId?: number | null }> {
  if (changes.defaultAvatarMode === undefined && changes.defaultAvatarPhotoId === undefined) return {};
  // Elegir una foto sin decir el modo pasa a «elegido».
  const pickingPhoto = changes.defaultAvatarMode === undefined && changes.defaultAvatarPhotoId !== undefined && changes.defaultAvatarPhotoId !== null;
  const mode = changes.defaultAvatarMode ?? (pickingPhoto ? "elegido" : current.defaultAvatarMode);
  if (typeof mode !== "string" || !AVATAR_MODES.includes(mode)) throw new HttpError(400, "Valor no válido.");
  // Otro modo quita la foto.
  let photoId = changes.defaultAvatarPhotoId === undefined ? (mode === "elegido" ? current.defaultAvatarPhotoId : null) : changes.defaultAvatarPhotoId;
  if (photoId !== null && (!Number.isSafeInteger(photoId) || (photoId as number) <= 0)) throw new HttpError(400, "Valor no válido.");
  if (photoId !== null && changes.defaultAvatarMode !== undefined && mode !== "elegido") {
    throw new HttpError(400, "Con «Sin sustitución» o «No aparece nadie» no se elige avatar.");
  }
  if (photoId !== null) {
    const [photo] = await getDb()
      .select({ id: schema.productPhotos.id })
      .from(schema.productPhotos)
      .where(
        and(
          eq(schema.productPhotos.id, photoId as number),
          eq(schema.productPhotos.productId, current.id),
          eq(schema.productPhotos.role, "avatar"),
        ),
      );
    if (!photo) throw new HttpError(400, "Elige una foto con papel «Avatar» de este producto.");
  }
  if (mode !== "elegido") photoId = null;
  return { defaultAvatarMode: photoId !== null ? "elegido" : mode, defaultAvatarPhotoId: photoId as number | null };
}

/**
 * Cambia los datos de un producto que `user` puede ver (también su avatar habitual); lo que no se
 * envía se queda igual.
 * El ámbito se aplica también en la propia escritura: un producto ajeno (o que deja de estar
 * asignado entre la lectura y el cambio) responde 404 y no se toca.
 */
export async function updateProduct(user: AuthUser, productId: number, changes: ProductChanges): Promise<Product> {
  const current = await getProductFor(user, productId);
  const extra: { emoji?: string | null; archivedAt?: Date | null; niche?: string | null; audience?: string | null; angle?: string | null; videoMemory?: string | null } = {};
  if (changes.emoji !== undefined) extra.emoji = validateEmoji(changes.emoji);
  if (changes.niche !== undefined) extra.niche = focusText(changes.niche, "Nicho");
  if (changes.audience !== undefined) extra.audience = focusText(changes.audience, "Audiencia");
  if (changes.angle !== undefined) extra.angle = focusText(changes.angle, "Ángulo");
  if (changes.videoMemory !== undefined) extra.videoMemory = memoryText(changes.videoMemory);
  if (changes.archived !== undefined) {
    if (typeof changes.archived !== "boolean") throw new HttpError(400, "Valor no válido.");
    // Archivar de nuevo conserva la fecha de la primera vez.
    extra.archivedAt = changes.archived ? (current.archivedAt ?? new Date()) : null;
  }
  const values = validateProductInput({
    bodyRecipe: changes.bodyRecipe,
    physicalFacts: changes.physicalFacts,
    kind: changes.kind ?? current.kind,
    name: changes.name ?? current.name,
    summary: changes.summary ?? current.summary,
    language: changes.language ?? current.language,
    countries: changes.countries ?? current.countries,
  });
  const avatar = await checkDefaultAvatar(current, changes);
  const [product] = await getDb()
    .update(schema.products)
    .set({ ...values, ...avatar, ...extra })
    .where(and(eq(schema.products.id, current.id), productScope(user)))
    .returning();
  if (!product) throw new HttpError(404, NOT_FOUND);
  return product;
}

/**
 * Nombre de cada producto por id, sin filtrar por persona: para pantallas del dueño (gasto,
 * personas) que ya tienen los ids de datos que pueden ver. Los ids desconocidos se omiten.
 */
export async function productNamesByIds(ids: number[]): Promise<Map<number, string>> {
  const unique = [...new Set(ids)].filter((id) => Number.isSafeInteger(id) && id > 0);
  if (unique.length === 0) return new Map();
  const rows = await getDb()
    .select({ id: schema.products.id, name: schema.products.name })
    .from(schema.products)
    .where(inArray(schema.products.id, unique));
  return new Map(rows.map((row) => [row.id, row.name]));
}

/** Quién creó un producto (para hacer en su nombre lo que se genera solo). `null` si no existe. */
export async function productOwnerId(productId: number): Promise<number | null> {
  const [row] = await getDb().select({ createdBy: schema.products.createdBy }).from(schema.products).where(eq(schema.products.id, productId));
  return row?.createdBy ?? null;
}

/** Móvil y cuentas de un producto (productos delegados al móvil). Sin comprobar acceso: quien llama ya lo hizo. */
export async function productDelegation(productId: number): Promise<{ phoneId: number | null; instagramAccount: string | null; facebookAccount: string | null; publishGapHours: number } | null> {
  const [row] = await getDb()
    .select({ phoneId: schema.products.phoneId, instagramAccount: schema.products.instagramAccount, facebookAccount: schema.products.facebookAccount, publishGapHours: schema.products.publishGapHours })
    .from(schema.products)
    .where(eq(schema.products.id, productId));
  return row ?? null;
}

/** Guarda el móvil y las cuentas de un producto (ya comprobados por `phones.ts`). */
export async function saveProductDelegation(
  productId: number,
  input: { phoneId: number | null; instagramAccount: string | null; facebookAccount: string | null; publishGapHours: number },
): Promise<void> {
  await getDb().update(schema.products).set(input).where(eq(schema.products.id, productId));
}

/** Mercado de productos conocidos por el motor; la lectura permanece en la capa de productos. */
export async function productMarketsByIds(ids: number[]): Promise<Map<number, { language: string; countries: string[] }>> {
  if (!ids.length) return new Map();
  const rows = await getDb().select({ id: schema.products.id, language: schema.products.language, countries: schema.products.countries }).from(schema.products).where(inArray(schema.products.id, [...new Set(ids)]));
  return new Map(rows.map((r) => [r.id, { language: r.language, countries: r.countries }]));
}

export interface ProductLabel { id: number; name: string; language: string; countries: string[] }

/** Nombre y mercado de los productos de los pedidos al chat (quien llama ya filtró qué pedidos se ven). */
export async function productLabelsByIds(ids: number[]): Promise<Map<number, ProductLabel>> {
  if (!ids.length) return new Map();
  const { id, name, language, countries } = schema.products;
  const rows = await getDb().select({ id, name, language, countries }).from(schema.products).where(inArray(id, [...new Set(ids)]));
  return new Map(rows.map((row) => [row.id, row]));
}

/** Lectura interna del worker para descubrir referencias y atribuir gasto, sin sesión HTTP. */
export async function listCerebroProducts(): Promise<Product[]> {
  return getDb().select().from(schema.products);
}

/** Lectura interna para los trabajos de canciones, sin sesión HTTP. */
export async function songProducts(): Promise<Product[]> {
  return getDb().select().from(schema.products).where(eq(schema.products.kind, "cancion"));
}

/** Identidad comercial para comprobaciones internas; quien llama ya comprobó el acceso al vídeo. */
export async function productIdentity(productId: number): Promise<Pick<Product, "name" | "instagramAccount" | "facebookAccount"> | undefined> {
  const [product] = await getDb()
    .select({ name: schema.products.name, instagramAccount: schema.products.instagramAccount, facebookAccount: schema.products.facebookAccount })
    .from(schema.products).where(eq(schema.products.id, productId));
  return product;
}

/** Lo que hace falta para saber qué clase de producto es (p. ej. una lámpara de pared) al montar su vídeo. */
export async function productKindFacts(productId: number): Promise<Pick<Product, "kind" | "name" | "summary" | "physicalFacts"> | undefined> {
  const [row] = await getDb().select({ kind: schema.products.kind, name: schema.products.name, summary: schema.products.summary, physicalFacts: schema.products.physicalFacts }).from(schema.products).where(eq(schema.products.id, productId));
  return row;
}

/** Autor del producto para encaminar tareas internas al Mac, sin conceder visibilidad. */
export async function productMacRequester(productId: number): Promise<{ createdBy: number } | undefined> {
  const [product] = await getDb().select({ createdBy: schema.products.createdBy }).from(schema.products)
    .where(eq(schema.products.id, productId));
  return product;
}

/** La memoria del producto (`products.video_memory`) para los vídeos, o `null`. Sin comprobar acceso: la usa el motor. */
export async function productVideoMemory(productId: number): Promise<string | null> {
  const [row] = await getDb().select({ memory: schema.products.videoMemory }).from(schema.products).where(eq(schema.products.id, productId));
  return row?.memory ?? null;
}

/** Datos del producto para escribir la descripción de un vídeo (sin usuario: lo llama el montaje). */
export async function productForDescription(productId: number) {
  const [row] = await getDb().select().from(schema.products).where(eq(schema.products.id, productId));
  return row ?? null;
}
