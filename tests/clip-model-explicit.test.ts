import { describe, expect, it } from "vitest";
import { ownClipModel, submittedClipModel, parseDraft, serializeDraft, emptyDraft, newGroup, type Row } from "@/components/batches/draft";
import { MOTION_TRANSFER, OBJECT_SWAP, SEEDANCE, resolveVideoClipModel } from "@/lib/clip-models";

const row: Row = { key: "a", source: { type: "link", url: "https://www.instagram.com/reel/a/" }, avatar: null, variant: null, kind: "adaptacion_concepto", adaptation: "Nueva demostración", hookSeconds: 4, bodies: [], note: "", editReference: "", song: null, clipModel: MOTION_TRANSFER, clipModelExplicit: false, open: false, error: null };
describe("elección expresa sin selector nuevo", () => {
  it("el valor mostrado por defecto no se envía como selección", () => {
    expect(ownClipModel(row)).toBe(SEEDANCE);
    expect(submittedClipModel(row)).toBeNull();
    expect(resolveVideoClipModel({ ...row, clipModel: submittedClipModel(row) })).toBe(SEEDANCE);
  });
  it("tocar el selector conserva incluso Motion Transfer y otros modelos", () => {
    for (const clipModel of [MOTION_TRANSFER, OBJECT_SWAP, SEEDANCE] as const) {
      const selected = { ...row, clipModel, clipModelExplicit: true };
      expect(submittedClipModel(selected)).toBe(clipModel);
      expect(resolveVideoClipModel({ ...selected, clipModel: submittedClipModel(selected), segmentDurationMs: 10_000 })).toBe(clipModel);
    }
  });
  it("la réplica y solo gancho conservan null histórico y auto de main", () => {
    for (const kind of ["replicar", "solo_gancho"]) {
      expect(resolveVideoClipModel({ kind, clipModel: null, segmentDurationMs: 10_000 })).toBe(SEEDANCE);
      expect(resolveVideoClipModel({ kind, clipModel: "auto", segmentDurationMs: 10_000 })).toBe(MOTION_TRANSFER);
    }
  });
  it("recargar conserva si el dueño tocó el selector", () => {
    const draft = { ...emptyDraft(), groups: [{ ...newGroup(1), rows: [row, { ...row, key: "b", clipModelExplicit: true }] }] };
    const restored = parseDraft(serializeDraft(draft))!;
    expect(restored.groups[0].rows.map(submittedClipModel)).toEqual([null, MOTION_TRANSFER]);
  });
});
