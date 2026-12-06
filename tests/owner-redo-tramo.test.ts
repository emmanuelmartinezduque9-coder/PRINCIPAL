import { describe, expect, it } from "vitest";
import { correctionClipIndices } from "@/server/videos/owner-redo";
import { ISOLATED_SHOT_BASE, type ShotPlace } from "@/server/videos/tomas";

const cuts = [0, 6042, 6583, 7125, 8625, 12583, 15750];
const shots = cuts.slice(0, -1).map((start, index) => ({ startS: start / 1000, endS: cuts[index + 1] / 1000 })) as ShotPlace[];

describe("corrección de tomas de Seedance desde la tarjeta", () => {
  it("aísla cada miembro de una pareja y conserva los índices de las demás tomas", () => {
    const paired = shots.map((shot, index) => index === 1 ? { ...shot, continuesFrom: 0 } : shot);
    expect(correctionClipIndices("gancho", paired, 15750)).toEqual([ISOLATED_SHOT_BASE]);
    expect(correctionClipIndices("clip 2", paired, 15750)).toEqual([ISOLATED_SHOT_BASE + 1]);
    expect(correctionClipIndices("clip 3", paired, 15750)).toEqual([2]);
    expect(correctionClipIndices("del 3 al 6.5", paired, 15750)).toEqual([ISOLATED_SHOT_BASE, ISOLATED_SHOT_BASE + 1]);
  });
  it.each([ ["gancho", [0]], ["clip 3", [2]], ["del 3 al 5", [0]], ["en el segundo 8", [3]], ["el final", [5]], ["hazlo mejor", [0, 1, 2, 3, 4, 5]] ])("%s pide solo sus fuentes", (text, expected) => {
    expect(correctionClipIndices(text as string, shots, 15750)).toEqual(expected);
  });
});
