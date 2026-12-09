import { replica329Analysis } from "./helpers/replica-329";
import { describe, expect, it } from "vitest";
import { decideRepair, expectedReplicaDuration, repairableReplicaIssues, replicaRepairClipKind, type Finding } from "@/server/videos/revisor";
import { videoReadyStep, type VideoViewJson } from "@/components/videos/labels";
import { reviewLabel } from "@/lib/video-review";

const issue: Finding = { tipo: "instruccion_no_cumplida", detalle: "El gancho no cumple la orden Seedance", segundo: 1, repararEn: "clip", correccion: "Mantener al niño en brazos en Lidl" };

describe("caso 329: revisión y estado de la ficha", () => {
  it("repara clip aunque quede un fallo en la imagen aprobada o una ruta agotada", () => {
    expect(decideRepair([{ ...issue, repararEn: "imagen" }, issue], {})).toBe("clip");
    expect(decideRepair([{ ...issue, repararEn: "montaje" }, issue], { montaje: 2 })).toBe("clip");
    expect(decideRepair([issue], { clip: 1 })).toBeNull();
  });
  it("verifica los 15,75 segundos completos incluyendo el cierre, sin sumar de nuevo el gancho", () => {
    expect(expectedReplicaDuration(15750, { replicarHastaS: 12.583, generatedBody: [{ durationS: 3.167 }] })).toBe(15.75);
    expect(expectedReplicaDuration(15750, { replicarHastaS: 12.583 })).toBe(12.583);
    expect(expectedReplicaDuration(15750, { ...replica329Analysis(), replicarHastaS: null })).toBe(15.75);
  });
  it("repara gancho y cierre en rondas distintas y no repite un target agotado", () => {
    const closing = { ...issue, segundo: 13, detalle: "Cierre fuera de Lidl" };
    const target = (f: Finding) => replicaRepairClipKind(f.segundo ?? 0, 6042, 12.583, true);
    const issues = [issue, closing];
    expect(repairableReplicaIssues(issues, {}, target)).toEqual(issues);
    expect(repairableReplicaIssues(issues, { attempts: { clip: 1 }, clipAttempts: { "clip:2": 1 } }, target)).toEqual([closing]);
    expect(repairableReplicaIssues(issues, { clipAttempts: { "clip:2": 1, "clip:1": 1 } }, target)).toEqual([]);
    expect(repairableReplicaIssues(issues, { attempts: { clip: 1 } }, target)).toEqual([]);
  });
  it("dirige cada segundo al gancho, cuerpo o cierre sin regenerar la imagen", () => {
    expect(replicaRepairClipKind(0, 6042, 12.583, true)).toBe("clip:2");
    expect(replicaRepairClipKind(6.041, 6042, 12.583, true)).toBe("clip:2");
    expect(replicaRepairClipKind(6.042, 6042, 12.583, true)).toBe("clip");
    expect(replicaRepairClipKind(12.583, 6042, 12.583, true)).toBe("clip:1");
  });
  it.each(["no_cumple", "reparando", "pendiente"] as const)("el stepper no dice listo ni verde con %s", status => {
    const review = { status, checkedEditRunId: 329, issues: [issue], repairs: 0, at: new Date().toISOString() };
    const edit = { latest: { version: 1, durationMs: 15750, size: 4, createdAt: new Date().toISOString(), selfCheck: null }, review } as Pick<VideoViewJson["edit"], "latest" | "review">;
    const step = videoReadyStep(edit);
    expect(step.done).toBe(false);
    expect(step.label).not.toBe("Vídeo listo");
    expect(step.label).toBe(reviewLabel(review));
  });
  it("explica no conformidad y reparación en el propio estado", () => {
    const base = { checkedEditRunId: 329, issues: [issue], repairs: 1, at: new Date().toISOString() };
    expect(reviewLabel({ ...base, status: "no_cumple" })).toBe(`No cumple: ${issue.detalle}`);
    expect(reviewLabel({ ...base, status: "reparando" })).toBe("Revisando y corrigiendo");
  });
});
