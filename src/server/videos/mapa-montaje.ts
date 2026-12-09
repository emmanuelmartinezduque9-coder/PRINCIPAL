import fs from "node:fs/promises";
import path from "node:path";
import { desc, eq } from "drizzle-orm";
import { getDb, schema } from "@/db/client";
import type { ObjectStore } from "@/lib/object-store";
import { runProgram, runProgramOutput } from "@/server/media/programs";

/**
 * El mapa del montaje y la comprobación de los rótulos del dueño (vídeo 172 de EisWerk, 30/11/2026: pidió «que el CTA
 * sea en los últimos 3 clips» y «es broma, lo vendemos nosotros» antes del CTA; el editor no sabía cuánto duraba nada,
 * adivinó 8 y 10 s, y el montador —gancho + cuerpo— solo pintó el primer rótulo y el CTA, este en el corte del cuerpo).
 *
 * - `latestEditMap`: los planos que se VEN en el último montaje (detección de escenas de ffmpeg sobre el MP4 entregado)
 *   con sus tiempos y la duración. Con él, el editor de cambios coloca los rótulos por plano («plano −3» = los últimos 3)
 *   o por segundo del vídeo montado.
 * - `checkOwnerCues`: tras renderizar, cada rótulo pedido tiene que estar en el render, en su plano o su segundo, y la
 *   canción tiene que ser la elegida. Si no cuadra, se dice (no se da por aplicado).
 */

export interface EditMap {
  duracionS: number;
  planos: Array<{ n: number; desdeS: number; hastaS: number }>;
}

/** Umbral de cambio de escena de ffmpeg (0–1) si no está el detector del montador. */
const SCENE_THRESHOLD = 0.15;
const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Los planos de un MP4 de `durationS` segundos con el MISMO detector de cortes que usa el montador para anclar los
 * rótulos (`montar_auto.py --escenas`): así «el plano −3» del editor es el mismo plano en el render (vídeo 172: ffmpeg
 * con umbral 0,3 veía 3 planos donde se ven 7). Si el montador no está, ffmpeg con un umbral más fino.
 */
export async function sceneMap(file: string, durationS: number, options: { python?: string; montadorDir?: string } = {}): Promise<EditMap | null> {
  const python = options.python ?? process.env.MONTADOR_PYTHON ?? "python3";
  const script = path.join(options.montadorDir ?? path.join(process.cwd(), "montador"), "montar_auto.py");
  try {
    const { stdout } = await runProgramOutput(python, ["-B", script, "--escenas", file], { timeoutMs: 180_000 });
    const data = JSON.parse(stdout.trim().split("\n").at(-1) ?? "{}") as { ok?: boolean; duracion_s?: number; cortes_s?: number[] };
    if (data.ok && Array.isArray(data.cortes_s)) return mapFromCuts(data.cortes_s, data.duracion_s ?? durationS);
  } catch {
    // Sin el detector del montador: ffmpeg.
  }
  return ffmpegSceneMap(file, durationS);
}

async function ffmpegSceneMap(file: string, durationS: number): Promise<EditMap | null> {
  const ran = await runProgram("ffmpeg", ["-hide_banner", "-nostats", "-i", file, "-an", "-vf", `select='gt(scene,${SCENE_THRESHOLD})',showinfo`, "-f", "null", "-"], { timeoutMs: 120_000 });
  if (ran.code !== 0) return null;
  const cuts: number[] = [];
  for (const match of ran.stderr.matchAll(/pts_time:([0-9.]+)/g)) {
    const t = Number(match[1]);
    if (t > 0.3 && t < durationS - 0.3 && (!cuts.length || t - cuts[cuts.length - 1] >= 0.3)) cuts.push(t);
  }
  return mapFromCuts(cuts, durationS);
}

export function mapFromCuts(cuts: number[], durationS: number): EditMap {
  const bounds = [0, ...cuts, durationS];
  return {
    duracionS: round2(durationS),
    planos: bounds.slice(0, -1).map((a, i) => ({ n: i + 1, desdeS: round2(a), hastaS: round2(bounds[i + 1]) })),
  };
}

/** El mapa del último montaje entregado del vídeo (`null` si no hay o no se puede leer). */
export async function latestEditMap(videoId: number, store: ObjectStore | null, dir: string, options: { python?: string; montadorDir?: string } = {}): Promise<EditMap | null> {
  const [edit] = await getDb()
    .select({ storageKey: schema.edits.storageKey, data: schema.edits.data, durationMs: schema.edits.durationMs, selfCheck: schema.edits.selfCheck })
    .from(schema.edits)
    .where(eq(schema.edits.videoId, videoId))
    .orderBy(desc(schema.edits.version))
    .limit(1);
  if (!edit) return null;
  // Los montajes nuevos guardan las escenas reales del render (las del montador): esas mandan.
  const saved = (edit.selfCheck as { mapa?: EditMap } | null)?.mapa;
  if (saved && Array.isArray(saved.planos) && saved.planos.length) return saved;
  const file = path.join(dir, "montaje-anterior.mp4");
  try {
    if (edit.storageKey && store) await store.download(edit.storageKey, file);
    else if (edit.data) await fs.writeFile(file, Buffer.from(edit.data));
    else return null;
    return await sceneMap(file, edit.durationMs / 1000, options);
  } catch {
    return null;
  }
}

export interface OwnerCue {
  fase?: "problem" | "solution" | "other";
  motivo?: string;
  desde_s: number;
  texto: string;
  cta: boolean;
  /** Plano del montaje en el que empieza (1 = el primero; −1 = el último); `null`: su segundo. */
  plano?: number | null;
  /** En el CTA: el dueño dijo dónde va (si no, va en los 2 últimos planos). */
  posicionPedida?: boolean;
}

/** Lo que el montador dejó en `plan-aplicado.json` que hace falta para comprobar. */
export interface AppliedRender {
  duration_s?: number;
  escenas_s?: number[];
  textos?: { cues?: Array<{ start: number; end: number; text: string }> };
  audio?: { song_sha256?: string };
}

const norm = (s: string) => s.replace(/\|/g, " ").replace(/\s+/g, " ").trim().toLowerCase();

/** Dónde tenía que empezar un rótulo en ESTE render (por su plano en las escenas reales, o su segundo). */
export function expectedStart(cue: OwnerCue, escenas: number[], durationS: number): number {
  if (typeof cue.plano === "number" && cue.plano !== 0 && escenas.length) {
    const i = cue.plano > 0 ? cue.plano - 1 : escenas.length + cue.plano;
    // Un plano que este montaje no tiene (salió con menos planos): su segundo, nunca el primero o el último a la fuerza.
    if (i >= 0 && i < escenas.length) return escenas[i];
  }
  return Math.min(Math.max(cue.desde_s, 0), Math.max(0, durationS - 0.5));
}

/**
 * Comprueba en el render que cada rótulo pedido aparece, empieza donde se pidió (±0,15 s) y se ve al menos 0,5 s, y que
 * suena la canción elegida. Devuelve los problemas en frases cortas (vacío: todo como se pidió).
 */
export function checkOwnerCues(applied: AppliedRender, cues: OwnerCue[], selectedSongSha256: string | null): string[] {
  const problems: string[] = [];
  const rendered = applied.textos?.cues ?? [];
  const duration = applied.duration_s ?? 0;
  const escenas = applied.escenas_s ?? [];
  const used = new Set<number>();
  for (const cue of cues) {
    // El mismo texto puede salir más de una vez: cada pedido con su aparición, en orden.
    const index = rendered.findIndex((r, i) => !used.has(i) && norm(r.text) === norm(cue.texto));
    if (index >= 0) used.add(index);
    const shown = index >= 0 ? rendered[index] : undefined;
    const label = `«${cue.texto.replace(/\|/g, " ").slice(0, 60)}»`;
    if (!shown) {
      problems.push(`${label} no aparece en el vídeo montado`);
      continue;
    }
    const want = expectedStart(cue, escenas, duration);
    if (Math.abs(shown.start - want) > 0.15) problems.push(`${label} empieza en el ${shown.start.toFixed(2)} s y tenía que empezar en el ${want.toFixed(2)} s`);
    if (shown.end - shown.start < 0.5) problems.push(`${label} solo se ve ${(shown.end - shown.start).toFixed(2)} s`);
  }
  if (selectedSongSha256 && applied.audio?.song_sha256 !== selectedSongSha256) problems.push("la canción que suena no es la elegida");
  return problems;
}
