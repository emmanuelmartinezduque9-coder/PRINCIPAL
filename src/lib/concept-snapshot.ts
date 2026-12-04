import type { ConceptVersion } from "@/server/concept-library/catalog";

/** Immutable selection: jobs consume this copy, never the current catalog entry. */
export interface ConceptSnapshot {
  template: ConceptVersion;
  scope: "solo_gancho" | "completo";
}
