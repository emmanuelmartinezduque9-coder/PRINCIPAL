import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { detectAudioType, detectVideoType, type AudioMime } from "./detect";

/** Herramientas de vídeo con ffmpeg. Siempre `spawn` con lista de argumentos (nunca shell). */

export const MAX_FRAMES = 24;
export const FRAME_MAX_SIDE = 768;
export const MAX_SEGMENT_MS = 30_000;
export const MIN_REFERENCE_MS = 2_000;

const PROCESS_TIMEOUT_MS = 120_000;
const STDERR_LOG_CHARS = 2_000;
const MAX_CAPTURE_BYTES = 64 * 1024 * 1024;
const UNREADABLE = "No hemos podido leer este vídeo.";

/** Error con mensaje en español apto para la persona; el detalle técnico solo va al registro del servidor. */
export class MediaError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MediaError";
  }
}

export class FfmpegMissingError extends MediaError {
  constructor() {
    super("El servidor no puede procesar vídeos ahora mismo.");
    this.name = "FfmpegMissingError";
  }
}

const MAX_PIXELS = 8_300_000; // por encima de 4K
const MAX_DURATION_MS = 600_000;
const GENERIC_FAILURE = "No hemos podido procesar este vídeo.";

type RunResult = { stdout: Buffer; stderr: string };

/** Ejecuta un programa; `stderr` completo en el resultado. Los errores no filtran stderr ni rutas: se registran aparte. */
function run(cmd: string, args: string[], failMessage = GENERIC_FAILURE): Promise<RunResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { stdio: ["ignore", "pipe", "pipe"] });
    const out: Buffer[] = [];
    let outBytes = 0;
    let err = "";
    let settled = false;
    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      fn();
    };
    const fail = (detail: string) =>
      finish(() => {
        console.error(`[ffmpeg] ${detail}`);
        reject(new MediaError(failMessage));
      });
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      fail(`${cmd} tardó más de ${PROCESS_TIMEOUT_MS / 1000} s`);
    }, PROCESS_TIMEOUT_MS);
    child.stdout.on("data", (chunk: Buffer) => {
      outBytes += chunk.length;
      if (outBytes > MAX_CAPTURE_BYTES) {
        child.kill("SIGKILL");
        fail(`${cmd} produjo demasiada salida`);
        return;
      }
      out.push(chunk);
    });
    child.stderr.on("data", (chunk: Buffer) => {
      if (err.length < MAX_CAPTURE_BYTES) err += chunk.toString("utf8");
    });
    child.on("error", (error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") finish(() => reject(new FfmpegMissingError()));
      else fail(`${cmd}: ${error.message}`);
    });
    child.on("close", (code) => {
      if (code === 0) finish(() => resolve({ stdout: Buffer.concat(out), stderr: err }));
      else fail(`${cmd} terminó con código ${code}: ${err.slice(-STDERR_LOG_CHARS)}`);
    });
  });
}

export async function ffmpegAvailable(): Promise<boolean> {
  try {
    await run("ffmpeg", ["-version"]);
    await run("ffprobe", ["-version"]);
    return true;
  } catch {
    return false;
  }
}

/** Opciones de entrada comunes: solo ficheros locales, demultiplexor forzado y ruta sin ambigüedad. */
function assertSafePath(p: string): void {
  if (!path.isAbsolute(p) || p.startsWith("-")) throw new MediaError(GENERIC_FAILURE);
}

function inputArgs(demuxer: string, filePath: string): string[] {
  assertSafePath(filePath);
  return ["-protocol_whitelist", "file", "-f", demuxer, "-i", `file:${filePath}`];
}

const MP4_DEMUXER = "mov,mp4,m4a,3gp,3g2,mj2";
const WEBM_DEMUXER = "matroska,webm";

/** Demultiplexor de un vídeo según su contenido verificado (nunca por nombre ni por autodetección de ffmpeg). */
function videoDemuxer(head: Buffer): string {
  const type = detectVideoType(head);
  if (!type) throw new MediaError(UNREADABLE);
  return type === "video/webm" ? WEBM_DEMUXER : MP4_DEMUXER;
}

async function fileDemuxer(filePath: string): Promise<string> {
  assertSafePath(filePath);
  let head = Buffer.alloc(16);
  try {
    const handle = await fs.open(filePath, "r");
    try {
      const { bytesRead } = await handle.read(head, 0, 16, 0);
      head = head.subarray(0, bytesRead);
    } finally {
      await handle.close();
    }
  } catch {
    throw new MediaError(UNREADABLE);
  }
  return videoDemuxer(head);
}

/** Demultiplexor de imagen por los primeros bytes (JPEG, PNG, WebP, GIF). */
function imageDemuxer(head: Buffer): string {
  if (head.length >= 3 && head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return "jpeg_pipe";
  if (head.length >= 4 && head.toString("latin1", 0, 4) === "\x89PNG") return "png_pipe";
  if (head.length >= 12 && head.toString("latin1", 0, 4) === "RIFF" && head.toString("latin1", 8, 12) === "WEBP") return "webp_pipe";
  if (head.length >= 4 && head.toString("latin1", 0, 4) === "GIF8") return "gif";
  throw new MediaError("No hemos podido leer esta imagen.");
}

/** Duración al decodificar todo el vídeo (WebM grabado en el navegador: sin duración en la cabecera). */
async function decodedDurationMs(filePath: string, demuxer: string): Promise<number> {
  const { stderr } = await run("ffmpeg", [
    "-nostdin", "-threads", "2", ...inputArgs(demuxer, filePath), "-map", "0:v:0", "-f", "null", "-",
  ], UNREADABLE);
  const times = [...stderr.matchAll(/time=(\d+):(\d+):(\d+(?:\.\d+)?)/g)];
  const last = times.at(-1);
  if (!last) throw new MediaError(UNREADABLE);
  return Math.round((Number(last[1]) * 3600 + Number(last[2]) * 60 + Number(last[3])) * 1000);
}

export async function probeVideo(filePath: string, videoOnly = false): Promise<{ durationMs: number; width: number; height: number }> {
  const demuxer = await fileDemuxer(filePath);
  let data: {
    streams?: Array<{
      width?: number; height?: number; duration?: string;
      tags?: { rotate?: string }; side_data_list?: Array<{ rotation?: number }>;
    }>;
    format?: { duration?: string };
  };
  try {
    const { stdout } = await run("ffprobe", [
      "-v", "error",
      "-select_streams", "v:0",
      "-show_entries", "stream=width,height,duration:stream_tags=rotate:stream_side_data=rotation:format=duration",
      "-of", "json",
      ...inputArgs(demuxer, filePath),
    ], UNREADABLE);
    data = JSON.parse(stdout.toString("utf8"));
  } catch (error) {
    if (error instanceof FfmpegMissingError) throw error;
    throw new MediaError(UNREADABLE);
  }
  const stream = data.streams?.[0];
  if (!stream?.width || !stream.height) throw new MediaError(UNREADABLE);
  // El vídeo se muestra girado según los metadatos de rotación: se informa del tamaño mostrado.
  const rotation = Math.abs(Number(stream.side_data_list?.find((d) => d.rotation !== undefined)?.rotation ?? stream.tags?.rotate ?? 0));
  const swap = rotation % 180 === 90;
  const width = swap ? stream.height : stream.width;
  const height = swap ? stream.width : stream.height;
  if (width * height > MAX_PIXELS) throw new MediaError("Este vídeo es demasiado grande: el máximo es 4K.");

  let seconds = Number(videoOnly ? stream.duration : data.format?.duration);
  if (!Number.isFinite(seconds) || seconds <= 0) seconds = Number(videoOnly ? data.format?.duration : stream.duration);
  let durationMs = Number.isFinite(seconds) && seconds > 0 ? Math.round(seconds * 1000) : 0;
  if (durationMs === 0) durationMs = await decodedDurationMs(filePath, demuxer);
  if (durationMs <= 0) throw new MediaError(UNREADABLE);
  if (durationMs > MAX_DURATION_MS) throw new MediaError("Este vídeo dura demasiado: el máximo es de 10 minutos.");
  return { durationMs, width, height };
}

/** count = clamp(ceil(durationMs / 500), 2, 24); tiempos = round(i * durationMs / count). */
export function frameTimesMs(durationMs: number): number[] {
  const count = Math.min(MAX_FRAMES, Math.max(2, Math.ceil(durationMs / 500)));
  return Array.from({ length: count }, (_, i) => Math.round((i * durationMs) / count));
}

/** Escala sin ampliar para que el lado largo no pase de `max`, con medidas pares. */
function scaleFilter(max: number): string {
  return `scale=w='if(gt(iw,ih),trunc(min(${max},iw)/2)*2,-2)':h='if(gt(iw,ih),-2,trunc(min(${max},ih)/2)*2)'`;
}

const toSeconds = (ms: number) => (ms / 1000).toFixed(3);
/** Cuánto se retrocede, por orden, cuando el instante pedido cae después del último fotograma. */
const END_FALLBACK_MS = [40, 100, 250, 500];

export async function extractFrames(
  filePath: string,
  timesMs: number[],
): Promise<Array<{ timeMs: number; jpeg: Buffer }>> {
  const demuxer = await fileDemuxer(filePath);
  const frames: Array<{ timeMs: number; jpeg: Buffer }> = new Array(timesMs.length);
  let next = 0;
  let failed = false;
  const worker = async () => {
    while (!failed && next < timesMs.length) {
      const i = next++;
      try {
        const grab = async (ms: number) => (await run("ffmpeg", [
          "-v", "error", "-nostdin", "-threads", "2",
          "-ss", toSeconds(ms),
          ...inputArgs(demuxer, filePath),
          "-frames:v", "1",
          "-vf", scaleFilter(FRAME_MAX_SIDE),
          "-q:v", "5",
          "-f", "image2pipe", "-c:v", "mjpeg", "pipe:1",
        ], UNREADABLE)).stdout;
        // Las versiones nuevas de ffmpeg no devuelven nada vacío pasado el final: fallan («Could not open encoder
        // before EOF»). Las dos cosas significan lo mismo: no hay fotograma en ese instante.
        const tryGrab = (ms: number) => grab(ms).catch((error) => { if (error instanceof MediaError && error.message === UNREADABLE) return Buffer.alloc(0); throw error; });
        let stdout = await tryGrab(timesMs[i]);
        // Pasado el último fotograma (la imagen acaba unos ms antes que el sonido) ffmpeg no da nada: vale el
        // fotograma de justo antes. Vídeo 338 del lote 74: imagen de 12,000 s y archivo de 12,007 s; el desglose
        // pedía el fotograma 12,000 s y fallaba siempre con «No hemos podido leer este vídeo».
        for (const back of END_FALLBACK_MS) {
          if (stdout.length > 0 || timesMs[i] - back < 0) break;
          stdout = await tryGrab(timesMs[i] - back);
        }
        if (stdout.length === 0) throw new MediaError(UNREADABLE);
        frames[i] = { timeMs: timesMs[i], jpeg: stdout };
      } catch (error) {
        failed = true;
        throw error;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(4, timesMs.length) }, worker));
  return frames;
}

/** Cortes de plano, en ms. Con `limitMs`, solo se lee y se analiza ese tramo del principio (`-t`). */
export async function detectCuts(filePath: string, limitMs?: number): Promise<number[]> {
  const demuxer = await fileDemuxer(filePath);
  const limit = limitMs !== undefined && Number.isFinite(limitMs) && limitMs > 0 ? ["-t", toSeconds(limitMs)] : [];
  const { stderr } = await run("ffmpeg", [
    "-nostdin", "-threads", "2",
    ...limit,
    ...inputArgs(demuxer, filePath),
    "-an",
    // Se reduce antes de comparar escenas: mismo resultado, mucho menos trabajo con vídeos grandes.
    // 0,30 y no 0,35: con 0,35 se perdían cortes reales (referencia DgaSFxiRIb3, PlusterMaler vídeo 8, 04/12/2026: de
    // sus 4 cortes solo se veían 2, y «Desde cero» repartió 5 tomas en 3 planos, con dibujos de 1 s en vez de 3–4 s).
    "-vf", "scale=-2:240,select='gt(scene,0.30)',showinfo",
    "-f", "null", "-",
  ], UNREADABLE);
  const cuts: number[] = [];
  for (const match of stderr.matchAll(/pts_time:([0-9.]+)/g)) cuts.push(Math.round(Number(match[1]) * 1000));
  return cuts;
}

/**
 * Cuánto cambia cada fotograma respecto al anterior (`scene` de ffmpeg, 0–1), en ms. Sirve para colocar cada corte de
 * la referencia en su fotograma exacto (`refineCuts` en `tomas.ts`); con `minScore` solo los que pasan de ahí.
 */
export async function sceneScores(filePath: string, limitMs?: number, minScore = 0.02): Promise<Array<{ ms: number; score: number }>> {
  const demuxer = await fileDemuxer(filePath);
  const limit = limitMs !== undefined && Number.isFinite(limitMs) && limitMs > 0 ? ["-t", toSeconds(limitMs)] : [];
  const { stderr } = await run("ffmpeg", [
    "-nostdin", "-threads", "2",
    ...limit,
    ...inputArgs(demuxer, filePath),
    "-an",
    "-vf", "scale=-2:240,select='gte(scene,0)',metadata=print:key=lavfi.scene_score",
    "-f", "null", "-",
  ], UNREADABLE);
  const out: Array<{ ms: number; score: number }> = [];
  let time: number | null = null;
  for (const line of stderr.toString().split("\n")) {
    const t = /pts_time:([0-9.]+)/.exec(line);
    if (t) { time = Number(t[1]); continue; }
    const s = /lavfi\.scene_score=([0-9.]+)/.exec(line);
    if (s && time !== null) {
      const score = Number(s[1]);
      if (score >= minScore) out.push({ ms: Math.round(time * 1000), score });
      time = null;
    }
  }
  return out;
}

/**
 * Una franja con texto superpuesto (0 arriba, 1 abajo). Con `fromMs`/`toMs` solo se tapa en esa ventana del vídeo que
 * se procesa; sin ellos, en todo el vídeo (o desde/hasta el borde que falte).
 */
export interface TextBand { top: number; bottom: number; fromMs?: number; toMs?: number }

/**
 * Difumina franjas horizontales del vídeo (0 arriba, 1 abajo), con un margen: los rótulos de la referencia no llegan al
 * modelo (Wan y Motion Transfer los copiaban). Cada franja con ventana de tiempo se tapa solo en esa ventana. Devuelve la
 * cadena de filtros que va detrás de `[entrada]` y deja `[salida]`.
 */
export function blurBandsFilter(input: string, output: string, bands: TextBand[]): string {
  const clean = bands
    .map((b) => ({ ...b, top: Math.max(0, Math.min(1, b.top - BAND_MARGIN)), bottom: Math.max(0, Math.min(1, b.bottom + BAND_MARGIN)) }))
    .filter((b) => b.bottom - b.top > 0.01 && !(b.fromMs !== undefined && b.toMs !== undefined && b.toMs <= b.fromMs));
  if (!clean.length) return `[${input}]null[${output}]`;
  const steps: string[] = [];
  let current = input;
  clean.forEach((b, i) => {
    const next = i === clean.length - 1 ? output : `bb${i}`;
    const h = (b.bottom - b.top).toFixed(4);
    const y = b.top.toFixed(4);
    const from = b.fromMs !== undefined && b.fromMs > 0 ? toSeconds(b.fromMs) : null;
    const to = b.toMs !== undefined ? toSeconds(b.toMs) : null;
    const enable = from !== null && to !== null ? `:enable='between(t,${from},${to})'` : from !== null ? `:enable='gte(t,${from})'` : to !== null ? `:enable='lte(t,${to})'` : "";
    steps.push(`[${current}]split=2[bm${i}][bs${i}]`);
    steps.push(`[bs${i}]crop=iw:trunc(ih*${h}/2)*2:0:trunc(ih*${y}/2)*2,boxblur=luma_radius=min(w\\,h)/3:luma_power=4:chroma_radius=min(cw\\,ch)/3:chroma_power=4[bt${i}]`);
    steps.push(`[bm${i}][bt${i}]overlay=0:trunc(H*${y}/2)*2${enable}[${next}]`);
    current = next;
  });
  return steps.join(";");
}

/**
 * Las franjas de la referencia (tiempos de la referencia) pasadas al vídeo que sale de recortar y empalmar `ranges`:
 * cada ventana se mueve a su sitio en la salida. Una franja que sigue visible al final de un tramo queda abierta hasta el
 * final (el relleno congelado repite ese último fotograma, con su rótulo).
 */
export function bandsForRanges(bands: TextBand[], ranges: Array<{ startMs: number; endMs: number }>): TextBand[] {
  const out: TextBand[] = [];
  let offset = 0;
  ranges.forEach((r, i) => {
    const last = i === ranges.length - 1;
    for (const b of bands) {
      const from = b.fromMs ?? 0;
      const to = b.toMs ?? Number.POSITIVE_INFINITY;
      if (to <= r.startMs || from >= r.endMs) continue;
      const start = Math.max(from, r.startMs) - r.startMs + offset;
      const reachesEnd = to >= r.endMs;
      const end = Math.min(to, r.endMs) - r.startMs + offset;
      const band: TextBand = { top: b.top, bottom: b.bottom };
      if (start > 0) band.fromMs = start;
      if (!(reachesEnd && last)) band.toMs = end;
      out.push(band);
    }
    offset += r.endMs - r.startMs;
  });
  return out;
}

/** Difumina las franjas de una imagen (el fotograma de la referencia que va a la imagen inicial). Devuelve un JPEG. */
export async function blurImageBands(image: Buffer, bands: TextBand[]): Promise<Buffer> {
  if (!bands.length) return image;
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "franjas-"));
  try {
    const input = path.join(dir, "entrada");
    const output = path.join(dir, "salida.jpg");
    await fs.writeFile(input, image);
    const still = bands.map((b) => ({ top: b.top, bottom: b.bottom }));
    await run("ffmpeg", ["-v", "error", "-nostdin", "-y", "-i", `file:${input}`, "-filter_complex", `[0:v:0]format=yuvj444p[src];${blurBandsFilter("src", "v", still)}`, "-map", "[v]", "-frames:v", "1", "-q:v", "2", "-f", "image2", "-c:v", "mjpeg", `file:${output}`], UNREADABLE);
    return await fs.readFile(output);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}
const BAND_MARGIN = 0.02;

/**
 * MP4 H.264, sin audio, lado largo ≤ 1280, 30 fps, desde 0 (o `startMs`) y `durationMs` como mucho.
 * Con `padToMs`, si queda más corto, se congela su último fotograma hasta esa duración (el vídeo
 * fuente de un sitio corto: ver `tramos.ts`).
 */
export async function normalizeClip(
  filePath: string,
  outPath: string,
  durationMs: number,
  options: { startMs?: number; padToMs?: number; blurBands?: TextBand[] } = {},
): Promise<void> {
  const demuxer = await fileDemuxer(filePath);
  assertSafePath(outPath);
  const start = options.startMs && options.startMs > 0 ? ["-ss", toSeconds(options.startMs)] : [];
  const padMs = options.padToMs !== undefined ? Math.max(0, options.padToMs - durationMs) : 0;
  const pad = padMs > 0 ? `,tpad=stop_mode=clone:stop_duration=${toSeconds(padMs)}` : "";
  const base = `${scaleFilter(1280)},fps=30,format=yuv420p${pad}`;
  // Rótulos de la referencia tapados: sus ventanas van en tiempos de la salida (desde `startMs`).
  const bands = options.blurBands?.length ? bandsForRanges(options.blurBands, [{ startMs: options.startMs ?? 0, endMs: (options.startMs ?? 0) + durationMs }]) : [];
  const video = bands.length ? ["-filter_complex", `[0:v:0]${base}[vraw];${blurBandsFilter("vraw", "v", bands)}`, "-map", "[v]"] : ["-vf", base];
  try {
    await run("ffmpeg", [
      "-v", "error", "-nostdin", "-y", "-threads", "2",
      ...start,
      "-t", toSeconds(durationMs),
      ...inputArgs(demuxer, filePath),
      "-an",
      ...video,
      "-c:v", "libx264", "-preset", "veryfast", "-crf", "23",
      "-movflags", "+faststart",
      "-f", "mp4",
      `file:${outPath}`,
    ], UNREADABLE);
  } catch (error) {
    await fs.rm(outPath, { force: true });
    throw error;
  }
}

/**
 * Empalma los tramos de los sitios de una referencia (ver `tramos.ts`) en un solo MP4 H.264 sin
 * audio: cada uno desde su principio y `durationMs` (lo que se congeló de más para llegar al mínimo
 * del modelo se corta), al tamaño del primero (sin deformar), a 24 fps, como el empalme por tomas de
 * Codex (corte por fotograma y concatenación, crf 16).
 */
export function spliceWindowFilters(part: { durationMs: number; startMs?: number; speed?: number }) {
  const start = (part.startMs ?? 0) / 1000;
  const speed = part.speed ?? 1;
  const duration = part.durationMs * speed / 1000;
  return {
    video: `trim=start=${start}:duration=${duration},setpts=(PTS-STARTPTS)/${speed},tpad=stop_mode=clone:stop_duration=${part.durationMs / 1000},trim=duration=${part.durationMs / 1000}`,
    audio: `atrim=start=${start}:duration=${duration},asetpts=PTS-STARTPTS,atempo=${speed},apad=whole_dur=${part.durationMs / 1000},atrim=duration=${part.durationMs / 1000}`,
  };
}

export async function spliceClips(parts: Array<{ path: string; durationMs: number; startMs?: number; speed?: number }>, outPath: string, desdeCero = false): Promise<void> {
  if (parts.length === 0) throw new MediaError(UNREADABLE);
  assertSafePath(outPath);
  const { width, height } = await probeVideo(parts[0].path);
  const w = Math.round(width / 2) * 2;
  const h = Math.round(height / 2) * 2;
  const inputs: string[] = [];
  const chains: string[] = [];
  for (const [i, part] of parts.entries()) {
    if (part.startMs !== undefined || part.speed !== undefined) {
      const clipMs = (await probeVideo(part.path, desdeCero)).durationMs;
      part.speed = Math.max(1, Math.min(desdeCero ? 1.5 : 1.25, Number.isFinite(part.speed) ? part.speed! : 1, clipMs / part.durationMs));
      part.startMs = Math.max(0, Math.min(Number.isFinite(part.startMs) ? part.startMs! : 0, clipMs - part.durationMs * part.speed));
    }
    inputs.push(...inputArgs(await fileDemuxer(part.path), part.path));
    chains.push(
      `[${i}:v]${part.startMs === undefined && part.speed === undefined ? `trim=duration=${toSeconds(part.durationMs)},setpts=PTS-STARTPTS` : spliceWindowFilters(part).video},scale=${w}:${h}:force_original_aspect_ratio=decrease,pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=24,format=yuv420p[v${i}]`,
    );
  }
  const withAudio = parts.some(p => p.startMs !== undefined || p.speed !== undefined);
  if (withAudio) for (const [i, part] of parts.entries()) {
    const { stdout } = await run("ffprobe", ["-v", "error", "-select_streams", "a", "-show_entries", "stream=index", "-of", "csv=p=0", ...inputArgs(await fileDemuxer(part.path), part.path)], UNREADABLE);
    chains.push(stdout.toString().trim() ? `[${i}:a]${spliceWindowFilters(part).audio},aformat=sample_rates=44100:channel_layouts=stereo[a${i}]` : `anullsrc=r=44100:cl=stereo,atrim=duration=${part.durationMs / 1000}[a${i}]`);
  }
  const filter = `${chains.join(";")};${parts.map((_, i) => `[v${i}]`).join("")}concat=n=${parts.length}:v=1:a=0[out]${withAudio ? `;${parts.map((_, i) => `[a${i}]`).join("")}concat=n=${parts.length}:v=0:a=1[aout]` : ""}`;
  try {
    await run("ffmpeg", [
      "-v", "error", "-nostdin", "-y", "-threads", "2",
      ...inputs,
      "-filter_complex", filter,
      "-map", "[out]",
      "-t", toSeconds(parts.reduce((sum, part) => sum + part.durationMs, 0)),
      ...(withAudio ? ["-map", "[aout]", "-c:a", "aac"] : ["-an"]),
      "-c:v", "libx264", "-preset", "medium", "-crf", "16",
      "-movflags", "+faststart",
      "-f", "mp4",
      `file:${outPath}`,
    ], UNREADABLE);
  } catch (error) {
    await fs.rm(outPath, { force: true });
    throw error;
  }
}

/** Lo más que se guarda del audio de una referencia (desde 0). */
export const MAX_REFERENCE_AUDIO_MS = 60_000;

/**
 * La pista de audio de un vídeo (la primera), desde 0 y `maxMs` como mucho, en M4A AAC 128 kb/s
 * estéreo 44,1 kHz. `false` si el vídeo no trae audio (no es un error).
 */
export async function extractAudio(filePath: string, outPath: string, maxMs: number = MAX_REFERENCE_AUDIO_MS): Promise<boolean> {
  const demuxer = await fileDemuxer(filePath);
  assertSafePath(outPath);
  const { stdout } = await run("ffprobe", ["-v", "error", "-select_streams", "a", "-show_entries", "stream=index", "-of", "csv=p=0", ...inputArgs(demuxer, filePath)], UNREADABLE);
  if (stdout.toString("utf8").trim() === "") return false;
  try {
    await run("ffmpeg", [
      "-v", "error", "-nostdin", "-y", "-threads", "2",
      ...inputArgs(demuxer, filePath),
      "-t", toSeconds(maxMs),
      "-map", "0:a:0", "-vn",
      "-c:a", "aac", "-b:a", "128k", "-ac", "2", "-ar", "44100",
      "-movflags", "+faststart",
      "-f", "ipod",
      `file:${outPath}`,
    ], UNREADABLE);
  } catch (error) {
    await fs.rm(outPath, { force: true });
    throw error;
  }
  return true;
}

/** Miniatura JPEG (sin ampliar; lado largo ≤ `maxSide`). El contenido debe ser del tipo `kind`, comprobado por sus bytes. */
export async function makeThumbnail(input: Buffer, kind: "image" | "video", maxSide = 540): Promise<Buffer> {
  const head = input.subarray(0, 16);
  const demuxer = kind === "video" ? videoDemuxer(head) : imageDemuxer(head);
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "miniatura-"));
  try {
    const src = path.join(dir, "entrada");
    await fs.writeFile(src, input);
    const { stdout } = await run("ffmpeg", [
      "-v", "error", "-nostdin", "-threads", "2",
      ...inputArgs(demuxer, src),
      "-frames:v", "1",
      "-vf", scaleFilter(maxSide),
      // El codificador MJPEG con varios hilos falla con fotogramas pequeños («ff_frame_thread_encoder_init failed»,
      // vídeos 7, 9 y 10 del lote 15): la miniatura se codifica con uno.
      "-q:v", "4", "-threads", "1",
      "-f", "image2pipe", "-c:v", "mjpeg", "pipe:1",
    ], "No hemos podido preparar la miniatura.");
    if (stdout.length === 0) throw new MediaError("No hemos podido preparar la miniatura.");
    return stdout;
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}

const AUDIO_DEMUXER: Record<AudioMime, string> = { "audio/mpeg": "mp3", "audio/mp4": MP4_DEMUXER, "audio/wav": "wav" };
const UNREADABLE_AUDIO = "No hemos podido leer esta canción.";
/** Una canción de más de 20 minutos no es una canción para un vídeo. */
export const MAX_SONG_MS = 20 * 60_000;

/**
 * Tipo y duración de un archivo de audio. El tipo sale de sus bytes (MP3, M4A o WAV); ffprobe lee
 * la duración con el demultiplexor de ese tipo, exige una pista de audio y rechaza un MP4 que lleve
 * vídeo (una carátula no cuenta).
 */
export async function probeAudio(input: Buffer): Promise<{ mime: AudioMime; durationMs: number }> {
  const mime = detectAudioType(input.subarray(0, 16));
  if (!mime) throw new MediaError("Formato no admitido. Usa MP3, M4A o WAV.");
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "cancion-"));
  try {
    const src = path.join(dir, "entrada");
    await fs.writeFile(src, input);
    let data: {
      streams?: Array<{ codec_type?: string; duration?: string; disposition?: { attached_pic?: number } }>;
      format?: { duration?: string };
    };
    try {
      const { stdout } = await run("ffprobe", [
        "-v", "error",
        "-show_entries", "stream=codec_type,duration:stream_disposition=attached_pic:format=duration",
        "-of", "json",
        ...inputArgs(AUDIO_DEMUXER[mime], src),
      ], UNREADABLE_AUDIO);
      data = JSON.parse(stdout.toString("utf8"));
    } catch (error) {
      if (error instanceof FfmpegMissingError) throw error;
      throw new MediaError(UNREADABLE_AUDIO);
    }
    const streams = data.streams ?? [];
    const audio = streams.find((stream) => stream.codec_type === "audio");
    if (!audio) throw new MediaError(UNREADABLE_AUDIO);
    if (streams.some((stream) => stream.codec_type === "video" && stream.disposition?.attached_pic !== 1)) {
      throw new MediaError("Esto es un vídeo, no una canción.");
    }
    let seconds = Number(data.format?.duration);
    if (!Number.isFinite(seconds) || seconds <= 0) seconds = Number(audio.duration);
    const durationMs = Number.isFinite(seconds) && seconds > 0 ? Math.round(seconds * 1000) : 0;
    if (durationMs <= 0) throw new MediaError(UNREADABLE_AUDIO);
    if (durationMs > MAX_SONG_MS) throw new MediaError("Esta canción dura demasiado: el máximo es de 20 minutos.");
    return { mime, durationMs };
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}

/** Tipo de un archivo de imagen por sus primeros bytes; `null` si no es JPEG, PNG, WebP ni GIF. */
export function imageMimeOf(head: Buffer): "image/jpeg" | "image/png" | "image/webp" | "image/gif" | null {
  try {
    const demuxer = imageDemuxer(head);
    return demuxer === "jpeg_pipe" ? "image/jpeg" : demuxer === "png_pipe" ? "image/png" : demuxer === "webp_pipe" ? "image/webp" : "image/gif";
  } catch {
    return null;
  }
}

/** Primeros 16 bytes de un archivo. */
async function headOf(filePath: string): Promise<Buffer> {
  const handle = await fs.open(filePath, "r");
  try {
    const head = Buffer.alloc(16);
    const { bytesRead } = await handle.read(head, 0, 16, 0);
    return head.subarray(0, bytesRead);
  } finally {
    await handle.close();
  }
}

/**
 * Imagen JPEG reducida (lado largo ≤ `maxSide`) de un vídeo (su primer fotograma) o de una imagen,
 * leída de un archivo. Para miniaturas y vistas ligeras.
 */
export async function makeImageFile(filePath: string, outPath: string, kind: "image" | "video", maxSide: number, quality = 4): Promise<void> {
  const head = await headOf(filePath);
  const demuxer = kind === "video" ? videoDemuxer(head) : imageDemuxer(head);
  assertSafePath(outPath);
  try {
    await run("ffmpeg", [
      "-v", "error", "-nostdin", "-y", "-threads", "2",
      ...inputArgs(demuxer, filePath),
      "-frames:v", "1",
      "-vf", scaleFilter(maxSide),
      "-q:v", String(quality),
      "-f", "image2", "-c:v", "mjpeg",
      `file:${outPath}`,
    ], "No hemos podido preparar la miniatura.");
  } catch (error) {
    await fs.rm(outPath, { force: true });
    throw error;
  }
}

/**
 * Vista previa ligera de un clip: MP4 H.264 sin sonido, lado largo ≤ `maxSide` (por defecto 480),
 * 24 fps y calidad baja, preparada para empezar a verse enseguida (`faststart`). Un clip de 10 s
 * queda en unos cientos de KB.
 */
export async function makePreviewVideo(filePath: string, outPath: string, maxSide = 480): Promise<void> {
  const demuxer = await fileDemuxer(filePath);
  assertSafePath(outPath);
  try {
    await run("ffmpeg", [
      "-v", "error", "-nostdin", "-y", "-threads", "2",
      ...inputArgs(demuxer, filePath),
      "-t", "60",
      "-an",
      "-vf", `${scaleFilter(maxSide)},fps=24,format=yuv420p`,
      "-c:v", "libx264", "-preset", "veryfast", "-crf", "30", "-profile:v", "main",
      "-movflags", "+faststart",
      "-f", "mp4",
      `file:${outPath}`,
    ], UNREADABLE);
  } catch (error) {
    await fs.rm(outPath, { force: true });
    throw error;
  }
}

/** Recorta planos y los concatena en orden, también el audio; nunca copia fotogramas excluidos. */
export async function spliceVideoRanges(filePath: string, outPath: string, ranges: Array<{ startMs: number; endMs: number }>, options: { padToMs?: number; blurBands?: TextBand[]; silent?: boolean } = {}): Promise<void> {
  if (!ranges.length || ranges.some((r) => !Number.isSafeInteger(r.startMs) || !Number.isSafeInteger(r.endMs) || r.startMs < 0 || r.endMs <= r.startMs)) throw new MediaError(UNREADABLE);
  assertSafePath(outPath);
  const demuxer = await fileDemuxer(filePath);
  const { stdout } = await run("ffprobe", ["-v", "error", "-select_streams", "a:0", "-show_entries", "stream=index", "-of", "csv=p=0", ...inputArgs(demuxer, filePath)]);
  // `silent`: sin el sonido de la referencia (una toma rehecha con Genjutsu no lleva su canción al montaje).
  const audio = !options.silent && stdout.toString().trim().length > 0;
  const chains = ranges.flatMap((r, i) => [
    `[0:v:0]trim=start=${toSeconds(r.startMs)}:end=${toSeconds(r.endMs)},setpts=PTS-STARTPTS,${scaleFilter(1280)},fps=30,setsar=1,format=yuv420p[v${i}]`,
    ...(audio ? [`[0:a:0]atrim=start=${toSeconds(r.startMs)}:end=${toSeconds(r.endMs)},asetpts=PTS-STARTPTS,apad,atrim=duration=${toSeconds(r.endMs - r.startMs)}[a${i}]`] : []),
  ]);
  const inputs = ranges.map((_, i) => `[v${i}]${audio ? `[a${i}]` : ""}`).join("");
  const totalMs = ranges.reduce((sum, r) => sum + r.endMs - r.startMs, 0);
  const padMs = Math.max(0, (options.padToMs ?? totalMs) - totalMs);
  // Los mínimos del proveedor se rellenan congelando SOLO el final de la toma pedida.
  // No se incorporan segundos de otra toma; el empalme elimina este relleno.
  // Rótulos de la referencia tapados (vídeo 80): el vídeo final sale de las franjas difuminadas, cada una en su ventana
  // (tiempos de la referencia pasados a los de la salida).
  const mapped = options.blurBands?.length ? bandsForRanges(options.blurBands, ranges) : [];
  const blur = mapped.length ? mapped : null;
  const vOut = blur ? "vraw" : "v";
  const joined = `${chains.join(";")};${inputs}concat=n=${ranges.length}:v=1:a=${audio ? 1 : 0}${padMs ? `[joined]${audio ? "[sound]" : ""};[joined]tpad=stop_mode=clone:stop_duration=${toSeconds(padMs)}[${vOut}]${audio ? `;[sound]apad,atrim=duration=${toSeconds(totalMs + padMs)}[a]` : ""}` : `[${vOut}]${audio ? "[a]" : ""}`}`;
  const filter = blur ? `${joined};${blurBandsFilter("vraw", "v", blur)}` : joined;
  await run("ffmpeg", ["-v", "error", "-nostdin", "-y", "-threads", "2", ...inputArgs(demuxer, filePath), "-filter_complex", filter,
    "-map", "[v]", ...(audio ? ["-map", "[a]", "-c:a", "aac"] : ["-an"]), "-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-movflags", "+faststart", "-f", "mp4", `file:${outPath}`], UNREADABLE);
}

/** Compara los finales de las pistas, no la duración del contenedor. */
export async function comprobarAudioFinal(file: string) {
  const { stdout } = await run("ffprobe", ["-v", "error", "-show_entries", "stream=codec_type,start_time,duration",
    "-of", "json", ...inputArgs(await fileDemuxer(file), file)], UNREADABLE);
  const streams: { codec_type: string; start_time?: string; duration: string }[] = JSON.parse(stdout.toString()).streams;
  const fin = (tipo: string) => {
    const pista = streams.find(s => s.codec_type === tipo);
    return pista ? Math.round((Number(pista.start_time ?? 0) + Number(pista.duration)) * 1000) : NaN;
  };
  const video = fin("video"), audio = fin("audio");
  if (!Number.isFinite(video - audio)) throw new Error("Falta la pista de audio o no se pudo comprobar su duración.");
  if (video - audio > 300) throw new Error(`La pista de audio termina ${video - audio} ms antes que el vídeo (máximo 300 ms).`);
}
