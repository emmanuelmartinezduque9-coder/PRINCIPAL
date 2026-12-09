import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { extractFrames, ffmpegAvailable } from "@/server/media/ffmpeg";
import { SOURCE_VIDEO_TAG, type ManifestItem } from "@/server/videos/manifest";
import { checkVideoPrompt } from "@/server/videos/prompt-check";

// Vídeo 338 del lote 74: la imagen acaba en 12,000 s y el archivo en 12,007 s (el sonido dura más). El desglose
// pedía el fotograma de 12,000 s, ffmpeg no devolvía nada y el desglose fallaba en bucle toda la noche.
describe("extractFrames al final del vídeo", () => {
  let dir: string;
  let file: string;
  beforeAll(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "fin-video-"));
    file = path.join(dir, "corto.mp4");
    spawnSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "testsrc=size=320x240:rate=60:duration=2", "-f", "lavfi", "-i", "sine=frequency=440:duration=2.3", "-shortest", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", file]);
    // Sin -shortest efectivo para el audio: se rehace con el audio más largo que la imagen.
    spawnSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "testsrc=size=320x240:rate=60:duration=2", "-f", "lavfi", "-i", "sine=frequency=440:duration=2.3", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", file]);
  }, 60_000);
  afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

  it("pasado el último fotograma devuelve el de justo antes en vez de fallar", async () => {
    if (!(await ffmpegAvailable())) return;
    const frames = await extractFrames(file, [0, 1990, 2000, 2200]);
    expect(frames.map((f) => f.timeMs)).toEqual([0, 1990, 2000, 2200]);
    for (const f of frames) expect(f.jpeg.length).toBeGreaterThan(0);
  });
});

// Vídeo 323 del lote 70: el desglose copió «(sin @)» de sus reglas y la comprobación lo tomaba por una cita con @.
describe("citas con @ en Genjutsu y Wan", () => {
  const manifest = [
    { index: 1, tag: SOURCE_VIDEO_TAG, role: "fuente" },
    { index: 1, tag: "image [1]", role: "apertura" },
  ] as unknown as ManifestItem[];
  const errores = (prompt: string) => checkVideoPrompt(prompt, manifest).filter((i) => i.level === "error").map((i) => i.message);

  it("una @ suelta no es una cita", () => {
    expect(errores("image [1] is the approved opening; follow the source video. Cite images as image [1] (sin @).")).not.toContain("Con Genjutsu y Wan, cita las imágenes como image [1], image [2]… (sin @).");
  });
  it("@Image1 sigue siendo un error", () => {
    expect(errores("@Image1 is the approved opening; image [1] too.")).toContain("Con Genjutsu y Wan, cita las imágenes como image [1], image [2]… (sin @).");
  });
});
