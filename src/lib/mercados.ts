/**
 * Países a los que se puede llevar un vídeo al activar «Traducción» en el lote (orden de Emmanuel, 23/12/2026:
 * «cuando se activa la traducción… quiero que haya para varios países»). El vídeo guarda el país elegido y todo su
 * recorrido (desglose, imagen, clip, voz, rótulos, CTA y localización) usa ese país y su idioma, no los del producto.
 * Sin dependencias de servidor.
 */
export const MERCADOS = [
  { pais: "DE", nombre: "Alemania", idioma: "de", bandera: "🇩🇪" },
  { pais: "FR", nombre: "Francia", idioma: "fr", bandera: "🇫🇷" },
  { pais: "IT", nombre: "Italia", idioma: "it", bandera: "🇮🇹" },
  { pais: "AT", nombre: "Austria", idioma: "de", bandera: "🇦🇹" },
  { pais: "CH", nombre: "Suiza", idioma: "de", bandera: "🇨🇭" },
  { pais: "US", nombre: "Estados Unidos", idioma: "en", bandera: "🇺🇸" },
] as const;

export const mercadoDe = (pais: unknown) => MERCADOS.find((mercado) => mercado.pais === pais);

/** El producto tal como lo ve un vídeo: con el país y el idioma elegidos en el lote, si los hay. */
export function enMercado<T extends { language: string; countries: string[] }>(producto: T, pais: string | null | undefined): T {
  const mercado = mercadoDe(pais);
  return mercado ? { ...producto, language: mercado.idioma, countries: [mercado.pais] } : producto;
}
