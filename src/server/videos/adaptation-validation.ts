import { getAdaptationSnapshot, resolveAdaptationProductPhotos } from "@/server/videos/adaptacion-cuentas";
import { getActiveUser } from "@/server/auth";
import { getProductFor } from "@/server/products";
import type { ReferencePerson } from "@/lib/video-people";
import type { AdaptationCheckOptions } from "@/server/videos/prompt-check";
import { HttpError } from "@/server/http";
import type { Video } from "@/server/videos/videos";

export async function adaptationCheckOptions(video: Video, people?: ReferencePerson[]): Promise<AdaptationCheckOptions> {
  const snapshot = await getAdaptationSnapshot(video.id);
  const user = await getActiveUser(video.createdBy);
  if (!snapshot || !user) throw new HttpError(409, "Falta la procedencia de la adaptación.");
  const target = await getProductFor(user, video.productId);
  const resolved = await resolveAdaptationProductPhotos(user, video.productId, video.variantId);
  const forbidden = [snapshot.sourceProduct.name, snapshot.sourceProduct.instagramAccount, snapshot.sourceProduct.facebookAccount]
    .filter((term): term is string => Boolean(term) && ![target.name, target.instagramAccount, target.facebookAccount].includes(term!));
  return { people, productPhotoIds: [...resolved.articlePhotoIds, ...(resolved.packagingPhotoId === null ? [] : [resolved.packagingPhotoId]), ...resolved.workingPhotoIds], forbiddenSourceTerms: forbidden, forbiddenSourceIds: snapshot.sourceVideo.productId === video.productId ? [] : [snapshot.sourceVideo.productId] };
}
