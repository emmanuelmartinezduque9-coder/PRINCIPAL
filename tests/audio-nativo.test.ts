import { expect, it } from "vitest";
import { expectedReplicaDuration } from "@/server/videos/revisor";
import { clipPolicy } from "@/server/videos/edits";
import { dubDialogueOf } from "@/server/videos/doblaje";
import { HAPPY_WAN, MOTION_TRANSFER, OBJECT_SWAP, SEEDANCE, WAN_PRIME } from "@/lib/clip-models";

it.each([HAPPY_WAN, WAN_PRIME, SEEDANCE])("%s conserva su audio sin concepto ni diálogo", async clipModel => {
  expect(clipPolicy([clipModel], "replicar", 15800, null, true)).toMatchObject({
    preserveClipAudio: true, nativeAudio: true, dubDialogue: false,
  });
  for (const dubDialogue of [true, false]) {
    expect(await dubDialogueOf({ clipModel, dubDialogue, note: "El diálogo tiene que ser en alemán" })).toBe(false);
  }
});

it("conserva todas las tomas nativas y permite traducir Genjutsu", async () => {
  expect(clipPolicy([HAPPY_WAN, SEEDANCE], "replicar", 15800, null, true).nativeAudio).toBe(true);
  for (const clipModel of [MOTION_TRANSFER, OBJECT_SWAP]) {
    const dub = await dubDialogueOf({ clipModel, dubDialogue: true });
    expect(clipPolicy([clipModel], "replicar", 15800, null, dub)).toMatchObject({ nativeAudio: false, dubDialogue: true });
  }
});

it("solo una transferencia completa fija la duración de revisión", () => {
  const duration = (models: string[], limit: number | null = null) =>
    clipPolicy(models, "replicar", 15800, limit, false).fullMotionMs;
  expect(duration([MOTION_TRANSFER])).toBe(15800);
  expect(expectedReplicaDuration(15800, { replicarHastaS: 13.2 }, duration([MOTION_TRANSFER]))).toBe(15.8);
  expect(duration([MOTION_TRANSFER], 5000)).toBeUndefined();
  expect(duration([MOTION_TRANSFER, SEEDANCE])).toBeUndefined();
  expect(duration([OBJECT_SWAP])).toBeUndefined();
});

it("lote 154 usa la duración exacta y denuncia una canción ausente aunque suene Wan", async () => {
  const { checkMeasurements } = await import("@/server/videos/revisor");
  const durationS = expectedReplicaDuration(10604, { replicarHastaS: 8.7 }, undefined, 10.604);
  expect(durationS).toBe(10.604);
  expect(checkMeasurements({ durationS, audio: true, silencio: false, cuts: [], frases: [], referenceMusic: false },
    { durationS, language: "de", speechRequired: false })).toMatchObject([{ tipo: "audio" }]);
});

it("la mezcla original solo se activa en réplicas nativas con plan y sin canción", async () => {
  const { usesOriginalReplica } = await import("@/server/videos/edits");
  const base = { nativeAudio: true, kind: "replicar", hasPlan: true, hasConcept: false, personalized: false, songId: null, audioMode: "original" };
  expect(usesOriginalReplica(base)).toBe(true);
  for (const change of [{ songId: 7 }, { audioMode: "cancion" }, { kind: "desde_cero" }, { kind: "adaptacion_concepto" },
    { hasConcept: true }, { personalized: true }, { nativeAudio: false }]) {
    expect(usesOriginalReplica({ ...base, ...change })).toBe(false);
  }
});

it.each([true, false])("1071 recupera la versión buena si la corrección era automática (%s)", async automaticReview => {
  const { failEdit } = await import("@/server/videos/edits");
  const video = { editRunId: 1071, editOverride: { pendiente: { automaticReview } }, review: { status: "reparando", action: { kind: "montaje" } } };
  const updates: unknown[] = [];
  const tx = {
    select: () => ({ from: () => ({ where: () => ({ for: () => [video], orderBy: () => ({ limit: () => [{ id: 1069 }] }) }) }) }),
    update: () => ({ set: (data: unknown) => ({ where: () => updates.push(data) }) }),
  };
  await failEdit(tx as unknown as Parameters<typeof failEdit>[0], 520, 1071, "El Mac no ha podido hacer esta llamada a Claude.");
  if (automaticReview) {
    expect(updates[0]).toMatchObject({ editRunId: 1069, editStatus: "hecho", editError: null, editOverride: { pendiente: null }, review: { action: undefined } });
    expect(updates[1]).toHaveProperty("notes");
  } else expect(updates).toEqual([{ editStatus: "fallido", editError: "El Mac no ha podido hacer esta llamada a Claude." }]);
});
