import { readFileSync } from "node:fs";
import path from "node:path";
import type { Brief } from "./brief";

type Template = { id: string; family: string; name: string; originalPrompt: string; fixedMechanic: { description: string }; validation: { state: string } };
let templates: Template[] | undefined;
const normalize = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** Coincidencia literal por familia, independiente de mayúsculas, acentos y separadores. */
export function namedConceptInstructions(brief: Pick<Brief, "note" | "adaptation" | "answers">): string {
  try {
    return namedConceptText(brief);
  } catch (error) {
    console.warn("[conceptos] No se pudo leer la biblioteca de conceptos:", error);
    return "";
  }
}

function namedConceptText(brief: Pick<Brief, "note" | "adaptation" | "answers">): string {
  templates ??= (JSON.parse(readFileSync(path.resolve(process.cwd(), "reglas/biblioteca-conceptos.json"), "utf8")) as { versions: Template[] }).versions;
  const text = ` ${normalize([brief.note, brief.adaptation, brief.answers].filter(Boolean).join("\n"))} `;
  const families = [...new Set(templates.map(t => t.family))].filter(family => {
    const names = family === "1,2,3" ? [family, "uno dos tres", "eins zwei drei", "cuenta atrás"] : [family];
    return names.some(name => text.includes(` ${normalize(name)} `));
  });
  return families.map(family => {
    const chosen = templates!.filter(t => t.family === family).sort((a, b) => Number(/documented_template|validat|validado/.test(b.validation.state + b.name)) - Number(/documented_template|validat|validado/.test(a.validation.state + a.name)) || a.id.localeCompare(b.id)).slice(0, 2);
    return `\nCONCEPTO DE BIBLIOTECA «${family}». Lo que ya funcionaba se copia tal cual y luego se adapta. Copia la mecánica, adaptando producto, personas y sitio de la referencia, sin importar el decorado ni el número de personas de la plantilla. ${chosen[0].fixedMechanic.description}${family === "1,2,3" ? " Cuenta en el idioma del país; tres movimientos de subir y bajar la tela que tapa completamente el producto, después una frase y solo entonces reveal al final. El producto no se ve antes del reveal." : ""}\n${chosen.map(t => `Plantilla literal ${t.id} (${t.validation.state}):\n${t.originalPrompt}`).join("\n")}`;
  }).join("\n");
}
