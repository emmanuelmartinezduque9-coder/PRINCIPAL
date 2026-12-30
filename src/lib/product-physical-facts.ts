/** Hechos físicos del artículo, nunca del embalaje. null significa desconocido. */
export interface ProductPhysicalFacts {
  lengthCm: number | null;
  widthCm: number | null;
  heightCm: number | null;
  comparisonObject: string | null;
  mountingPoint: string | null;
  /** Fuente de las medidas o de la identificación física. */
  source: string | null;
  /** Cómo funciona, si lo ha elegido la persona en la ficha o lo han dicho sus fotos. Sin él, lo deduce la app. */
  workMode?: WorkMode;
}

/**
 * `lampara_pared`: se cuelga, se enciende y proyecta una sombra. `dos_modos`: se ve distinto apagado y encendido
 * (o en reposo y funcionando). `normal`: un solo aspecto.
 */
export const WORK_MODES = ["normal", "dos_modos", "lampara_pared"] as const;
export type WorkMode = (typeof WORK_MODES)[number];
export const isWorkMode = (value: unknown): value is WorkMode => WORK_MODES.includes(value as WorkMode);
