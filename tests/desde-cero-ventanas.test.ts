import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { describe, expect, it, vi } from "vitest";
import { sinRepetir, validateShotWindow, safeShotWindow } from "@/server/videos/shot-window";
import { comprobarAudioFinal, spliceClips, probeVideo, spliceWindowFilters } from "@/server/media/ffmpeg";
import { pairShotPrompt, splicePlan } from "@/server/videos/desde-cero";
import { pairAt, shotSourceIndex, type ShotPlace } from "@/server/videos/tomas";

const saved = vi.hoisted(() => ({ window: { startMs: 1120, speed: 1 } as { startMs: number; speed: number } | undefined, result: { places: [] as ShotPlace[] } }));
vi.mock("@/server/videos/videos", async (importOriginal) => ({ ...await importOriginal<typeof import("@/server/videos/videos")>(), latestDoneAnalysis: async () => ({ result: saved.result }) }));
vi.mock("@/server/videos/clip", async (importOriginal) => ({ ...await importOriginal<typeof import("@/server/videos/clip")>(), downloadableClip: async () => ({ jobId: "topaz", url: "https://example.com/clip.mp4" }) }));
vi.mock("@/server/videos/shot-window-store", () => ({ readShotWindow: async () => saved.window }));
vi.mock("@/db/client", async (importOriginal) => ({ ...await importOriginal<typeof import("@/db/client")>(), getDb: () => ({ select: () => ({ from: () => ({ innerJoin: () => ({ where: () => ({ orderBy: () => ({ limit: async () => [] }) }) }), where: () => ({ orderBy: () => ({ limit: async () => [{ result: saved.result }] }) }) }) }) }) }));
const shot = (startS: number, endS: number, extra: Partial<ShotPlace> = {}): ShotPlace => ({ startS, endS, place: "same table", action: "colour dinosaur", keepObjects: [], ownerEnvironment: false, imagePrompt: "", videoPrompt: "Colour {ARTICLE}; end state flat paint.", ...extra });

describe("Ventanas desde cero", () => {
  it("recorta inicio al límite real y limita velocidad", () => {
    expect(validateShotWindow({ startMs: 3500, speed: 2 }, 2000, 4000)).toEqual({ startMs: 1000, speed: 1.5 });
    expect(validateShotWindow({ startMs: -100, speed: 0 }, 2000, 4000)).toEqual({ startMs: 0, speed: 1.3 });
    expect(validateShotWindow(undefined, 2000, 2300).speed).toBe(1.15);
    expect(validateShotWindow(undefined, 2000, 1900).speed).toBe(1);
    expect(validateShotWindow({ speed: 1.5 }, 2000, 4000, false, "normal").speed).toBe(1);
    expect(validateShotWindow({ speed: 1 }, 2000, 4000, false, "legacy").speed).toBe(1);
    expect(validateShotWindow({ startMs: 3000, speed: 1.25 }, 2000, 4000, true)).toEqual({ startMs: 2000, speed: 1 });
  });
  it("fallo de visión conserva inicio cero y ritmo rápido", async () => {
    expect(await safeShotWindow(async () => { throw new Error("Claude no disponible"); }, 1500, 4000)).toEqual({ startMs: 0, speed: 1.3 });
  });
  it("genera trim, setpts y atempo conservando duración final", () => {
    const filter = spliceWindowFilters({ startMs: 300, durationMs: 2000, speed: 1.25 });
    expect(filter.video).toContain("trim=start=0.3:duration=2.5,setpts=(PTS-STARTPTS)/1.25");
    expect(filter.video).toContain("trim=duration=2");
    expect(filter.audio).toContain("atrim=start=0.3:duration=2.5,asetpts=PTS-STARTPTS,atempo=1.25");
  });
  it("splicePlan devuelve ventanas persistentes sin mover los cortes", async () => {
    saved.result.places = [shot(0, 2), shot(2, 4, { continuesFrom: 0 })];
    const plan = await splicePlan({ id: 1, kind: "desde_cero", segmentDurationMs: 4000 } as Parameters<typeof splicePlan>[0]);
    expect(plan?.map(p => [p.sourceIndex, p.durationMs, p.startMs, p.speed])).toEqual([[0, 2000, 1120, 1], [0, 2000, 1120, 1]]);
  });
  it("plan sin decisión conserva comportamiento actual y la frase nunca se acelera", async () => {
    saved.result.places = [shot(0, 2, { speech: "Hallo" })];
    let plan = await splicePlan({ id: 1, kind: "desde_cero", segmentDurationMs: 2000 } as Parameters<typeof splicePlan>[0]);
    expect(plan?.[0].speed).toBe(1);
    saved.window = undefined;
    plan = await splicePlan({ id: 1, kind: "desde_cero", segmentDurationMs: 2000 } as Parameters<typeof splicePlan>[0]);
    expect(plan?.[0]).toMatchObject({ startMs: 0, speed: 1, durationMs: 2000 });
  });
  it("sin decisión acelera salvo petición lenta en la tarjeta; «no slow motion» no la frena", async () => {
    saved.window = undefined;
    saved.result.places = [shot(0, 1), shot(1, 2, { videoPrompt: "No slow motion." })];
    const video = { id: 1, kind: "desde_cero", segmentDurationMs: 2000 } as Parameters<typeof splicePlan>[0];
    expect((await splicePlan(video))?.map(p => p.speed)).toEqual([1.3, 1.3]);
    expect((await splicePlan({ ...video, note: "con calma" }))?.map(p => p.speed)).toEqual([1, 1]);
  });
  it("pareja tiene exactamente dos planos, un corte y referencia solo de textura", () => {
    const first = shot(0, 1.5);
    const second = shot(1.5, 3, { continuesFrom: 0, videoPrompt: "Heat {WORKING}; end state raised paint." });
    expect(shotSourceIndex([first, second], 1)).toBe(0);
    expect(pairAt([first, second], 0)).toEqual(second);
    const prompt = pairShotPrompt(first, second, [{ index: 2, tag: "@Image2", role: "funcionamiento", source: { kind: "photo", photoId: 1 } }], new Map());
    expect(prompt).toContain("exactly two shots with one visible hard cut");
    expect(prompt).toContain("Shot 1, 0–1.5 s");
    expect(prompt).toContain("Shot 2, 1.5–4 s");
    expect(prompt).toContain("only a texture/result reference AFTER");
    expect(prompt).toContain("Heat @Image2");
    expect(shotSourceIndex([first, { ...second, continuesFrom: 8 }], 1)).toBe(1);
  });
});


it("ffmpeg real empalma dos ventanas del mismo clip con audio y duración fija", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "shot-window-test-"));
  const exec = promisify(execFile);
  try {
    const source = path.join(dir, "source.mp4");
    const output = path.join(dir, "output.mp4");
    await exec("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "testsrc2=size=64x96:rate=24:duration=4", "-f", "lavfi", "-i", "sine=frequency=440:duration=4", "-c:v", "libx264", "-c:a", "aac", source]);
    const parts = [{ path: source, startMs: 300, speed: 1.3, durationMs: 1000 }, { path: source, startMs: 2500, speed: 1, durationMs: 1000 }];
    await spliceClips(parts, output, true);
    expect(parts[0].speed).toBe(1.3);
    expect(Math.abs((await probeVideo(output)).durationMs - 2000)).toBeLessThanOrEqual(50);
    const audio = await exec("ffprobe", ["-v", "error", "-select_streams", "a", "-show_entries", "stream=codec_name", "-of", "csv=p=0", output]);
    expect(audio.stdout.trim()).toBe("aac");
    await comprobarAudioFinal(output);
    await exec("ffmpeg", ["-v", "error", "-y", "-i", source, "-c:v", "copy", "-af", "atrim=end=3.5", output]);
    await expect(comprobarAudioFinal(output)).rejects.toThrow(/audio termina .* antes/);
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
});

describe("Un único uso de cada milisegundo fuente", () => {
  const toma = (startMs: number, previsto = startMs) => ({
    startMs, durationMs: 600, speed: 1.5, ventana: { startMs: previsto, endMs: previsto + 1000 },
  });
  it("conserva el mejor acierto, recoloca en cortes libres y limita la cámara", () => {
    const originales = [toma(3040, 0), toma(1040), toma(1080, 2000), { ...toma(3040, 3000), description: "gentle push-in" }];
    const r = sinRepetir(originales, [1000, 2000, 3000], 4000);
    expect(r.map(t => t.startMs)).toEqual([40, 1040, 2040, 3040]);
    expect(r[3].speed).toBe(1.15);
    expect(originales[0].startMs).toBe(3040);
  });
  it("mantiene el golpe medido al frenar un zoom y reparte dos extremos si solo hay un plano", () => {
    const [golpe] = sinRepetir([{ ...toma(40), description: "zoom", golpe: true, golpeMs: 890 }], [], 1000);
    expect(golpe.golpeMs).toBe(890);
    expect(golpe.startMs + golpe.durationMs * golpe.speed).toBeGreaterThan(890);
    const [a, b] = sinRepetir([toma(40), toma(40)], [], 1000);
    expect(a.startMs + a.durationMs * a.speed).toBeLessThanOrEqual(b.startMs);
    expect(Math.min(a.durationMs, b.durationMs)).toBeGreaterThanOrEqual(400);
  });
  it("acorta sin relleno y conserva extremos, voz y golpe", () => {
    const r = sinRepetir([toma(40), toma(1040), { ...toma(1040), speech: "Hallo" },
      { ...toma(2040), golpe: true, golpeMs: 2400 }, toma(2040, 3000)], [1000, 2000, 3000], 3600);
    expect(r.map(t => t.startMs)).toEqual([40, 1040, 2040, 3040]);
    expect(r[1]).toHaveProperty("speech");
    expect(r[2]).toHaveProperty("golpeMs", 2400);
    expect(r[3].durationMs).toBe(520);
  });
});
