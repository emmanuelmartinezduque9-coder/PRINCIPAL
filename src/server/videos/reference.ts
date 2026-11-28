import { getObjectStore } from "@/lib/object-store";
import type { AuthUser } from "@/server/auth";
import { HttpError } from "@/server/http";
import { getVideoFor } from "./videos";

export async function referenceUrlFor(user: AuthUser, videoId: number): Promise<string> {
  const video = await getVideoFor(user, videoId);
  if (!video.referenceStorageKey) throw new HttpError(404, "Este vídeo no tiene una referencia guardada.");
  const store = getObjectStore();
  if (!store) throw new HttpError(503, "El almacén de vídeos no está disponible.");
  return store.signedUrl(video.referenceStorageKey, { expiresIn: 15 * 60 });
}
