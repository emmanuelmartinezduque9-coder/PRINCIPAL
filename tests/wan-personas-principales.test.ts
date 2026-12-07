import { expect, it } from "vitest";
import { clipManifest, ClipPeopleCapacityError, type ManifestRefs } from "@/server/videos/manifest";
import { clipPromptFromAnalysis } from "@/server/videos/clip-manifest";
import { stopPatch, readStop, stopQuestion } from "@/server/videos/paradas";
import type { Video } from "@/server/videos/videos";
const video = { avatarMode: "automatico", ownerAnswers: [], environmentPhotoId: null } as unknown as Video;
const refs: ManifestRefs = {
  photos: [{ id: 1, role: "articulo" }] as ManifestRefs["photos"], variant: null, avatar: null,
  people: Array.from({ length: 14 }, (_, i) => ({ id: `persona_${i}`, opening: i === 13, gender: "mujer", approxAge: 30, notes: `persona ${i}`, appearances: [{ startS: i, endS: i + 1 }] })),
  autoAvatars: Array.from({ length: 14 }, (_, i) => ({ personId: `persona_${i}`, avatarId: i + 1 })),
};
it("Wan reserva apertura y producto, prioriza apertura y describe los extras", () => {
  const selected = { ...video, ownerAnswers: [{ key: "clip:personas-principales", answer: "9", question: "Wan con 9 principales", inBrief: false }] };
  const manifest = clipManifest(selected, refs, undefined, "wan3_0_prime");
  expect(manifest.filter(x => x.source.kind !== "reference_video")).toHaveLength(10);
  expect(manifest.find(x => x.role === "avatar")?.person?.id).toBe("persona_13");
  expect(manifest.some(x => x.role === "articulo")).toBe(true);
  const { prompt } = clipPromptFromAnalysis("", selected, refs, "wan3_0_prime", manifest);
  expect(prompt).toContain("background extras");
  expect(prompt).toContain("persona_12");
  expect(prompt).toContain("without prominence");
});
it("sin consentimiento produce una única pregunta con ambas opciones", () => {
  let error: unknown;
  try { clipManifest(video, refs, undefined, "wan3_0_prime"); } catch (e) { error = e; }
  expect(error).toBeInstanceOf(ClipPeopleCapacityError);
  const question = stopQuestion(readStop(stopPatch("avatar", (error as Error).message).autoStop)!);
  expect(question.key).toBe("clip:personas-principales");
  expect(question.options.map(o => o.label)).toEqual(["Wan con las 8 principales", "Genjutsu con todas"]);
});
for (const model of ["seedance_2_5", "hf_mult_motion_control"] as const) {
  it(`${model} conserva todos los avatares`, () => {
    const manifest = clipManifest(video, refs, undefined, model);
    expect(manifest.filter(x => x.role === "avatar")).toHaveLength(14);
    expect(manifest.some(x => x.backgroundExtras)).toBe(false);
    const opted = clipManifest({ ...video, ownerAnswers: [{ key: "clip:personas-principales", answer: "9", question: "", inBrief: false }] }, refs, undefined, model);
    expect(opted).toEqual(manifest);
  });
}
