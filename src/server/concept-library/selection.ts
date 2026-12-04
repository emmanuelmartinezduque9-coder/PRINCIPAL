import type { AuthUser } from "@/server/auth";
import { HttpError } from "@/server/http";
import { getProductFor } from "@/server/products";
import type { ConceptSnapshot } from "@/lib/concept-snapshot";
import { hash, initialFamilies, type ConceptVersion } from "./catalog";
import { listConceptLibrary } from "./store";

/** The destination is authorized before resolving its library owner. No client owner IDs. */
export async function conceptsForProduct(user: AuthUser, productId: number) {
  const product = await getProductFor(user, productId);
  const versions = await listConceptLibrary(product.createdBy ?? user.id);
  return { product, versions: versions.map((row) => row.definition) };
}

export function groupConceptFamilies(versions: ConceptVersion[]) {
  const groups = new Map<string, ConceptVersion[]>();
  for (const version of versions) {
    // Imported unidentified history is preserved, but cannot masquerade as a ready recipe.
    if (version.compatibility.mode === "unreviewed") continue;
    const entries = groups.get(version.family) ?? [];
    entries.push(version);
    groups.set(version.family, entries);
  }
  const priority = (name: string) => {
    const index = (initialFamilies as readonly string[]).indexOf(name);
    return index < 0 ? initialFamilies.length : index;
  };
  return [...groups].map(([family, versions]) => ({ family, versions })).sort((a, b) => priority(a.family) - priority(b.family) || a.family.localeCompare(b.family, "es"));
}

export async function selectConceptSnapshot(user: AuthUser, productId: number, version: unknown, scope: unknown): Promise<ConceptSnapshot> {
  if (typeof version !== "string" || !/^[a-f0-9]{64}$/.test(version)) throw new HttpError(400, "Elige una versión de la biblioteca.");
  if (scope !== "solo_gancho" && scope !== "completo") throw new HttpError(400, "Elige el alcance del concepto.");
  const { product, versions } = await conceptsForProduct(user, productId);
  const template = versions.find((entry) => entry.version === version);
  if (!template) throw new HttpError(404, "Versión de biblioteca no encontrada.");
  if (template.promptHash !== hash(template.originalPrompt) || template.version !== hash(JSON.stringify({ family: template.family, promptHash: template.promptHash, sourceAccount: template.sourceAccount }))) throw new HttpError(409, "La integridad de esta versión no coincide. No se ha creado el encargo.");
  if (template.compatibility.mode === "unreviewed" || template.validation.state === "rejected") throw new HttpError(400, "Esta versión todavía no está disponible para generar.");
  if (scope === "solo_gancho" && template.type === "cuerpo") throw new HttpError(400, "Esta versión es un cuerpo, no un gancho.");
  if (template.compatibility.mode === "specialized" && !template.compatibility.products.some((name) => product.name.toLocaleLowerCase().includes(name.toLocaleLowerCase()))) throw new HttpError(400, "Este concepto especializado no es compatible con el producto elegido.");
  return { template: structuredClone(template), scope };
}
