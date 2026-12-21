import { isSeedance } from "@/lib/clip-models";
import { porTomas } from "@/lib/video-por-tomas";
import { eq } from "drizzle-orm";
import { getDb, schema } from "@/db/client";

/**
 * El audio de los clips de Seedance en el montaje (orden de Emmanuel, 30/11/2026: «está generando todos los vídeos sin
 * audio… necesitan el puto audio para que tengan sentido; lo único que no se genera de audio en Higgsfield son las
 * traducciones»). `montador/audio_propio.py` pone el sonido del propio clip en sus tramos del vídeo montado:
 *
 * - Sin canción: lo sustituye (el audio de la referencia no casa con una escena que Seedance se inventa).
 * - Diálogo obligatorio: la voz se conserva y la canción va debajo.
 * - Con canción sin diálogo: va DEBAJO de la canción, 8 dB por debajo de su volumen en ese tramo (medido): la canción manda y la
 *   escena se oye (ruidos, reacciones).
 * - El clip que replica la referencia (gancho o clip entero) con el audio de la referencia sonando conserva ese audio: va
 *   sincronizado con la réplica (mismos tiempos). Genjutsu ya trae el audio original y no se toca.
 * - «Desde cero» tiene su propia mezcla de voces (`voces-desde-cero.ts`) y no pasa por aquí.
 */

export const SEEDANCE_MODEL = "seedance_2_5";

export interface ClipForAudio {
  role: string;
  jobId: string | null;
  path: string;
}

/** Los `jobId` de clips de este vídeo que generó Seedance (por el modelo de la petición). */
export async function seedanceJobIds(videoId: number, jobIds: string[]): Promise<Set<string>> {
  const ids = jobIds.filter(Boolean);
  if (!ids.length) return new Set();
  const rows = await getDb()
    .select({ jobId: schema.generationResults.jobId, request: schema.generations.request })
    .from(schema.generationResults)
    .innerJoin(schema.generations, eq(schema.generations.id, schema.generationResults.generationId))
    .where(eq(schema.generations.videoId, videoId));
  return seedanceJobsFromRequests(ids, rows);
}

/** La procedencia se conserva después de Topaz; las filas vienen filtradas por vídeo/propietario. */
export function seedanceJobsFromRequests(ids: string[], rows: Array<{ jobId: string; request: unknown }>): Set<string> {
  const requests = new Map(rows.map((r) => [r.jobId, r.request as { model?: string; medias?: Array<{ value: string }> } | null]));
  const hasOwnAudio = (jobId: string, visited = new Set<string>()): boolean => {
    if (visited.has(jobId)) return false;
    visited.add(jobId);
    const request = requests.get(jobId);
    return isSeedance(request?.model) || request?.model === "muse_video_2_0" || (request?.model === "topaz_video" && (request.medias ?? []).some((m) => hasOwnAudio(m.value, visited)));
  };
  return new Set(ids.filter((id) => hasOwnAudio(id)));
}

/** Qué clips llevan su propio audio y cómo, según lo que suena en el montaje. `null`: ninguno. */
export function ownAudioPlan(
  clips: ClipForAudio[],
  seedance: Set<string>,
  audio: { song: boolean; referenceAudio: boolean; kind: string; dialogueRequired?: boolean },
): { paths: string[]; mode: "sustituir" | "debajo" | "voz_arriba" } | null {
  if (porTomas(audio.kind)) return null;
  const paths = clips
    .filter((c) => audio.dialogueRequired || (c.jobId && seedance.has(c.jobId)))
    // La réplica de la referencia con su audio sonando: ese audio ya va con lo que se ve.
    .filter((c) => !(audio.referenceAudio && !audio.song && !audio.dialogueRequired && (c.role === "hook" || c.role === "clip")))
    .map((c) => c.path);
  return paths.length ? { paths: [...new Set(paths)], mode: audio.song ? audio.dialogueRequired ? "voz_arriba" : "debajo" : "sustituir" } : null;
}

/** Lo que responde `audio_propio.py`. */
export interface OwnAudioResult {
  ok: boolean;
  error?: string;
  cambiado?: boolean;
  problemas?: string[];
  tramos?: Array<{ clip: string; desde: number; hasta: number; puesto: boolean; motivo?: string; clip_db?: number | null; cancion_db?: number; ganancia_db?: number; salida_db?: number; pico?: number }>;
}

/** Una frase con lo que se hizo en cada tramo (para las notas). */
export function describeOwnAudio(r: OwnAudioResult, mode: "sustituir" | "debajo" | "voz_arriba"): string {
  const parts = (r.tramos ?? []).map((t) =>
    t.puesto
      ? `${t.desde}–${t.hasta} s: ${mode === "debajo" ? `bajo la canción (${t.ganancia_db} dB; canción ${t.cancion_db} dB, clip ${t.clip_db} dB)` : `sonido del clip (${t.clip_db} dB)`}, suena a ${t.salida_db} dB`
      : `${t.desde}–${t.hasta} s: se queda como estaba (${t.motivo ?? "?"})`,
  );
  return parts.join(" · ");
}

/** Los tramos del vídeo montado donde suena el audio propio de un clip (s): la comprobación del doblaje no los juzga. */
export function ownAudioWindows(r: OwnAudioResult | null): Array<[number, number]> {
  return (r?.tramos ?? []).filter((t) => t.puesto).map((t): [number, number] => [t.desde, t.hasta]);
}
