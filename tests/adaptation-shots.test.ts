import { describe, expect, it } from "vitest";
import { adaptationShots, adaptationShotTimeline, selectAdaptationShots } from "@/lib/adaptation-shots";

describe("clips del montaje para adaptar", () => {
  const shots = adaptationShots(9000, [6000, 3000, 3000, -5, 0, 9000, 12000, Number.NaN]);
  it("usa los cortes reales sin duplicados, aunque haya un único resultado generado", () => {
    expect(shots).toEqual([
      { kind: "shot:0", index: 0, startMs: 0, endMs: 3000 },
      { kind: "shot:1", index: 1, startMs: 3000, endMs: 6000 },
      { kind: "shot:2", index: 2, startMs: 6000, endMs: 9000 },
    ]);
    expect(adaptationShots(1200, [])).toHaveLength(1);
  });
  it("sin selección conserva todos; una selección desordenada conserva el orden de origen", () => {
    expect(selectAdaptationShots(shots, undefined)).toEqual(shots);
    const chosen = selectAdaptationShots(shots, ["shot:2", "shot:0"]);
    expect(chosen.map((shot) => shot.index)).toEqual([0, 2]);
    expect(adaptationShotTimeline(chosen)).toEqual({ durationMs: 6000, cutsMs: [3000] });
    expect(shots).toHaveLength(3);
  });
  it.each([[], ["shot:8"], ["shot:0", "shot:0"], ["clip"], [null], null, "shot:0"].map((selection) => ({ selection })))("rechaza selección inválida $selection", ({ selection }) => {
    expect(() => selectAdaptationShots(shots, selection)).toThrow("Conserva al menos un clip");
  });
  it("rechaza duración inválida y conserva cortes muy próximos sin inventar planos", () => {
    expect(() => adaptationShots(0, [])).toThrow();
    expect(adaptationShots(1000, [1, 999]).map((shot) => shot.endMs - shot.startMs)).toEqual([1, 998, 1]);
  });
});
