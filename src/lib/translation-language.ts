/** Idioma de destino de la traducción, según el producto. */
export function translationHint(language: string): string {
  const names: Record<string, string> = {
    de: "alemán", en: "inglés", it: "italiano", fr: "francés", es: "español",
    pt: "portugués", pl: "polaco", sv: "sueco", fi: "finés", tr: "turco",
  };
  return names[language] ? `al ${names[language]}` : "al idioma del producto";
}
