/**
 * Lo que se enseña mientras se rehace algo que pidió el dueño (rehacer una imagen, una toma o el clip y volver a
 * montar). Antes la fila seguía con «Rechazado» y el vídeo viejo, sin nada que dijera que se estaba haciendo
 * (Vídeo 75 del lote 62, 08/12/2026).
 */
export interface RedoProgress {
  /** Qué se rehace: «la imagen», «la imagen de la escena 2», «la toma 1», «el clip». */
  what: string;
  /** El paso de ahora, en palabras: «Generando el clip nuevo», «Volviendo a montar el vídeo»… */
  stepLabel: string;
  step: number;
  steps: number;
  /** El trabajo falló o está esperando algo: el paso no avanza solo. */
  stalled: boolean;
}

export interface RedoInput {
  kind: "frame" | "clip";
  sceneIndex?: number;
  clipIndices?: number[];
}

type Gen = { kind: string; status: string };

const FAILED = ["failed", "not_sent"];

const join = (items: string[]) => items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} y ${items.at(-1)}`;

function whatOf(redo: RedoInput): string {
  if (redo.kind === "frame") return redo.sceneIndex ? `la imagen de la escena ${redo.sceneIndex + 1}` : "la imagen";
  const shots = redo.clipIndices ?? [];
  if (!shots.length) return "el clip";
  return shots.length === 1 ? `la toma ${shots[0] + 1}` : `las tomas ${join(shots.map((i) => String(i + 1)))}`;
}

/** Las generaciones son solo las posteriores a la petición (`afterId`), en orden. */
export function redoProgress(redo: RedoInput | null | undefined, generations: Gen[], editStatus: string | null): RedoProgress | null {
  if (!redo) return null;
  const what = whatOf(redo);
  if (redo.kind === "frame") {
    const kind = redo.sceneIndex ? `frame:${redo.sceneIndex}` : "frame";
    const frame = generations.filter((g) => g.kind === kind).at(-1);
    if (!frame) return { what, stepLabel: "Preparando las referencias", step: 1, steps: 2, stalled: false };
    return { what, stepLabel: "Generando la imagen nueva", step: 2, steps: 2, stalled: FAILED.includes(frame.status) };
  }
  const indices = redo.clipIndices?.length ? redo.clipIndices : [0];
  const clipKind = (i: number) => (i ? `clip:${i}` : "clip");
  const upscaleKind = (i: number) => (i ? `upscale:${i}` : "upscale");
  const last = (kind: string) => generations.filter((g) => g.kind === kind).at(-1);
  const clips = indices.map((i) => last(clipKind(i)));
  if (clips.some((g) => !g || g.status !== "done")) {
    return { what, stepLabel: indices.length > 1 ? "Generando los clips nuevos" : "Generando el clip nuevo", step: 1, steps: 3, stalled: clips.some((g) => !!g && FAILED.includes(g.status)) };
  }
  const ups = indices.map((i) => last(upscaleKind(i)));
  if (ups.some((g) => !g || g.status !== "done")) {
    return { what, stepLabel: "Mejorando la calidad", step: 2, steps: 3, stalled: false };
  }
  return { what, stepLabel: "Volviendo a montar el vídeo", step: 3, steps: 3, stalled: editStatus === "fallido" };
}

/** «Corrigiendo la toma 1 · Generando el clip nuevo (1 de 3)». */
export function redoText(progress: RedoProgress): string {
  return `Corrigiendo ${progress.what} · ${progress.stepLabel} (${progress.step} de ${progress.steps})`;
}
