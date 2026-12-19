import { describe, expect, it } from "vitest";
import { buildBatchDraft } from "@/server/videos/batch-draft";
import type { Video } from "@/server/videos/videos";
import type { SongJson } from "@/components/songs/labels";

const batch = { name: "Diciembre", autoAnalyze: false, frameCount: 2, dubDialogue: true };
const video = {
  id: 8, productId: 3, title: "Vídeo 8", referenceStatus: "ready", referenceMediaId: "media",
  referenceStorageKey: "privado", updatedAt: new Date(0), variantId: 2, avatarMode: "biblioteca", avatarLibraryId: 9,
  kind: "solo_gancho", hookSeconds: 6, bodyClipIds: [5], bodyClipTrims: { 5: { fromS: 1, toS: 3 } },
  clipModel: "wan3_0_prime", note: "Misma calle", clipResolution: "1080p", editCtaText: "Aquí", autoEditTexts: {}, dubDialogue: false,
  editRunId: 45, imagePrompt: "no copiar",
} as unknown as Video;

describe("Tarjetas desde un lote", () => {
  it("separa grupos, conserva ajustes y expone solo la referencia reproducible", () => {
    const song = { id: 4, title: "Canción" } as SongJson;
    const refs = [{ sha256: "a".repeat(64), role: "fondo" as const }];
    const draft = buildBatchDraft(batch, [{ productId: 3, notes: "Navidad", clipModel: "seedance_2_5", editReferenceUrl: null }], [
      { video, refs, song },
      { video: { ...video, productId: 7, id: 9, referenceStatus: "not_required", kind: "desde_cero", adaptation: "Mi idea" }, refs: [], song: null },
      { video: { ...video, id: 10, variantId: null, avatarMode: "nadie" }, refs: [], song: null },
    ]);
    expect(draft).toMatchObject({ ...batch, name: "Diciembre · copia", batchId: null });
    expect(draft.groups.map(g => g.rows.length)).toEqual([2, 1]);
    expect(draft.groups[0]).toMatchObject({ notes: "Navidad", clipModel: "muse_video_2_0" });
    const [a,b] = draft.groups[0].rows;
    expect(a).toMatchObject({ source: { type: "video", videoId: 8, playable: true }, avatar: "bib-9", variant: 2, song, refs,
      clipModel: "wan3_0_prime", clipModelExplicit: true, hookSeconds: 6, bodies: [5], bodyClipTrims: video.bodyClipTrims,
      note: "Misma calle", clipResolution: "1080p", editCtaText: "Aquí", dubDialogue: false });
    expect(b).toMatchObject({ avatar: "nadie", variant: null });
    expect(a.key).not.toEqual(b.key);
    expect(JSON.stringify(draft)).not.toMatch(/privado|imagePrompt|editRunId|referenceMediaId/);
    expect(draft.groups[1].rows[0]).toMatchObject({ source: { type: "scratch" }, adaptation: "Mi idea" });
  });

  it("recupera la versión de biblioteca y distingue enlaces y archivos pendientes", () => {
    const conceptSnapshot = { template: { version: "v1" }, scope: "completo" } as Video["conceptSnapshot"];
    const entries = [{ conceptSnapshot }, { referenceUrl: "https://youtu.be/x" }, {}].map(v => ({
      video: { ...video, referenceStatus: "none", ...v }, refs: [], song: null,
    }));
    const rows = buildBatchDraft(batch, [], entries).groups[0].rows;
    expect(rows.map(r => r.source)).toMatchObject([
      { type: "library", snapshot: { version: "v1" }, scope: "completo" },
      { type: "link", url: "https://youtu.be/x" }, { type: "missing" },
    ]);
  });

  it("la copia no arrastra rótulos que puso la app: los vuelve a sacar con su nota (lote 128 de TaschenKniff)", () => {
    const original = { ...video, note: "Nie wieder Tüten … Gucci-Tasche", editMainText: "… meiner LV-Tasche 🛍️", editCtaText: "Kommentiere „TaschenKniff“" };
    const rows = buildBatchDraft(batch, [], [
      { video: { ...original, autoEditTexts: null }, refs: [], song: null },
      { video: { ...original, autoEditTexts: { main: original.editMainText, cta: original.editCtaText } }, refs: [], song: null },
      { video: { ...original, autoEditTexts: { cta: original.editCtaText } }, refs: [], song: null },
    ]).groups[0].rows;
    expect(rows.map(r => [r.editMainText, r.editCtaText])).toEqual([[null, null], [null, null], ["… meiner LV-Tasche 🛍️", null]]);
  });
});
