/** Hechos físicos del artículo, nunca del embalaje. null significa desconocido. */
export interface ProductPhysicalFacts {
  lengthCm: number | null;
  widthCm: number | null;
  heightCm: number | null;
  comparisonObject: string | null;
  mountingPoint: string | null;
  /** Fuente de las medidas o de la identificación física. */
  source: string | null;
}
