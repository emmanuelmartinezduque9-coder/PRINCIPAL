/** Texto de la tarjeta calculado desde la operación y la mecánica guardada, sin otra llamada al modelo. */
export const ADAPTATION_OPERATIONS = ["misma_cuenta_otro_mercado", "otra_variante", "otro_producto", "idea_nueva"] as const;
export type AdaptationOperation = (typeof ADAPTATION_OPERATIONS)[number];

export const ADAPTATION_OPERATION_LABELS: Record<AdaptationOperation, string> = {
  misma_cuenta_otro_mercado: "Misma cuenta, otro mercado",
  otra_variante: "Otra variante",
  otro_producto: "Otro producto",
  idea_nueva: "Idea nueva",
};

export function inferredAdaptationOperation(source: { productId: number; variantId: number | null }, target: { productId: number | null; variantId: number | null }): AdaptationOperation {
  if (source.productId !== target.productId) return "otro_producto";
  return source.variantId !== target.variantId ? "otra_variante" : "misma_cuenta_otro_mercado";
}

export function adaptationSummary(operation: AdaptationOperation, mechanics?: { atencion?: string; expectativa?: string; ordenImprescindible?: string | string[] } | null) {
  const base = operation === "otro_producto"
    ? { preserved: "función narrativa, contraste, orden y ritmo", adapted: "producto, demostración y resultado según su funcionamiento; personas, mercado, idioma, textos y cuerpo de destino" }
    : operation === "otra_variante"
      ? { preserved: "mecánica, acciones, orden y ritmo", adapted: "artículo y embalaje exactos de la variante en todo el vídeo; personas, idioma, textos y cuerpo de destino" }
      : operation === "idea_nueva"
        ? { preserved: "las partes de la referencia indicadas en tus notas", adapted: "las acciones nuevas pedidas, producto, personas, mercado, idioma, textos y cuerpo de destino" }
        : { preserved: "mecánica, acciones, contraste, orden y ritmo", adapted: "identidad comercial, personas, mercado, idioma, textos, lugares y cuerpo de destino" };
  const details = [mechanics?.atencion, mechanics?.expectativa, ...(Array.isArray(mechanics?.ordenImprescindible) ? mechanics.ordenImprescindible : [mechanics?.ordenImprescindible])].filter((value): value is string => typeof value === "string" && value.trim() !== "");
  return { ...base, preserved: details.length ? `${base.preserved} · ${details.join("; ")}` : base.preserved };
}
