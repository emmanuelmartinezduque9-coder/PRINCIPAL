import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { LocalStore } from "@/lib/object-store";
import type { LlmGateway } from "@/llm/gateway";
import { bandsForRanges, blurBandsFilter } from "@/server/media/ffmpeg";
import type { Video } from "@/server/videos/videos";

/**
 * Rótulos de la referencia tapados antes de subirla a Higgsfield (auditoría de textos, 08/12/2026: 22 vídeos con el
 * texto de la referencia copiado dentro del clip; 304, 305–309, 258, 238…). Con ffmpeg de verdad sobre un vídeo hecho
 * aquí: un tablero blanco y negro en la franja del rótulo (de 0,15 a 0,30 de alto) todo el vídeo. La visión (simulada)
 * dice que es un rótulo de 0 a 1,5 s; después cuenta como parte de la escena y tiene que quedar nítido.
 */

const hf = vi.hoisted(() => ({ uploads: [] as Array<{ filename: string; bytes: Buffer }>, changed: false }));
vi.mock("@/server/higgsfield", () => ({
  ensureMedia: async (_user: number, file: { filename: string; bytes: Buffer }) => { hf.uploads.push(file); return `subida-${hf.uploads.length}`; },
  accountChangedSince: async () => hf.changed,
}));

import { bandsFromAnswer, captionCacheKey, referenceCaptionBands, referenceFrameWithoutCaptions, referenceWithoutCaptions, takeBands } from "@/server/videos/referencia-sin-rotulos";

const W = 360;
const H = 640;
let dir: string;
let store: LocalStore;

function ffmpeg(args: string[]): Buffer {
  const made = spawnSync("ffmpeg", ["-v", "error", "-y", ...args], { maxBuffer: 64 * 1024 * 1024 });
  if (made.status !== 0) throw new Error(made.stderr.toString());
  return made.stdout;
}

/** Desviación típica del gris en la franja de alto [top, bottom] de un fotograma en `t` segundos. */
function bandSpread(file: string, t: number, top: number, bottom: number): number {
  const gray = ffmpeg([...(t > 0 ? ["-ss", String(t)] : []), "-i", file, "-frames:v", "1", "-vf", `scale=${W}:${H}`, "-f", "rawvideo", "-pix_fmt", "gray", "pipe:1"]);
  const values: number[] = [];
  for (let y = Math.ceil(top * H); y < Math.floor(bottom * H); y++) for (let x = 0; x < W; x++) values.push(gray[y * W + x]);
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  return Math.sqrt(values.reduce((a, b) => a + (b - mean) ** 2, 0) / values.length);
}

const answer = { data: { rotulos: [{ desde_s: 0, hasta_s: 1.5, top: 0.15, bottom: 0.3 }] } };
type FakeGateway = LlmGateway & { call: ReturnType<typeof vi.fn> };
const asGateway = (fake: { call: ReturnType<typeof vi.fn> }) => fake as unknown as FakeGateway;
const gateway = () => asGateway({ call: vi.fn(async () => answer) });
const video = (id: number, extra: Partial<Video> = {}) => ({ id, createdBy: 1, productId: 2, createdAt: new Date(), referenceStorageKey: `referencias/${id}/subida.mp4`, referenceMediaId: `tarjeta-${id}`, segmentDurationMs: 4000, ...extra }) as unknown as Video;

beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "referencia-sin-rotulos-"));
  store = new LocalStore(path.join(dir, "almacen"), Buffer.alloc(32, 1));
  // 4 s de gris con un tablero (como letras: mucho contraste) en la franja del rótulo.
  ffmpeg(["-f", "lavfi", "-i", `color=c=gray:s=${W}x${H}:r=30:d=4`, "-f", "lavfi", "-i", `color=c=black:s=${W}x${Math.round(H * 0.15)}:r=30:d=4`,
    "-filter_complex", `[1:v]geq=lum='if(mod(floor(X/6)+floor(Y/6)\\,2)\\,235\\,16)':cb=128:cr=128[t];[0:v][t]overlay=0:${Math.round(H * 0.15)},format=yuv420p[v]`,
    "-map", "[v]", "-c:v", "libx264", "-preset", "veryfast", "-crf", "18", path.join(dir, "referencia.mp4")]);
});

afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

beforeEach(async () => {
  hf.uploads = [];
  hf.changed = false;
});

async function putReference(v: Video, withCaption = true): Promise<void> {
  const file = withCaption ? path.join(dir, "referencia.mp4") : path.join(dir, "limpia.mp4");
  if (!withCaption && !fs.existsSync(file)) ffmpeg(["-f", "lavfi", "-i", `color=c=gray:s=${W}x${H}:r=30:d=4`, "-c:v", "libx264", "-pix_fmt", "yuv420p", file]);
  await store.putFile(v.referenceStorageKey!, file, { contentType: "video/mp4" });
}

describe("franjas con ventana de tiempo", () => {
  it("el difuminado solo se enciende mientras el rótulo está en pantalla", () => {
    const filter = blurBandsFilter("a", "b", [{ top: 0.15, bottom: 0.3, fromMs: 500, toMs: 1500 }, { top: 0.8, bottom: 0.9 }]);
    expect(filter).toContain("enable='between(t,0.500,1.500)'");
    expect(filter.match(/enable=/g)).toHaveLength(1);
  });
  it("pasa los tiempos de la referencia a los del tramo recortado y deja abierto lo que sigue al final", () => {
    expect(bandsForRanges([{ top: 0.1, bottom: 0.2, fromMs: 1000, toMs: 3000 }], [{ startMs: 2000, endMs: 5000 }])).toEqual([{ top: 0.1, bottom: 0.2, toMs: 1000 }]);
    expect(bandsForRanges([{ top: 0.1, bottom: 0.2, fromMs: 3000 }], [{ startMs: 2000, endMs: 5000 }])).toEqual([{ top: 0.1, bottom: 0.2, fromMs: 1000 }]);
    // Visible hasta el final del tramo: el relleno congelado repite ese fotograma, así que no se cierra.
    expect(bandsForRanges([{ top: 0.1, bottom: 0.2, fromMs: 0, toMs: 6000 }], [{ startMs: 2000, endMs: 5000 }])).toEqual([{ top: 0.1, bottom: 0.2 }]);
    expect(bandsForRanges([{ top: 0.1, bottom: 0.2, fromMs: 0, toMs: 1000 }], [{ startMs: 2000, endMs: 5000 }])).toEqual([]);
  });
  it("suma las franjas del desglose de «desde cero» en la ventana de su toma, y da margen a lo visto", () => {
    expect(takeBands([{ desdeS: 2, hastaS: 4.5, duracionS: 2.5, queSeVe: "", camara: "", rotulos: [{ top: 0.2, bottom: 0.3 }] }])).toEqual([{ top: 0.2, bottom: 0.3, fromMs: 2000, toMs: 4500 }]);
    expect(bandsFromAnswer([{ desde_s: 0, hasta_s: 1.5, top: 0.15, bottom: 0.3 }, { desde_s: 2, hasta_s: 3.5, top: 0.8, bottom: 0.9 }], 3500))
      .toEqual([{ top: 0.15, bottom: 0.3, toMs: 1750 }, { top: 0.8, bottom: 0.9, fromMs: 1750 }]);
  });
});

describe("referenceWithoutCaptions (la única puerta de la referencia hacia Higgsfield)", () => {
  it("referencia entera con rótulos: sube una copia con la franja difuminada, solo mientras se ve, y no la de la tarjeta", async () => {
    const v = video(1);
    await putReference(v);
    const llm = gateway();
    const media = await referenceWithoutCaptions(v, {}, { captions: { store, gateway: llm } });
    expect(media).toBe("subida-1");
    expect(media).not.toBe(v.referenceMediaId);
    const out = path.join(dir, "salida-1.mp4");
    fs.writeFileSync(out, hf.uploads[0].bytes);
    const original = bandSpread(path.join(dir, "referencia.mp4"), 0.5, 0.17, 0.28);
    expect(original).toBeGreaterThan(80);
    // Tapado mientras está en pantalla (el tablero queda casi liso)…
    expect(bandSpread(out, 0.5, 0.17, 0.28)).toBeLessThan(original / 4);
    // …y nítido fuera de su ventana, y el resto del fotograma intacto.
    expect(bandSpread(out, 3, 0.17, 0.28)).toBeGreaterThan(original * 0.8);
    expect(bandSpread(out, 0.5, 0.5, 0.7)).toBeLessThan(5);
    // Las franjas se miran una vez y se guardan: la segunda vez no se vuelve a llamar a la visión.
    expect(llm.call).toHaveBeenCalledTimes(1);
    await referenceWithoutCaptions(v, {}, { captions: { store, gateway: llm } });
    expect(llm.call).toHaveBeenCalledTimes(1);
    expect(await store.head(captionCacheKey(v.referenceStorageKey!))).not.toBeNull();
  });

  it("referencia entera sin rótulos: vale la subida de la tarjeta (sin subir otra), salvo que cambiara la cuenta", async () => {
    const v = video(2);
    await putReference(v, false);
    const empty = asGateway({ call: vi.fn(async () => ({ data: { rotulos: [] } })) });
    expect(await referenceWithoutCaptions(v, {}, { captions: { store, gateway: empty } })).toBe("tarjeta-2");
    expect(hf.uploads).toHaveLength(0);
    hf.changed = true;
    expect(await referenceWithoutCaptions(v, {}, { captions: { store, gateway: empty } })).toBe("subida-1");
  });

  it("un tramo (corrección, toma de «desde cero»): difumina en los tiempos del tramo, también con relleno congelado", async () => {
    const v = video(3);
    await putReference(v);
    await referenceWithoutCaptions(v, {}, { range: { startMs: 1000, endMs: 3000 }, padToMs: 3000, silent: true, captions: { store, gateway: gateway() } });
    const out = path.join(dir, "salida-3.mp4");
    fs.writeFileSync(out, hf.uploads[0].bytes);
    // Local 0,3 s = 1,3 s de la referencia (rótulo visible): tapado.
    expect(bandSpread(out, 0.3, 0.17, 0.28)).toBeLessThan(20);
    // Local 1,5 s = 2,5 s de la referencia (ya sin rótulo): nítido.
    expect(bandSpread(out, 1.5, 0.17, 0.28)).toBeGreaterThan(80);
  });

  it("«solo gancho»: el principio recortado nunca reutiliza la subida entera de la tarjeta", async () => {
    const v = video(4);
    await putReference(v, false);
    const empty = asGateway({ call: vi.fn(async () => ({ data: { rotulos: [] } })) });
    expect(await referenceWithoutCaptions({ ...v, segmentDurationMs: 2000 } as Video, {}, { prefix: true, captions: { store, gateway: empty } })).toBe("subida-1");
  });

  it("vídeos antiguos sin el original guardado: la de la tarjeta (no hay de dónde tapar)", async () => {
    expect(await referenceWithoutCaptions(video(5, { referenceStorageKey: null }), {}, { captions: { store, gateway: gateway() } })).toBe("tarjeta-5");
  });
});

describe("fotograma de la referencia para la imagen inicial", () => {
  it("va con los rótulos de su momento difuminados (vídeo 306)", async () => {
    const v = video(6);
    await putReference(v);
    const jpeg = ffmpeg(["-ss", "0.2", "-i", path.join(dir, "referencia.mp4"), "-frames:v", "1", "-f", "image2pipe", "-c:v", "mjpeg", "pipe:1"]);
    const frame = await referenceFrameWithoutCaptions(v, { mime: "image/jpeg", data: jpeg }, 0, { store, gateway: gateway() });
    const before = path.join(dir, "antes.jpg");
    const after = path.join(dir, "despues.jpg");
    fs.writeFileSync(before, jpeg);
    fs.writeFileSync(after, frame.data);
    expect(bandSpread(before, 0, 0.17, 0.28)).toBeGreaterThan(80);
    expect(bandSpread(after, 0, 0.17, 0.28)).toBeLessThan(20);
    expect(bandSpread(after, 0, 0.5, 0.7)).toBeLessThan(5);
  });
  it("sin rótulos en ese momento, el fotograma va tal cual", async () => {
    const v = video(7);
    await putReference(v);
    const jpeg = Buffer.from("no-se-toca");
    const late = asGateway({ call: vi.fn(async () => ({ data: { rotulos: [{ desde_s: 2, hasta_s: 3, top: 0.15, bottom: 0.3 }] } })) });
    expect((await referenceFrameWithoutCaptions(v, { mime: "image/jpeg", data: jpeg }, 0, { store, gateway: late })).data).toBe(jpeg);
    expect(await referenceCaptionBands(v, null, { store, gateway: late })).toEqual([{ top: 0.15, bottom: 0.3, fromMs: 1750, toMs: 3250 }]);
  });
});
