import { replica335Analysis } from "./helpers/replica-335";
import { shotVideo } from "@/server/videos/desde-cero";
import type { Video } from "@/server/videos/videos";
import { describe, expect, it } from "vitest";
import { MOTION_TRANSFER, SEEDANCE, WAN_PRIME } from "@/lib/clip-models";
import { modelForPart, replicaOpeningPlan, replicaRange } from "@/server/videos/segment-plan";
import { multiShotsOf, sceneTrims } from "@/server/videos/tomas";
import { tramoKind } from "@/server/videos/tramos";
import { assertClipCoverage } from "@/server/videos/edits";
import { replica329Analysis } from "./helpers/replica-329";

describe("vídeo 329: apertura Seedance, cuerpo Motion Transfer y cierre Seedance", () => {
  it("respeta los modelos expresos por segmento sobre la selección general de la tarjeta", () => {
    const { segments } = replica329Analysis().cardPlan;
    expect(modelForPart(segments, "opening", MOTION_TRANSFER)).toBe(SEEDANCE);
    expect(modelForPart(segments, "body", MOTION_TRANSFER)).toBe(MOTION_TRANSFER);
    expect(modelForPart(segments, "tail", MOTION_TRANSFER)).toBe(SEEDANCE);
    expect(replicaOpeningPlan("replicar", segments, MOTION_TRANSFER)).toEqual({ startMs: 0, endMs: 6042, model: SEEDANCE, bodyModel: MOTION_TRANSFER });
  });
  it("gancho con Seedance 2.5 y el resto con Wan 3.0 Prime (vídeo 10 de BecherWacht): no se para a preguntar el modelo", () => {
    const segments = replica329Analysis().cardPlan.segments.map(s => s.part === "body" ? { ...s, requestedModel: WAN_PRIME } : s);
    expect(replicaOpeningPlan("replicar", segments, WAN_PRIME)).toEqual({ startMs: 0, endMs: 6042, model: SEEDANCE, bodyModel: WAN_PRIME });
    expect(replicaRange("replicar", segments, WAN_PRIME, 15750)).toEqual({ startMs: 6042, endMs: 12583 });
  });
  it("no rebaja el modelo pedido aunque un plan antiguo guarde otro modelo efectivo", () => {
    const segments = replica329Analysis().cardPlan.segments.map(s => s.part === "opening" ? { ...s, effectiveModel: MOTION_TRANSFER } : s);
    expect(modelForPart(segments, "opening", MOTION_TRANSFER)).toBe(SEEDANCE);
    expect(replicaRange("replicar", segments, MOTION_TRANSFER, 15750)).toEqual({ startMs: 6042, endMs: 12583 });
  });
  it("deriva ambos límites de los segmentos sin depender de replicarHastaS", () => {
    const analysis = { ...replica329Analysis(), replicarHastaS: null };
    const shots = multiShotsOf("replicar", analysis, 15750, { clipModel: MOTION_TRANSFER })!;
    expect(shots.map(s => [s.startS, s.endS])).toEqual([[6.042, 12.583], [12.583, 15.75], [0, 6.042]]);
  });
  it("planifica tres generaciones estables y conserva el cierre de 3167 ms", () => {
    const shots = multiShotsOf("replicar", replica329Analysis(), 15750, { clipModel: MOTION_TRANSFER, cutsMs: [6042, 6583, 7125, 8625, 12583] })!;
    expect(shots.map((_, index) => tramoKind("clip", index))).toEqual(["clip", "clip:1", "clip:2"]);
    expect(shots[0]).toMatchObject({ startS: 6.042, endS: 12.583 });
    expect(Math.round((shots[1].endS - shots[1].startS) * 1000)).toBe(3167);
    expect(shots[2]).toMatchObject({ startS: 0, endS: 6.042 });
    expect(sceneTrims(shots[1].scenes!, [6042, 6583, 7125, 8625, 12583], 15750, 12.583, true)).toEqual([{ fromS: 0, toS: 3.167, sceneStartS: 0, sceneEndS: 3.167, speech: "" }]);
  });
  it("reserva solo 6042–12583 a MT y rechaza un clip terminado fuera del spec", () => {
    expect(replicaRange("replicar", replica329Analysis().cardPlan.segments, MOTION_TRANSFER, 15750)).toEqual({ startMs: 6042, endMs: 12583 });
    const clips = [
      { role: "hook" as const, jobId: "opening", url: "opening", trim: { fromS: 0, toS: 6.042 } },
      { role: "body" as const, jobId: "body", url: "body", trim: { fromS: 0, toS: 6.541 } },
      { role: "body" as const, jobId: "tail", url: "tail", trim: { fromS: 0, toS: 3.167 } },
    ];
    const active = ["opening", "body", "tail"].map(jobId => ({ kind: jobId, clip: { jobId } }));
    expect(() => assertClipCoverage(clips, active)).not.toThrow();
    expect(() => assertClipCoverage(clips.slice(0, 2), active)).toThrow("fuera del montaje: tail");
    expect(() => assertClipCoverage(clips, [...active, { kind: "clip:3", clip: { jobId: "unused" } }])).toThrow("clip:3");
  });
});


describe("vídeo 335: apertura independiente sin tail", () => {
  it("reserva clip:1 sin generarlo y mantiene el gancho en clip:2", () => {
    const shots = multiShotsOf("replicar", replica335Analysis(), 12750, { clipModel: MOTION_TRANSFER, cutsMs: [3467] })!;
    expect(shots[0]).toMatchObject({ startS: 5.45, endS: 12.75 });
    expect(shots.map((shot, index) => !shot.disabled ? index : null).filter(index => index !== null)).toEqual([0, 2]);
    expect(shots[1].scenes).toBeUndefined();
    expect(() => shotVideo({} as Video, shots, 1)).toThrow();
    expect(shots[2]).toMatchObject({ startS: 0, endS: 5.45 });
  });
});

describe("vídeo 10 de BecherWacht: gancho de la referencia con Seedance y el resto con Wan 3.0 Prime, sin concepto ni cierre", () => {
  it("planifica el cuerpo replicado y la apertura sin exigir un cuerpo generado", () => {
    const base = replica329Analysis().cardPlan.segments[0];
    const seg = (id: string, part: "opening" | "body", startS: number, endS: number, requestedModel: string) => ({ ...base, id, part, startS, endS, requestedModel });
    const segments = [seg("s1", "opening", 0, 5.8, SEEDANCE), seg("s2", "body", 5.8, 7.35, WAN_PRIME), seg("s3", "body", 7.35, 12.383, WAN_PRIME), seg("s4", "body", 12.383, 16.929, WAN_PRIME)];
    const shots = multiShotsOf("replicar", { ...replica329Analysis(), replicarHastaS: null, cardPlan: { ...replica329Analysis().cardPlan, segments }, generatedBody: null }, 16929, { clipModel: WAN_PRIME })!;
    expect(shots.map(s => [s.startS, s.endS, !!s.disabled])).toEqual([[5.8, 16.929, false], [16.929, 16.929, true], [0, 5.8, false]]);
  });
});
