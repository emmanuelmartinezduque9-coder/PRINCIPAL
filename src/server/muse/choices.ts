import { NO_SONG } from "@/lib/sin-cancion";
import { HttpError } from "@/server/http";
import { z } from "zod";
import { CLIP_MODEL_CHOICES, CLIP_MODELS, CLIP_MODEL_LABEL } from "@/lib/clip-models";
import { AVATAR_MODES, VIDEO_KINDS } from "@/server/videos/brief";

export const modelosDescripcion = CLIP_MODELS.map((id) => `${id} (${CLIP_MODEL_LABEL[id]})`).join(", ") +
  ". Usa Wan 3.0 Prime cuando Seedance o Genjutsu bloquean, o para replicar con fondos y personas distintos a la referencia. Cambiar clipModel NUNCA cambia kind: desde_cero + wan3_0_prime sigue siendo desde_cero.";

const id = z.number().int().positive().nullable().optional();
/** Campos de la tarjeta; la validación de negocio sigue en las funciones de la web. */
export const tarjetaSchema = z.object({
  kind: z.enum(VIDEO_KINDS).optional(),
  clipModel: z.enum(CLIP_MODEL_CHOICES).nullable().optional().describe(modelosDescripcion),
  variantId: id, avatarPhotoId: id, avatarLibraryId: id, environmentPhotoId: id,
  avatarMode: z.enum(AVATAR_MODES).optional(),
  title: z.string().optional(), note: z.string().nullable().optional(),
  instrucciones: z.string().optional().describe("Alias de note"),
  adaptation: z.string().nullable().optional(),
  hookSeconds: z.number().optional(), bodyClipIds: z.array(z.number()).optional(),
  bodyClipTrims: z.record(z.string(), z.unknown()).optional(),
  frameCount: z.number().int().min(1).max(4).nullable().optional(),
  dubDialogue: z.boolean().nullable().optional(),
  audioMode: z.enum(["original", "cancion", "sin_cancion"]).optional(), songId: id,
  clipResolution: z.enum(["480p", "720p", "1080p"]).optional(),
  editReferenceUrl: z.string().nullable().optional(),
  imagePrompt: z.string().optional(), videoPrompt: z.string().optional(), frameUse: z.enum(["start_image", "contextual_reference"]).optional(),
}).strict();

export function normalizarAudio<T extends { audioMode?: string; songId?: number | null; instrucciones?: string; note?: string | null }>(c: T) {
  if (c.audioMode === "cancion" && !c.songId) throw new HttpError(400, "audioMode cancion requiere songId.");
  if (c.audioMode === NO_SONG && c.songId != null) throw new HttpError(400, "Sin canción no admite songId.");
  if (c.audioMode === "original" && c.songId != null) throw new HttpError(400, "Audio original no admite songId.");
  const { audioMode, instrucciones, ...rest } = c;
  return { ...rest, ...(audioMode === "original" ? { songId: null } : audioMode === NO_SONG ? { songId: NO_SONG } : {}), ...(instrucciones !== undefined && c.note === undefined ? { note: instrucciones } : {}) };
}
