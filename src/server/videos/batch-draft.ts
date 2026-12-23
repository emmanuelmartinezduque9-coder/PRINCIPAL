import { NO_SONG } from "@/lib/sin-cancion";
import { asc, eq } from "drizzle-orm";
import { getDb, schema } from "@/db/client";
import type { AuthUser } from "@/server/auth";
import { listProductsFor } from "@/server/products";
import { listSongs } from "@/server/songs";
import { MUSE_VIDEO, SEEDANCE, isClipModelChoice } from "@/lib/clip-models";
import type { ReferenceImage } from "@/lib/reference-images";
import type { SongJson } from "@/components/songs/labels";
import { newGroup, nextKey, type Draft, type Group, type Row, type Source } from "@/components/batches/draft";
import { getBatchFor, type Batch } from "./batches";
import { listReferences } from "./referencias";
import { isVideoKind } from "./brief";
import type { Video } from "./videos";

type Settings = Pick<typeof schema.batchProducts.$inferSelect, "productId" | "notes" | "clipModel" | "editReferenceUrl">;
type Entry = { video: Video; refs: ReferenceImage[]; song: SongJson | null };

function sourceOf(v: Video): Source {
  if (v.conceptSnapshot) return { type: "library", snapshot: v.conceptSnapshot.template, scope: v.conceptSnapshot.scope };
  if (v.referenceStatus === "not_required") return { type: "scratch" };
  if (v.referenceStatus === "ready" && v.referenceMediaId) {
    return { type: "video", videoId: v.id, title: v.title, version: v.updatedAt.toISOString(), playable: !!v.referenceStorageKey };
  }
  return v.referenceUrl ? { type: "link", url: v.referenceUrl } : { type: "missing", name: v.title, size: 0 };
}

/**
 * Solo pasa a la copia el rótulo escrito a mano. Uno que rellenó la app (desglose, edición de referencia) se vuelve a
 * sacar en la copia con su nota nueva: lote 128 (copia de TaschenKniff, 14/12/2026), la nota decía «Gucci-Tasche»
 * pero la copia arrastró «LV-Tasche» del original como si fuera manual. Los vídeos anteriores a `auto_edit_texts`
 * (null) no dicen el origen: no se arrastra nada y la nota manda.
 */
function manualText(v: Video, field: "main" | "cta"): string | null {
  const text = field === "main" ? v.editMainText : v.editCtaText;
  if (!text || !v.autoEditTexts) return null;
  return v.autoEditTexts[field] === text ? null : text;
}

export function buildBatchDraft(batch: Pick<Batch, "name" | "frameCount" | "autoAnalyze" | "dubDialogue">, settings: Settings[], entries: Entry[]): Draft {
  const groups = new Map<number, Group>();
  for (const { video: v, refs, song } of entries) {
    let group = groups.get(v.productId);
    if (!group) {
      group = newGroup(v.productId);
      const saved = settings.find(s => s.productId === v.productId);
      group.notes = saved?.notes ?? "";
      group.editReference = saved?.editReferenceUrl ?? "";
      if (isClipModelChoice(saved?.clipModel) && saved.clipModel !== SEEDANCE && saved.clipModel !== "auto") {
        group.clipModel = saved.clipModel;
        group.clipModelExplicit = true;
      }
      groups.set(v.productId, group);
    }
    const avatar: Row["avatar"] = v.avatarMode === "biblioteca" && v.avatarLibraryId ? `bib-${v.avatarLibraryId}`
      : v.avatarMode === "nadie" || v.avatarMode === "sin_sustitucion" || v.avatarMode === "automatico" ? v.avatarMode : v.avatarPhotoId;
    group.rows.push({
      key: nextKey("fila"), source: sourceOf(v), avatar, variant: v.variantId,
      kind: isVideoKind(v.kind) ? v.kind : "replicar", adaptation: v.adaptation ?? "",
      adaptationOperation: v.adaptedFrom?.operation,
      hookSeconds: v.hookSeconds ?? group.hookSeconds, bodies: v.bodyClipIds, bodyClipTrims: v.bodyClipTrims,
      note: v.note ?? "", editReference: v.editReferenceUrl === group.editReference ? "" : v.editReferenceUrl ?? "",
      song, ...(v.audioMode === NO_SONG ? { noSong: true } : {}), refs, dubDialogue: v.dubDialogue ?? undefined, ...(v.targetCountry ? { targetCountry: v.targetCountry } : {}), environmentPhotoId: v.environmentPhotoId,
      frameCount: v.frameCount, clipResolution: v.clipResolution, editMainText: manualText(v, "main"), editCtaText: manualText(v, "cta"),
      clipModel: isClipModelChoice(v.clipModel) && v.clipModel !== SEEDANCE && v.clipModel !== "auto" ? v.clipModel : MUSE_VIDEO,
      clipModelExplicit: isClipModelChoice(v.clipModel), open: false, error: null,
    });
  }
  return { name: batch.name.slice(0, 92) + " · copia", batchId: null, autoAnalyze: batch.autoAnalyze,
    frameCount: batch.frameCount, dubDialogue: batch.dubDialogue, groups: [...groups.values()] };
}

export async function batchDraftFor(user: AuthUser, id: number) {
  const batch = await getBatchFor(user, id);
  const db = getDb();
  const [products, videos, settings, songs] = await Promise.all([
    listProductsFor(user, "todos"),
    db.select().from(schema.videos).where(eq(schema.videos.batchId, id)).orderBy(asc(schema.videos.id)),
    db.select().from(schema.batchProducts).where(eq(schema.batchProducts.batchId, id)),
    listSongs(),
  ]);
  const visible = new Set(products.map(p => p.id));
  const entries = await Promise.all(videos.filter(v => visible.has(v.productId)).map(async video => {
    const song = songs.find(s => s.id === video.songId);
    return { video, refs: await listReferences(video.id), song: song ? { ...song, createdAt: song.createdAt.toISOString() } : null };
  }));
  return buildBatchDraft(batch, settings, entries);
}
