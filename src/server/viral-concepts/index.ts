import { and, asc, eq } from "drizzle-orm";
import { getDb, schema } from "@/db/client";
import type { AuthUser } from "@/server/auth";
import { HttpError } from "@/server/http";
import { getProductFor } from "@/server/products";
import { addVideoToBatch, createBatch } from "@/server/videos/batches";
import { checkVariantChoice } from "@/server/videos/videos";
import { conceptAdaptationText, normalizeReferenceUrls, selectTestConcepts } from "./pure";

const table = schema.viralConcepts;
export type ViralConcept = typeof table.$inferSelect;
const scope = (user: AuthUser, id?: number) => and(eq(table.ownerUserId, user.id), id === undefined ? undefined : eq(table.id, id));
export async function listViralConcepts(user: AuthUser) {
  return getDb().select().from(table).where(scope(user)).orderBy(asc(table.position), asc(table.id));
}
function values(input: Record<string, unknown>, creating = false) {
  const result: Partial<typeof table.$inferInsert> = {};
  if (creating || input.name !== undefined) {
    if (typeof input.name !== "string" || !input.name.trim() || input.name.trim().length > 200) throw new HttpError(400, "Escribe un nombre de hasta 200 caracteres.");
    result.name = input.name.trim();
  }
  if (input.notes !== undefined) {
    if (input.notes !== null && (typeof input.notes !== "string" || input.notes.length > 10000)) throw new HttpError(400, "Las notas admiten hasta 10.000 caracteres.");
    result.notes = typeof input.notes === "string" ? input.notes.trim() || null : null;
  }
  if (creating || input.referenceUrls !== undefined) result.referenceUrls = normalizeReferenceUrls(input.referenceUrls);
  if (input.active !== undefined) {
    if (typeof input.active !== "boolean") throw new HttpError(400, "Estado no válido.");
    result.active = input.active;
  }
  if (input.position !== undefined) {
    if (!Number.isSafeInteger(input.position) || (input.position as number) < 0 || (input.position as number) > 2147483647) throw new HttpError(400, "Posición no válida.");
    result.position = input.position as number;
  }
  return result;
}
export async function createViralConcept(user: AuthUser, input: Record<string, unknown>) {
  const clean = values(input, true);
  const [concept] = await getDb().insert(table).values({ ...clean, name: clean.name!, referenceUrls: clean.referenceUrls!, ownerUserId: user.id }).returning();
  return concept;
}
export async function updateViralConcept(user: AuthUser, id: number, patch: Record<string, unknown>) {
  const [concept] = await getDb().update(table).set({ ...values(patch), updatedAt: new Date() }).where(scope(user, id)).returning();
  if (!concept) throw new HttpError(404, "Concepto no encontrado.");
  return concept;
}
export async function deleteViralConcept(user: AuthUser, id: number) {
  const [concept] = await getDb().delete(table).where(scope(user, id)).returning({ id: table.id });
  if (!concept) throw new HttpError(404, "Concepto no encontrado.");
}
export async function testProduct(user: AuthUser, input: { productId?: unknown; variantId?: unknown; conceptIds?: unknown; avatarMode?: unknown; avatarLibraryId?: unknown; songId?: unknown }) {
  if (!Number.isSafeInteger(input.productId) || (input.productId as number) <= 0) throw new HttpError(400, "Elige un producto.");
  const product = await getProductFor(user, input.productId as number);
  const variantId = await checkVariantChoice(user, product.id, input.variantId ?? null);
  const concepts = selectTestConcepts(await listViralConcepts(user), input.conceptIds);
  const date = new Intl.DateTimeFormat("es-ES", { timeZone: "Europe/Madrid", day: "2-digit", month: "2-digit", year: "numeric" }).format(new Date());
  const batch = await createBatch(user, `Test ${product.name.slice(0, 82)} · ${date}`);
  const created: { conceptId: number; videoId: number }[] = [];
  const failed: { conceptId: number; name: string; error: string }[] = [];
  for (const [index, concept] of concepts.entries()) {
    try {
      const video = await addVideoToBatch(user, batch.id, { productId: product.id, variantId, kind: "desde_cero", linkUrl: concept.referenceUrls[0], adaptation: conceptAdaptationText(concept, product), avatarMode: input.avatarMode ?? "automatico", avatarPhotoId: null, avatarLibraryId: input.avatarLibraryId, songId: input.songId });
      created.push({ conceptId: concept.id, videoId: video.id });
    } catch (error) {
      if (index === 0 && error instanceof HttpError && error.status === 409) {
        // Mac desconectado u otro bloqueo igual para todos: no se deja un lote vacío.
        await getDb().delete(schema.batches).where(eq(schema.batches.id, batch.id));
        throw error;
      }
      if (!(error instanceof HttpError)) console.error("[conceptos-virales] No se pudo añadir el concepto", concept.id, error);
      failed.push({ conceptId: concept.id, name: concept.name, error: error instanceof HttpError ? error.message : "No se pudo crear el vídeo." });
    }
  }
  return { batchId: batch.id, created, failed };
}
