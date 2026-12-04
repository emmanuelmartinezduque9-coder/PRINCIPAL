import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { extractAudio, extractFrames, probeAudio, probeVideo, spliceVideoRanges } from "@/server/media/ffmpeg";
import { runProgram } from "@/server/media/programs";

/** Medios sintéticos locales; sin red, proveedor, base de datos ni créditos. */
describe("recorte de la referencia de adaptación", () => {
  let dir: string;
  let source: string;
  beforeAll(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), "adaptation-ranges-test-"));
    source = path.join(dir, "source.mp4");
    const result = await runProgram("ffmpeg", ["-v", "error", "-y",
      "-f", "lavfi", "-i", "color=red:s=64x64:r=30:d=1",
      "-f", "lavfi", "-i", "color=green:s=64x64:r=30:d=1",
      "-f", "lavfi", "-i", "color=blue:s=64x64:r=30:d=1",
      "-f", "lavfi", "-i", "sine=frequency=440:duration=3",
      "-filter_complex", "[0:v][1:v][2:v]concat=n=3:v=1:a=0[v]", "-map", "[v]", "-map", "3:a", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", source], { timeoutMs: 15_000 });
    expect(result.code).toBe(0);
  });
  afterAll(async () => { if (dir) await fs.rm(dir, { recursive: true, force: true }); });
  it("elimina el plano intermedio y recorta también el audio, con fotogramas del nuevo orden", async () => {
    const out = path.join(dir, "selected.mp4");
    await spliceVideoRanges(source, out, [{ startMs: 0, endMs: 1000 }, { startMs: 2000, endMs: 3000 }]);
    expect((await probeVideo(out)).durationMs).toBeCloseTo(2000, -2);
    const sourceFrames = await extractFrames(source, [500, 2500]);
    const frames = await extractFrames(out, [500, 1500]);
    // Ambos planos uniformes sobreviven al recorte, con el mismo JPEG (nada del verde omitido).
    expect(frames.map((frame) => frame.jpeg)).toEqual(sourceFrames.map((frame) => frame.jpeg));
    expect(await extractAudio(out, path.join(dir, "audio.m4a"))).toBe(true);
    expect((await probeAudio(await fs.readFile(path.join(dir, "audio.m4a")))).durationMs).toBeCloseTo(2000, -2);
    const audioProbe = await runProgram("ffmpeg", ["-v", "error", "-i", out, "-map", "0:a:0", "-f", "null", "-"], { timeoutMs: 10_000 });
    expect(audioProbe.code).toBe(0);
  });
  it("admite un único plano de una fuente sin audio", async () => {
    const silent = path.join(dir, "silent.mp4");
    const result = await runProgram("ffmpeg", ["-v", "error", "-y", "-i", source, "-an", "-c:v", "copy", silent], { timeoutMs: 10_000 });
    expect(result.code).toBe(0);
    const out = path.join(dir, "one.mp4");
    await spliceVideoRanges(silent, out, [{ startMs: 1000, endMs: 2000 }]);
    expect((await probeVideo(out)).durationMs).toBeCloseTo(1000, -2);
    expect(await extractAudio(out, path.join(dir, "none.m4a"))).toBe(false);
  });
});
