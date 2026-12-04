/** Planos del montaje, independientes de los resultados de generación aprobados. */
export interface AdaptationShot {
  kind: string;
  index: number;
  startMs: number;
  endMs: number;
}

export function adaptationShots(durationMs: number, cutsMs: number[]): AdaptationShot[] {
  if (!Number.isSafeInteger(durationMs) || durationMs <= 0) throw new Error("El montaje no tiene una duración válida.");
  const edges = [0, ...[...new Set(cutsMs.filter((ms) => Number.isSafeInteger(ms) && ms > 0 && ms < durationMs))].sort((a, b) => a - b), durationMs];
  return edges.slice(0, -1).map((startMs, index) => ({ kind: `shot:${index}`, index, startMs, endMs: edges[index + 1] }));
}

export function selectAdaptationShots(shots: AdaptationShot[], selected: unknown): AdaptationShot[] {
  if (selected === undefined) return shots;
  if (!Array.isArray(selected) || !selected.length || new Set(selected).size !== selected.length || !selected.every((id) => typeof id === "string" && shots.some((shot) => shot.kind === id))) {
    throw new Error("Conserva al menos un clip y elige solo clips del montaje de origen.");
  }
  return shots.filter((shot) => selected.includes(shot.kind));
}

/** Cortes en la nueva línea de tiempo, sin huecos de los planos excluidos. */
export function adaptationShotTimeline(shots: AdaptationShot[]) {
  let durationMs = 0;
  const cutsMs = shots.map((shot) => (durationMs += shot.endMs - shot.startMs)).slice(0, -1);
  return { durationMs, cutsMs };
}
