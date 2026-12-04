import { createHash } from "node:crypto";

export type Origin = { path: string; section: string; line?: number; sha256: string };
export type ConceptVersion = {
  id: string;
  family: string;
  name: string;
  type: "gancho" | "cuerpo" | "secuencia";
  version: string;
  originalPrompt: string;
  promptHash: string;
  sourceAccount: string | null;
  origins: Origin[];
  registeredRecords: Record<string, unknown>[];
  fixedMechanic: { description: string; source: string; reviewed: boolean };
  adaptableVariables: string[];
  compatibility: { mode: "general" | "specialized" | "unreviewed"; products: string[]; evidence: string };
  models: { sourceModel: string | null; verifiedProviderModels: string[] };
  referenceRequirements: string[];
  validation: { state: "documented_template" | "pending" | "rejected"; scope: "prompt"; evidence: Origin[]; note: string };
  examples: { kind: "image" | "video"; sourceId: string; accessible: false }[];
};
export type Catalog = { format: 1; sources: Origin[]; omissions: { path: string; reason: string }[]; versions: ConceptVersion[] };
export const hash = (text: string) => createHash("sha256").update(text, "utf8").digest("hex");
export const initialFamilies = [
  "1,2,3", "SACAR PRODUCTO DE LA CAJA", "ABRIR LA CAJA Y VER EL PRODUCTO DENTRO",
  "COGER LA CAJA DEL ESTANTE", "LEVANTAR LA CAJA Y MOSTRARLA", "COLOCAR LA CAJA EN EL CARRITO POV",
  "ARRASAR CON LAS CAJAS DEL ESTANTE", "DEJAR CAER CAFE", "DEJAR CAER EL CAFE ANTE EL ESCAPARATE",
  "ESCUPIR EL CAFE Y GIRO AL ESTANTE", "BOTELLA CAE Y GIRO AL MURO DE CAJAS", "NO WAY REGALO (aleman)",
  "REGALO DESENVOLVER MMS", "TIENDA SENALA Y GIRO A LOS BUZOS", "SORPRESA Y BARRIDO A LOS BUZOS",
  "COLA EN LA TIENDA CON LOS PERROS", "POV ACERCARSE A LA TIENDA", "ESCANEAR LA CAJA EN LA CAJA REGISTRADORA",
] as const;

/** No clasificar por contenido inferido: la procedencia explícita manda sobre un nombre parecido. */
export function familyOf(name: string): string {
  if (/^1,2,3(?:\s|$)/i.test(name)) return "1,2,3";
  const exact = initialFamilies.find((f) => name.toUpperCase() === f.toUpperCase());
  return exact ?? name;
}

/** Mantiene los bytes del cuerpo; nunca trim/reemplazos dentro del prompt original. */
export function masterSections(text: string) {
  const headers = [...text.matchAll(/^## ([^\r\n]+)\r?\n/gm)];
  return headers.map((m, i) => {
    const start = m.index! + m[0].length;
    let body = text.slice(start, headers[i + 1]?.index ?? text.length);
    // El separador Markdown entre entradas no forma parte del prompt.
    body = body.replace(/\r?\n---\s*$/, "");
    return { name: m[1], prompt: body, line: text.slice(0, start).split("\n").length };
  });
}

export function validateCatalog(catalog: Catalog): void {
  if (catalog.format !== 1 || !catalog.versions.length) throw new Error("Catálogo vacío o formato desconocido");
  const ids = new Set<string>();
  for (const v of catalog.versions) {
    if (ids.has(v.id)) throw new Error(`Versión duplicada: ${v.id}`);
    ids.add(v.id);
    if (!v.originalPrompt.trim() || v.promptHash !== hash(v.originalPrompt)) throw new Error(`Prompt alterado: ${v.name}`);
    if (v.version !== hash(JSON.stringify({ family: v.family, promptHash: v.promptHash, sourceAccount: v.sourceAccount }))) {
      throw new Error(`Identidad alterada: ${v.name}`);
    }
    if (v.id !== v.version || !v.origins.length) throw new Error(`Procedencia incompleta: ${v.name}`);
    if (v.validation.state === "documented_template" && !v.validation.evidence.length) throw new Error(`Sin evidencia: ${v.name}`);
  }
  for (const family of initialFamilies) {
    if (!catalog.versions.some((v) => v.family === family && v.sourceAccount === null)) throw new Error(`Falta familia: ${family}`);
  }
}
