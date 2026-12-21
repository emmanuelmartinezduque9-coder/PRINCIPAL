/**
 * «Comprobación» (orden de Emmanuel, 29/11/2026): pruebas con datos, no palabras. Funciones puras: qué pidió, qué se
 * hizo de verdad (las generaciones que se pagaron) y, por orden de la tarjeta, si se cumplió con su evidencia. Nunca
 * hay ✅ sin evidencia: una duda de la visión o una comprobación de otro montaje cuentan como «sin comprobar».
 * Diseño: docs/comprobacion.md.
 */
import { lastOrFirstShots } from "@/server/videos/body-note-trims";

export type Verdict = "cumplida" | "incumplida" | "sin_comprobar";

export interface Evidence {
  /** `medida`: sale de las generaciones pagadas o de los cortes; `vision`: la comprobación del montaje con fotogramas. */
  kind: "medida" | "vision" | "ninguna";
  verdict: Verdict;
  text: string;
}

export interface CardOrder {
  id: number;
  text: string;
  phases: string[];
  verification: string;
}

export interface OrderCheck extends CardOrder {
  verdict: Verdict;
  evidence: Evidence[];
}

export interface GenerationRow {
  id: number;
  kind: string;
  round: number;
  status: string;
  creditsSpent: number | null;
  rejectReason: string | null;
  request: unknown;
  intentAt?: Date | string | null;
}

export interface ProducedClip {
  generationId: number;
  kind: string;
  model: string | null;
  modelLabel: string;
  /** Segundos: los de la petición (Seedance) o, en la réplica, el tramo de la referencia. */
  durationS: number | null;
  credits: number;
}

export interface Produced {
  /** El clip que replica la referencia (Genjutsu, Wan…), con el tramo que se mandó. */
  replica: (ProducedClip & { fromS: number; toS: number; whole: boolean; segmentS: number }) | null;
  /** Las tomas generadas aparte (`clip:N`), en orden. */
  shots: ProducedClip[];
  frames: { rounds: number; rejected: number; credits: number };
  upscales: { count: number; credits: number };
  /** Todo lo enviado, también las rondas rechazadas o fallidas. */
  totalCredits: number;
  /** Lo gastado en rondas que luego se rechazaron (por él o por el sistema). */
  rejectedCredits: number;
  rounds: Array<{ generationId: number; kind: string; round: number; status: string; model: string | null; credits: number; rejectReason: string | null }>;
}

const MODEL_LABEL: Record<string, string> = {
  hf_mult_motion_control: "Genjutsu Motion Transfer",
  hf_mult_replace_object: "Genjutsu Object Swap",
  wan3_0_prime: "Wan 3.0 Prime",
  happy_wan_prime: "Happy Wan Prime",
  muse_video_2_0: "Muse Video 2.0",
  seedance_2_6: "Seedance 2.6",
  seedance_2_5: "Seedance 2.5",
  nano_banana_3: "Nano Banana 3",
  nano_banana_2_1: "Nano Banana",
  topaz_video: "Topaz",
};
export const modelLabel = (model: string | null | undefined) => (model ? MODEL_LABEL[model] ?? model : "modelo desconocido");

/** Cómo nombra él cada modelo en la tarjeta (con sus faltas: «gentjutsu», «2.5»). */
const MODEL_MENTIONS: Array<{ model: string; re: RegExp }> = [
  { model: "hf_mult_motion_control", re: /gen[t]?jutsu(?![^.]*object swap)|motion[\s_-]*(transfer|control)|hf_mult_motion_control/i },
  { model: "hf_mult_replace_object", re: /object[\s_-]*swap|replace_object/i },
  { model: "happy_wan_prime", re: /happ?y[\s_-]*(wan|one)/i },
  { model: "muse_video_2_0", re: /muse[\s_-]*(video|v[ií]deo)|muse[\s_-]*2(?:[.,]0)?\b|muse_video_2_0/i },
  { model: "wan3_0_prime", re: /(?<!happ?y[\s_-]*)\bwan\b|wan3/i },
  { model: "seedance_2_6", re: /seedance[\s_-]*2[.,_]6\b/i },
  { model: "seedance_2_5", re: /seedance(?![\s_-]*2[.,_]6\b)|(?:modelo|con(?: el)?|en)\s+2[.,]5\b/i },
];

export function mentionedModels(text: string): string[] {
  return MODEL_MENTIONS.filter((m) => m.re.test(text)).map((m) => m.model);
}

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && v.trim() && Number.isFinite(Number(v)) ? Number(v) : null);
const fmt = (s: number) => s.toLocaleString("es-ES", { maximumFractionDigits: 1 });
const latestDone = (rows: GenerationRow[]) => [...rows].filter((r) => r.status === "done").sort((a, b) => b.round - a.round || b.id - a.id)[0] ?? null;

/** Lo que de verdad se generó y se pagó: el último resultado bueno de cada clip, con su modelo y su tramo. */
export function producedOf(video: { segmentDurationMs: number | null; historia?: boolean }, gens: GenerationRow[]): Produced {
  const request = (g: GenerationRow) => (g.request && typeof g.request === "object" ? (g.request as Record<string, unknown>) : {});
  const credits = (g: GenerationRow) => g.creditsSpent ?? 0;
  const segmentS = (video.segmentDurationMs ?? 0) / 1000;
  const main = latestDone(gens.filter((g) => g.kind === "clip"));
  let replica: Produced["replica"] = null;
  if (main && !video.historia) {
    const req = request(main);
    const prompt = typeof req.prompt === "string" ? req.prompt : "";
    // El prompt de la réplica dice el tramo que se manda («WHOLE reference (0 s to 13.1 s)», «from 0 s to 4.2 s»).
    const range = prompt.match(/\(?\s*(\d+(?:\.\d+)?)\s*s\s+to\s+(\d+(?:\.\d+)?)\s*s/i);
    const fromS = range ? Number(range[1]) : 0;
    const toS = range ? Number(range[2]) : segmentS;
    const model = typeof req.model === "string" ? req.model : null;
    replica = { generationId: main.id, kind: main.kind, model, modelLabel: modelLabel(model), durationS: toS - fromS, credits: credits(main), fromS, toS, segmentS, whole: segmentS > 0 && fromS <= 0.05 && toS >= segmentS - 0.25 };
  }
  const shotKinds = [...new Set(gens.filter((g) => /^clip:\d+$/.test(g.kind)).map((g) => g.kind))].sort((a, b) => Number(a.split(":")[1]) - Number(b.split(":")[1]));
  if (video.historia && main) shotKinds.unshift("clip");
  const shots = shotKinds.flatMap((kind) => {
    const g = latestDone(gens.filter((x) => x.kind === kind));
    if (!g) return [];
    const req = request(g);
    const model = typeof req.model === "string" ? req.model : null;
    return [{ generationId: g.id, kind, model, modelLabel: modelLabel(model), durationS: num(req.duration), credits: credits(g) }];
  });
  const frames = gens.filter((g) => /^frame(:\d+)?$/.test(g.kind) && g.status !== "not_sent");
  const ups = gens.filter((g) => /^upscale(:\d+)?$/.test(g.kind) && g.status !== "not_sent");
  const sent = gens.filter((g) => g.status !== "not_sent");
  return {
    replica,
    shots,
    frames: { rounds: frames.length, rejected: frames.filter((g) => g.rejectReason).length, credits: frames.reduce((s, g) => s + credits(g), 0) },
    upscales: { count: ups.length, credits: ups.reduce((s, g) => s + credits(g), 0) },
    totalCredits: sent.reduce((s, g) => s + credits(g), 0),
    rejectedCredits: sent.filter((g) => g.rejectReason).reduce((s, g) => s + credits(g), 0),
    rounds: sent.map((g) => ({ generationId: g.id, kind: g.kind, round: g.round, status: g.status, model: typeof request(g).model === "string" ? (request(g).model as string) : null, credits: credits(g), rejectReason: g.rejectReason })),
  };
}

/**
 * Lo que se puede medir sin visión: el modelo de cada clip pagado y el tramo replicado. Devuelve `null` si la orden no
 * nombra un modelo o aún no hay clips. Caso real: vídeo 144 del lote 17 («los dos primeros clips con Genjutsu, el resto
 * con 2.5») se replicó entero con Genjutsu y no hubo ningún clip de Seedance.
 */
export function measuredEvidence(order: CardOrder, produced: Produced, boundariesS: number[]): Evidence | null {
  const models = mentionedModels(order.text);
  if (!models.length) return null;
  const clips = [...(produced.replica ? [produced.replica] : []), ...produced.shots];
  if (!clips.length) return null;
  const used = (model: string) => clips.filter((c) => c.model === model);
  const summary = clips.map((c) => `${c.modelLabel}${c === produced.replica && produced.replica ? ` (réplica ${fmt(produced.replica.fromS)}–${fmt(produced.replica.toS)} s${produced.replica.whole ? ", la referencia entera" : ""})` : c.durationS ? ` (${fmt(c.durationS)} s)` : ""}`).join(", ");
  const missing = models.filter((m) => used(m).length === 0);
  if (missing.length) {
    return { kind: "medida", verdict: "incumplida", text: `Medido en lo generado: ${summary}. No hay ningún clip con ${missing.map(modelLabel).join(" ni ")}.` };
  }
  const replica = produced.replica;
  const range = lastOrFirstShots(order.text, boundariesS);
  if (range && replica && replica.model && models.includes(replica.model)) {
    const tol = 0.35;
    if (replica.toS > range.toS + tol || replica.fromS < range.fromS - tol) {
      return { kind: "medida", verdict: "incumplida", text: `Medido: se replicó ${fmt(replica.fromS)}–${fmt(replica.toS)} s${replica.whole ? " (la referencia entera)" : ""} con ${replica.modelLabel}; la orden pide solo ${fmt(range.fromS)}–${fmt(range.toS)} s.` };
    }
    return { kind: "medida", verdict: "cumplida", text: `Medido: se replicó ${fmt(replica.fromS)}–${fmt(replica.toS)} s con ${replica.modelLabel}, como pide la orden (${fmt(range.fromS)}–${fmt(range.toS)} s).` };
  }
  return { kind: "medida", verdict: "cumplida", text: `Medido en lo generado: ${models.map((m) => `${modelLabel(m)} en ${used(m).length} ${used(m).length === 1 ? "clip" : "clips"}`).join("; ")}. Todo: ${summary}.` };
}

/** Frases con las que la visión admite que no pudo comprobarlo (entonces no es ✅). */
const DOUBT = /no se (?:puede|pudo|ha podido) (?:comprobar|verificar|afirmar|contrastar|confirmar|saber)|no (?:permite|deja) (?:comprobar|verificar)|no se aprecia|no es posible (?:comprobar|verificar)|certeza|concluyente|no est[aá] en la hoja|no se ve (?:claramente|con claridad)|solo se ve|no el audio|no se oye|no hay audio|imposible (?:de )?(?:comprobar|verificar)|dudos|parece|aparente/i;

export function visionEvidence(check: { fulfilled: boolean; evidence: string }, stale?: { runId: number }): Evidence {
  if (stale) return { kind: "vision", verdict: "sin_comprobar", text: `Solo hay una comprobación de un montaje anterior (#${stale.runId}), no del entregado: ${check.fulfilled ? "cumplida" : "incumplida"} — ${check.evidence}` };
  if (!check.fulfilled) return { kind: "vision", verdict: "incumplida", text: check.evidence };
  return { kind: "vision", verdict: DOUBT.test(check.evidence) ? "sin_comprobar" : "cumplida", text: check.evidence };
}

/** La peor manda: un ❌ medido no lo tapa un ✅ de la visión; sin evidencia cumplida, «sin comprobar». */
export function combine(evidence: Evidence[]): Verdict {
  if (evidence.some((e) => e.verdict === "incumplida")) return "incumplida";
  if (evidence.some((e) => e.verdict === "cumplida")) return "cumplida";
  return "sin_comprobar";
}

/** «Plan tarjeta #3: incumplida: …» de las notas del montaje (montajes cuya comprobación no quedó guardada como paso). */
export function checksFromNotes(notes: string[] | null | undefined): Array<{ id: number; fulfilled: boolean; evidence: string }> {
  return (notes ?? []).flatMap((n) => {
    const m = n.match(/^Plan tarjeta #(\d+): (cumplida|incumplida): ([\s\S]*)$/);
    return m ? [{ id: Number(m[1]), fulfilled: m[2] === "cumplida", evidence: m[3] }] : [];
  });
}

export function checkOrders(
  orders: CardOrder[],
  produced: Produced,
  boundariesS: number[],
  vision: { checks: Array<{ id: number; fulfilled: boolean; evidence: string }>; staleRunId?: number } | null,
): OrderCheck[] {
  return orders.map((order) => {
    const evidence: Evidence[] = [];
    const measured = measuredEvidence(order, produced, boundariesS);
    if (measured) evidence.push(measured);
    const seen = vision?.checks.find((c) => c.id === order.id);
    if (seen) evidence.push(visionEvidence(seen, vision?.staleRunId ? { runId: vision.staleRunId } : undefined));
    if (!evidence.length) evidence.push({ kind: "ninguna", verdict: "sin_comprobar", text: "No comprobado: no hay medida ni comprobación del montaje entregado para esta orden." });
    return { ...order, verdict: combine(evidence), evidence };
  });
}

/** Una ronda rechazada que no cuenta (el sistema la invalidó por error, p. ej. el falso cambio del plan del lote 17). */
export const notCounted = (reason: string | null) => !!reason && /\(no cuenta\)/.test(reason);

/** Primera ronda de un tipo sin rechazo (ni suyo ni del sistema), sin contar las invalidadas por error. */
export function firstTime(gens: GenerationRow[], kind: "frame" | "clip"): boolean | null {
  const rows = gens.filter((g) => g.kind === kind && g.status !== "not_sent" && !notCounted(g.rejectReason)).sort((a, b) => a.round - b.round || a.id - b.id);
  if (!rows.length) return null;
  return rows.length === 1 && !rows[0].rejectReason && rows[0].status === "done";
}

/** Semana ISO («2026-S48»). */
export function isoWeek(date: Date): string {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const day = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - day);
  const start = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((d.getTime() - start.getTime()) / 86400000 + 1) / 7);
  return `${d.getUTCFullYear()}-S${String(week).padStart(2, "0")}`;
}

/** Sube, baja o igual frente al anterior; `higherIsBetter` decide el color. */
export function trend(current: number | null, previous: number | null, higherIsBetter = true): "mejor" | "peor" | "igual" | null {
  if (current === null || previous === null) return null;
  if (Math.abs(current - previous) < 1e-9) return "igual";
  return (current > previous) === higherIsBetter ? "mejor" : "peor";
}

/** Paso al que pertenece un cambio publicado, por el comienzo de su título («Montaje: …», «Imagen inicial: …»). */
export function changeStage(title: string): "imagen" | "clip" | "montaje" {
  const t = title.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
  if (/^(imagen|frame|pinterest|avatar)/.test(t)) return "imagen";
  if (/^(clip|genjutsu|seedance|wan|tomas?|replica)/.test(t)) return "clip";
  return "montaje";
}

/** Archivos de un cambio que lo fijan: pruebas y casos del banco. */
export function provingFiles(files: string[]): string[] {
  return files.filter((f) => /^tests\/.+\.test\.tsx?$/.test(f) || /^casos-aprobados\/.+\.json$/.test(f) || /^montador\/test_.+\.py$/.test(f));
}

// ───────────────────────── Correcciones del dueño ─────────────────────────

/**
 * Motivos de rechazo o de cambio que NO escribió el dueño aunque no lleven «Corrección automática:» (casos reales de
 * los lotes 15 y 17, 29/11/2026): repeticiones lanzadas por un chat, bloqueos de Higgsfield, el plan de la tarjeta,
 * lo que «no cuenta» y los arreglos del montaje que pide la comprobación.
 */
const SYSTEM_REASONS = [
  /^Corrección automática:(?! del dueño:)/,
  /^Plan de la tarjeta:/,
  /^Rehacer (con las mismas indicaciones|tras )/,
  /^Higgsfield bloqueó/,
  /^Corrige solo montaje:/,
  /\(no cuenta\)/,
];

/** `true` si el texto es una corrección escrita por el dueño (o dictada por él), no por el sistema. */
export function isOwnerText(text: string | null | undefined): boolean {
  const t = (text ?? "").replace(/^Cambio pedido en el montaje:\s*/, "").trim();
  return t.length > 0 && !SYSTEM_REASONS.some((re) => re.test(t));
}

/** Un fragmento del prompt alrededor de `needle` (para enseñar dónde se aplicó), o `null` si no está. */
export function promptSnippet(prompt: string | null | undefined, needle: string, around = 90): string | null {
  if (!prompt || !needle.trim()) return null;
  const at = prompt.indexOf(needle.trim());
  if (at < 0) return null;
  const start = Math.max(0, at - around);
  const end = Math.min(prompt.length, at + needle.trim().length + around);
  return `${start > 0 ? "…" : ""}${prompt.slice(start, end).replace(/\s+/g, " ").trim()}${end < prompt.length ? "…" : ""}`;
}
