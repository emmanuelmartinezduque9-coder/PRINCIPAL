import { badRequest, handle } from "@/server/http";
import { addVideoToBatch } from "@/server/videos/batches";

const parseId = (value: string) => (/^[1-9]\d{0,15}$/.test(value) ? Number(value) : Number.NaN);
const isId = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) > 0;

/**
 * Crea un vídeo en el lote: `{ productId, avatarPhotoId | null, avatarLibraryId?, avatarMode, variantId?, kind?, adaptation?, hookSeconds?, bodyClipIds?, note?, linkUrl?, songId?, editReferenceUrl?, clipModel? }`
 * → `{ video }`. `avatarMode`: `elegido` (con `avatarPhotoId`) | `biblioteca` (con `avatarLibraryId`)
 * | `automatico` | `sin_sustitucion` | `nadie`; `variantId`: una variante del producto o `null`; `kind`: `replicar` (por
 * defecto) | `adaptacion_concepto` | `desde_cero` (idea completa en `adaptation`, hasta 12.000 caracteres;
 * referencia solo para ritmo y edición, clips con Seedance 2.5, sin cuerpos ni gancho) | `solo_gancho` (con `hookSeconds`, 2–8, y `bodyClipIds`, los
 * cuerpos de ese producto en orden). `adaptacion_concepto` también acepta `bodyClipIds`. Con `linkUrl`, la referencia es ese enlace pegado: lo trae el
 * Mac de quien lo pide. `songId`: la «Música» (id de una canción o `null`, audio original).
 * `editReferenceUrl`: la «Referencia de edición» (un enlace admitido o `null`; solo se guarda).
 * `clipModel`: cómo se genera la réplica (`auto`, por defecto, o un modelo).
 * `dubDialogue`: «Traducción» (`true` dobla el diálogo al idioma del producto con ElevenLabs; sin enviar, apagada).
 * `targetCountry`: país de la «Traducción» (`lib/mercados.ts`); sin enviar, el del producto.
 * `source: { type: "scratch" }`: crea un desde_cero sin referencia; exige idea escrita, sin enlace ni origen.
 * `references`: las imágenes de referencia subidas a mano (`{ sha256, role }[]`).
 * `regenerateFrom`: «Regenerar un vídeo» (id de un vídeo anterior del producto con la referencia
 * preparada): reutiliza su referencia y, si sigue valiendo, su desglose.
 * `adaptFrom`, `adaptationTramos`, `adaptationSnapshotSha256` y `adaptationOperation`: adapta un origen propio
 * de cualquier producto con su instantánea aprobada, comprobando que no cambió desde la selección.
 * `adaptationShots`: ids shot:N de los planos del montaje; congela sus rangos y prepara solo esos planos.
 * Sin este campo se mantiene la ruta de las adaptaciones anteriores.
 * Solo quien creó el lote.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async (user) => {
    const { id } = await params;
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    const { source, conceptVersion, conceptScope, productId, avatarPhotoId, avatarLibraryId, avatarMode, variantId, kind, adaptation, hookSeconds, bodyClipIds, bodyClipTrims, note, linkUrl, songId, editReferenceUrl, clipModel, seedanceConfirmed, references, regenerateFrom, adaptFrom, adaptationTramos, adaptationShots, adaptationSnapshotSha256, adaptationOperation, preserveSourceSong, dubDialogue, targetCountry, environmentPhotoId, frameCount, clipResolution, editMainText, editCtaText } = body ?? {};
    if (!isId(productId)) return badRequest("Elige el producto.");
    if (avatarPhotoId !== null && !isId(avatarPhotoId)) return badRequest("Elige una foto con papel «Avatar» de este producto.");
    // El tipo, la adaptación, el gancho, los cuerpos, los cambios, quién sale y el enlace los comprueba `addVideoToBatch` (400).
    const video = await addVideoToBatch(user!, parseId(id), { source, conceptVersion, conceptScope, productId, avatarPhotoId, avatarLibraryId, avatarMode, variantId, kind, adaptation, hookSeconds, bodyClipIds, bodyClipTrims, note, linkUrl, songId, editReferenceUrl, clipModel, seedanceConfirmed, references, regenerateFrom, adaptFrom, adaptationTramos, adaptationShots, adaptationSnapshotSha256, adaptationOperation, preserveSourceSong, dubDialogue, targetCountry, environmentPhotoId, frameCount, clipResolution, editMainText, editCtaText });
    return Response.json({ video }, { status: 201 });
  });
}
