import { z } from "zod";
import { getGateway, type LlmGateway } from "@/llm/gateway";
import { localizeText, marketOf, type LocalizationItem } from "./localization";

type Producto = { name: string; language: string; angle?: string | null; countries?: string[] | null };
type Entrada = {
  kind: string; concepto?: boolean; editReferenceUrl?: string | null;
  main: string; automatico: boolean; tarjeta: string; pideTexto?: boolean;
  product: Producto; shots: { onScreenText: string }[]; localization?: LocalizationItem[] | null;
};

const normal = (s: string) => s.toLowerCase().match(/[\p{L}\d]+/gu)?.join(" ") ?? "";
const colaboracion = (s: string) => /×|\s+x\s+/i.test(s);

export async function corregirRotulo(input: Entrada, traducir: (original: string, cambios: LocalizationItem[]) => Promise<string>) {
  const { main, product, tarjeta, localization } = input;
  if (input.kind !== "replicar" || input.concepto || input.editReferenceUrl || !input.automatico ||
      input.pideTexto || /\b(?:text|texto|r[oó]tulo|titular|caption)s?\b/i.test(tarjeta)) return main;

  const cierre = /^(?:cta|comment|kommentier\w*|comenta|commenta|link in bio|shop now|buy now)\b/i;
  const escena = /^(?:texto (?:en|de) (?:la |el )?)?(?:cartel|letrero|ropa|camiseta|sudadera|logo|sign|shirt|sin texto|ninguno|none)\b/i;
  const rotulos = input.shots.flatMap(s => (s.onScreenText ?? "").split("\n")).map(s => s.trim()).filter(s => {
    const inicio = s.replace(/^[“"«\[(\s]+/, "");
    return inicio && !cierre.test(inicio) && !escena.test(inicio);
  });
  const original = rotulos[0];
  if (!original) return main;

  // El propio target de un rótulo puede contener la invención (522).
  const referencia = rotulos.join(" ");
  const cambios = (localization ?? []).filter(c => ["marca", "tienda", "lugar"].includes(c.kind) &&
    normal(c.original) && (` ${normal(referencia)} `).includes(` ${normal(c.original)} `));
  const permitido = [referencia, localizeText(referencia, marketOf(product)), tarjeta, product.name, ...cambios.map(c => c.target)].join(" ");
  const palabras = new Set(normal(permitido).split(" "));
  const ficha = new Set(normal(product.angle ?? "").split(" "));
  const marcaNueva = (main.match(/[\p{L}\d]+/gu) ?? []).some(p =>
    !palabras.has(p.toLowerCase()) && ficha.has(p.toLowerCase()) && (p.length >= 4 || /^[A-Z]{2,}$/.test(p)));
  if (!marcaNueva && (!colaboracion(main) || colaboracion(permitido))) return main;
  try {
    const texto = (await traducir(original, cambios)).trim();
    if (!texto) throw new Error("Traducción vacía");
    for (const c of localization ?? []) {
      if (c.kind === "rotulo" && normal(c.original) === normal(original)) c.target = texto;
    }
    return texto;
  } catch (error) {
    console.warn("No se pudo traducir el rótulo de la réplica. Se conserva el anterior.", error);
    return main;
  }
}

export function traductorRotulo(product: Producto, userId: number, productId: number, stepKey: string, gateway?: LlmGateway) {
  return async (original: string, cambios: LocalizationItem[]) => {
    const respuesta = await (gateway ?? getGateway()).call({
      tier: "medium", userId, productId, stepKey, rules: [], maxTokens: 300,
      schema: z.object({ main: z.string() }),
      instructions: `Traduce solo el rótulo al idioma ${product.language} de forma natural para ${marketOf(product).countryEs}. Conserva sentido, tono y emojis. Aplica los cambios de tienda y marca indicados. Sustituye el producto original por ${product.name} solo si se nombra. No inventes marcas ni otro gancho.`,
      content: JSON.stringify({ original, cambios }),
    });
    return localizeText(respuesta.data!.main, marketOf(product), cambios);
  };
}
