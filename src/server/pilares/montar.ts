import { createWriteStream } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { linkMediaById } from "@/server/link-media";
import { HttpError } from "@/server/http";
import { probeVideo } from "@/server/media/ffmpeg";
import { runProgram } from "@/server/media/programs";
import { almacen } from "@/server/panel/muro";
import { readSongFile } from "@/server/songs";
import { cleanSelfCheck, openEditStream, requireSuccessfulEditCheck } from "@/server/videos/edits";
import { appleEmojiFile, ejecutarMontador, fetchClip, fontFile } from "@/server/videos/montaje-nube";
import type { OwnerCue, AppliedRender } from "@/server/videos/mapa-montaje";
import type { Ficha, origen } from ".";

type Fuente = Awaited<ReturnType<typeof origen>>;
async function ffmpeg(args: string[]) {
  const ran = await runProgram("ffmpeg", ["-v", "error", ...args], { timeoutMs: 180000 });
  if (ran.code !== 0) throw new HttpError(409, "No se pudo unir el vídeo con la pista de audio.");
}

async function musica(song: NonNullable<Ficha["song"]>, dir: string) {
  const file = await readSongFile(song.id);
  if (!file) throw new HttpError(404, "Falta el archivo de la canción.");
  const ruta = path.join(dir, "cancion");
  await fs.writeFile(ruta, file.data);
  return { ...song, path: ruta };
}

async function original(x: Fuente, dir: string) {
  const ruta = path.join(dir, "original.mp4");
  if (x.clave) await almacen().download(x.clave, ruta);
  else await pipeline(await openEditStream({ id: x.edicion!, size: x.tamano, storageKey: null }) as unknown as AsyncIterable<Uint8Array>, createWriteStream(ruta));
  return ruta;
}

export async function audioChat(x: Fuente, song: NonNullable<Ficha["song"]>, dir: string) {
  const video = await original(x, dir);
  const { durationMs } = await probeVideo(video);
  if (song.durationMs - song.startMs < durationMs) throw new HttpError(409, "La canción desde su inicio elegido dura menos que el vídeo.");
  const audio = await musica(song, dir);
  return sustituirPista(video, audio.path, song.startMs, durationMs, dir);
}

export async function sustituirPista(video: string, pista: string, inicio: number, durationMs: number, dir: string) {
  const salida = path.join(dir, "salida.mp4");
  const s = durationMs / 1000;
  await ffmpeg(["-i", video, "-ss", String(inicio / 1000), "-t", String(s), "-i", pista,
    "-map", "0:v:0", "-map", "1:a:0", "-c:v", "copy", "-c:a", "aac", "-ar", "48000",
    "-af", `loudnorm=I=-17:TP=-1.5:LRA=11,afade=t=out:st=${Math.max(0, s - 0.35)}:d=0.35`, salida]);
  return salida;
}

export function rotulos(x: Fuente, spec: Ficha, cambio: boolean, anteriores?: OwnerCue[] | null) {
  const cues = spec.approvedCues?.map(c => ({ desde_s: c.startS, texto: c.text, cta: c.cta }));
  const prev = spec.rotulosFijos?.length ? spec.rotulosFijos : cues?.length ? cues : anteriores ?? [];
  const mapa = cleanSelfCheck(x.check)?.mapa;
  const fin = mapa?.planos.at(-1)?.desdeS || Math.max(0, x.ms! / 1000 - 2);
  const cta = prev.filter(c => c.cta);
  if (!cta.length && spec.texts.cta) cta.push({ texto: spec.texts.cta, desde_s: fin, cta: true });
  return [...(!cambio && prev.some(c => !c.cta) ? prev.filter(c => !c.cta) :
    [{ texto: spec.texts.main, desde_s: 0, cta: false }]), ...cta];
}

export async function montar(x: Fuente, spec: Ficha, dir: string, texto: boolean) {
  const store = almacen();
  const font = await fontFile(store, {});
  if (!font) throw new HttpError(409, "Falta la fuente de los rótulos.");
  const clips = [];
  for (const [i, clip] of spec.clips.entries()) {
    const file = path.join(dir, `clip-${i}.mp4`);
    await fetchClip(clip, file, store, { soloArchivo: true }, spec.origenId!, spec.kind === "desde_cero");
    clips.push({ role: clip.role, trim: clip.trim, durationMs: clip.durationMs, speech: !!clip.speech, path: file });
  }
  const song = spec.song ? await musica(spec.song, dir) : null;
  const ficha = path.join(dir, "ficha.json");
  const work = path.join(dir, "trabajo");
  await fs.mkdir(work);
  const desglose = spec.enlaceEdicionId && (await linkMediaById(spec.enlaceEdicionId))?.breakdown;
  const referencia = desglose ? { breakdown: path.join(dir, "breakdown.json") } : null;
  if (referencia) await fs.writeFile(referencia.breakdown, JSON.stringify(desglose));
  await fs.writeFile(ficha, JSON.stringify({ ...spec, clips, song, referencia, referenceAudio: null, avisos: [] }));
  await ejecutarMontador(dir, work, ficha, font, await appleEmojiFile(store, {}));
  const result = JSON.parse(await fs.readFile(path.join(work, "resultado.json"), "utf8"));
  if (!result.ok) throw new HttpError(409, "No se pudo montar la copia con esos clips y esa canción.");
  requireSuccessfulEditCheck(result.autocomprobacion);
  const plan: AppliedRender = JSON.parse(await fs.readFile(path.join(work, "revision", "salida - plan-aplicado.json"), "utf8"));
  // El dibujante divide en líneas y bloques. Solo se ignora esa separación al verificar.
  const visible = (s: string) => s.replace(/[|\s]/g, "");
  const pedido = spec.rotulosFijos?.map(r => visible(r.texto)).join("");
  if (pedido && pedido !== plan.textos?.cues?.map(c => visible(c.text)).join("")) {
    throw new HttpError(409, "No se pudieron conservar los rótulos exactos.");
  }
  const salida = path.join(work, "salida.mp4");
  if (!texto) return salida;
  const mapa = cleanSelfCheck(x.check)?.mapa;
  if (Math.abs((await probeVideo(salida)).durationMs - x.ms!) > 100 ||
      (mapa && plan.escenas_s && (mapa.planos.length !== plan.escenas_s.length ||
        mapa.planos.some((p, i) => Math.abs(p.desdeS - plan.escenas_s![i]) > 0.1)))) {
    throw new HttpError(409, "No se pudieron conservar los cortes del original.");
  }
  // Se conserva incluso el doblaje final, sin volver a pedir voces.
  const final = path.join(dir, "final.mp4");
  await ffmpeg(["-i", salida, "-i", await original(x, dir), "-map", "0:v:0", "-map", "1:a:0?", "-c", "copy", final]);
  return final;
}
