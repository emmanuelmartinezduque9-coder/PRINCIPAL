import type { PersonaRef } from "@/lib/avatar-choice";

export interface ReferencePerson extends Omit<PersonaRef, "present"> {
  /** Rasgos del cuerpo que el avatar tiene que cumplir de verdad (piel, pelo natural, complexión). */
  hardRequirements?: string[];
  /** Ropa, uniforme, accesorios y papel pedidos: se ponen al generar la imagen, no se exigen a la foto del avatar. */
  wardrobe?: string[];
  id: string;
  opening: boolean;
  appearances: Array<{ startS: number; endS: number; shot?: number }>;
}
export interface AutoPersonAvatar {
  personId: string;
  avatarId: number;
}
