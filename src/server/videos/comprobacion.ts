import { and, asc, desc, eq, inArray, or } from "drizzle-orm";
import { MUSE_VIDEO, resolveVideoClipModel } from "@/lib/clip-models";
import type { ShotPlace } from "./tomas";
import { doneStepResults } from "@/jobs/steps";
import { getDb, schema } from "@/db/client";
import { assignedProductIds } from "@/server/access";
import type { AuthUser } from "@/server/auth";
import { HttpError } from "@/server/http";
import { productNamesByIds } from "@/server/products";
import { cardPlanOf, sameCardPlan, type CardPlan } from "@/server/videos/card-plan";
import {
  changeStage, checkOrders, checksFromNotes, firstTime, isOwnerText, isoWeek, notCounted, producedOf, promptSnippet, provingFiles, trend,
  type GenerationRow, type OrderCheck, type Produced,
} from "@/lib/comprobacion";
import { learningOf } from "@/server/videos/aprendizaje/correccion";

/**
 * «Comprobación» (orden de Emmanuel, 29/11/2026): todo sale de la base de datos, nunca de lo que diga un chat.
 * Solo lee; no genera ni gasta nada. Diseño: docs/comprobacion.md.
 */

type VideoRow = typeof schema.videos.$inferSelect;

async function visibleVideos(viewer: AuthUser, where?: ReturnType<typeof eq>) {
  const db = getDb();
  const assigned = viewer.role === "dueno" ? [] : await assignedProductIds(viewer.id);
  const scope = viewer.role === "dueno" ? undefined : or(eq(schema.videos.createdBy, viewer.id), assigned.length ? inArray(schema.videos.productId, assigned) : undefined);
  return db.select().from(schema.videos).where(and(scope, where)).orderBy(asc(schema.videos.id));
}

const boundariesOf = (v: Pick<VideoRow, "cutsMs" | "segmentDurationMs">) => {
  const seg = v.segmentDurationMs ?? 0;
  return [0, ...(v.cutsMs ?? []).filter((c) => c > 0 && c < seg), seg].map((ms) => ms / 1000);
};

interface Loaded {
  videos: VideoRow[];
  gens: Map<number, GenerationRow[]>;
  analyses: Map<number, typeof schema.videoAnalyses.$inferSelect>;
  runs: Map<number, Array<typeof schema.editRuns.$inferSelect>>;
  steps: Map<number, Array<{ id: number; fulfilled: boolean; evidence: string }>>;
}

/** Todo lo necesario para comprobar varios vídeos en pocas consultas. */
async function load(videos: VideoRow[]): Promise<Loaded> {
  const db = getDb();
  const ids = videos.map((v) => v.id);
  const out: Loaded = { videos, gens: new Map(), analyses: new Map(), runs: new Map(), steps: new Map() };
  if (!ids.length) return out;
  const gens = await db.select({ id: schema.generations.id, videoId: schema.generations.videoId, kind: schema.generations.kind, round: schema.generations.round, status: schema.generations.status, creditsSpent: schema.generations.creditsSpent, rejectReason: schema.generations.rejectReason, request: schema.generations.request, intentAt: schema.generations.intentAt })
    .from(schema.generations).where(inArray(schema.generations.videoId, ids)).orderBy(asc(schema.generations.id));
  for (const g of gens) out.gens.set(g.videoId, [...(out.gens.get(g.videoId) ?? []), g]);
  const analyses = await db.select().from(schema.videoAnalyses).where(and(inArray(schema.videoAnalyses.videoId, ids), eq(schema.videoAnalyses.status, "done"))).orderBy(asc(schema.videoAnalyses.version));
  for (const a of analyses) out.analyses.set(a.videoId, a);
  const runs = await db.select().from(schema.editRuns).where(inArray(schema.editRuns.videoId, ids)).orderBy(asc(schema.editRuns.id));
  for (const r of runs) out.runs.set(r.videoId, [...(out.runs.get(r.videoId) ?? []), r]);
  const runIds = runs.map((r) => r.id);
  if (runIds.length) {
    const rows = await doneStepResults("video.tarjeta.comprobacion:");
    for (const row of rows) {
      const runId = Number(row.key.split(":")[1]);
      const orders = (row.result as { orders?: Array<{ id: number; fulfilled: boolean; evidence: string }> } | null)?.orders;
      if (runIds.includes(runId) && Array.isArray(orders)) out.steps.set(runId, orders);
    }
  }
  return out;
}

export interface VideoCheck {
  video: { id: number; title: string; productId: number; productName: string; batchId: number | null; kind: string; clipModel: string | null; editStatus: string | null; editReview: string | null; createdAt: Date };
  /** Lo que escribió él, tal cual. */
  asked: { note: string | null; adaptation: string | null; answers: Array<{ question: string; answer: string }>; productNotes: string | null };
  /** Las órdenes en que se entendió (el plan de la tarjeta), cada una con su veredicto y su evidencia. */
  orders: OrderCheck[];
  planSource: "montaje" | "desglose" | null;
  produced: Produced;
  edit: { runId: number; status: string; finishedAt: Date | null; checked: "si" | "no_se_pudo" | "anterior" | "no"; note: string | null } | null;
  summary: { cumplidas: number; incumplidas: number; sinComprobar: number };
}

function checkOne(v: VideoRow, data: Loaded, productName: string, productNotes: string | null): VideoCheck {
  const gens = data.gens.get(v.id) ?? [];
  const analysis = data.analyses.get(v.id);
  const runs = data.runs.get(v.id) ?? [];
  const delivered = [...runs].reverse().find((r) => r.status === "done") ?? null;
  const tomas = (analysis?.result as { places?: ShotPlace[] } | null)?.places;
  const historia = v.kind === "desde_cero" && resolveVideoClipModel(v) === MUSE_VIDEO && tomas?.[0]?.historia;
  const tramos = (delivered?.spec as { historia?: { tramos: { hastaS: number }[] } } | null)?.historia?.tramos;
  const limites = historia ? [0, ...(tramos?.map(t => t.hastaS) ?? tomas!.map(t => t.endS))] : boundariesOf(v);
  const produced = producedOf({ segmentDurationMs: v.segmentDurationMs, historia }, gens);
  const analysisPlan = cardPlanOf(analysis?.result);
  const runPlan = delivered ? cardPlanOf(delivered.spec) : undefined;
  const plan: CardPlan | undefined = analysisPlan ?? runPlan;
  const planSource = analysisPlan ? "desglose" : runPlan ? "montaje" : null;

  let vision: Parameters<typeof checkOrders>[3] = null;
  let edit: VideoCheck["edit"] = null;
  if (delivered) {
    const mine = data.steps.get(delivered.id) ?? checksFromNotes(delivered.notes);
    const failedNote = (delivered.notes ?? []).find((n) => n.startsWith("Plan tarjeta: no se pudo comprobar"));
    // La comprobación vale solo si se hizo con este mismo plan; con otro, sus números no son estas órdenes.
    const samePlan = !runPlan || !analysisPlan || sameCardPlan(runPlan, analysisPlan);
    if (mine.length && samePlan) {
      vision = { checks: mine };
      edit = { runId: delivered.id, status: delivered.status, finishedAt: delivered.finishedAt, checked: "si", note: null };
    } else {
      const older = [...runs].reverse().find((r) => r.id !== delivered.id && ((data.steps.get(r.id) ?? checksFromNotes(r.notes)).length > 0));
      if (older && samePlan) vision = { checks: data.steps.get(older.id) ?? checksFromNotes(older.notes), staleRunId: older.id };
      edit = { runId: delivered.id, status: delivered.status, finishedAt: delivered.finishedAt, checked: failedNote ? "no_se_pudo" : older ? "anterior" : "no", note: failedNote ?? (!samePlan ? "El montaje se comprobó con otro plan de la tarjeta." : null) };
    }
  } else if (runs.length) {
    const last = runs[runs.length - 1];
    edit = { runId: last.id, status: last.status, finishedAt: last.finishedAt, checked: "no", note: "Aún no hay un montaje terminado." };
  }

  const orders = checkOrders(plan?.orders ?? [], produced, limites, vision);
  return {
    video: { id: v.id, title: v.title, productId: v.productId, productName, batchId: v.batchId, kind: v.kind, clipModel: v.clipModel, editStatus: v.editStatus, editReview: v.editReview, createdAt: v.createdAt },
    asked: { note: v.note, adaptation: v.adaptation, answers: v.ownerAnswers.map(({ question, answer }) => ({ question, answer })), productNotes },
    orders, planSource, produced, edit,
    summary: {
      cumplidas: orders.filter((o) => o.verdict === "cumplida").length,
      incumplidas: orders.filter((o) => o.verdict === "incumplida").length,
      sinComprobar: orders.filter((o) => o.verdict === "sin_comprobar").length,
    },
  };
}

async function productNotesOf(videos: VideoRow[]): Promise<Map<string, string>> {
  const batchIds = [...new Set(videos.flatMap((v) => (v.batchId ? [v.batchId] : [])))];
  if (!batchIds.length) return new Map();
  const rows = await getDb().select({ batchId: schema.batchProducts.batchId, productId: schema.batchProducts.productId, notes: schema.batchProducts.notes }).from(schema.batchProducts).where(inArray(schema.batchProducts.batchId, batchIds));
  return new Map(rows.flatMap((r) => (r.notes ? [[`${r.batchId}:${r.productId}`, r.notes] as const] : [])));
}

export async function videoChecks(viewer: AuthUser, filter: { videoId?: number; batchId?: number }): Promise<VideoCheck[]> {
  const where = filter.videoId ? eq(schema.videos.id, filter.videoId) : filter.batchId ? eq(schema.videos.batchId, filter.batchId) : undefined;
  if (!where) throw new HttpError(400, "Falta el vídeo o el lote.");
  const videos = await visibleVideos(viewer, where);
  if (filter.videoId && !videos.length) throw new HttpError(404, "No existe ese vídeo.");
  const data = await load(videos);
  const names = await productNamesByIds([...new Set(videos.map((v) => v.productId))]);
  const notes = await productNotesOf(videos);
  return videos.map((v) => checkOne(v, data, names.get(v.productId) ?? `Producto ${v.productId}`, notes.get(`${v.batchId}:${v.productId}`) ?? null));
}

// ───────────────────────── Indicadores por semana y producto ─────────────────────────

export interface Indicator {
  week: string;
  productId: number | null;
  productName: string;
  videos: number;
  finished: number;
  unfinished: number;
  orders: { total: number; cumplidas: number; incumplidas: number; sinComprobar: number; pct: number | null };
  frameFirst: { n: number; ok: number; pct: number | null };
  clipFirst: { n: number; ok: number; pct: number | null };
  creditsPerFinished: number | null;
  /** Rondas de corrección suyas (rechazos con motivo, cambios pedidos y montajes rechazados) por vídeo. */
  corrections: { total: number; perVideo: number | null };
  examples: { withN: number; withOk: number; withPct: number | null; withoutN: number; withoutOk: number; withoutPct: number | null };
  trend: { orders: ReturnType<typeof trend>; frame: ReturnType<typeof trend>; clip: ReturnType<typeof trend>; credits: ReturnType<typeof trend>; unfinished: ReturnType<typeof trend>; corrections: ReturnType<typeof trend> };
}

const ratio = (ok: number, n: number) => (n ? ok / n : null);

export function indicatorsOf(checks: Array<{ check: VideoCheck; gens: GenerationRow[]; withExamples: boolean | null; corrections?: number }>, names: Map<number, string>): Indicator[] {
  const groups = new Map<string, typeof checks>();
  for (const row of checks) {
    const week = isoWeek(row.check.video.createdAt);
    for (const key of [`${week}|*`, `${week}|${row.check.video.productId}`]) groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  const rows: Indicator[] = [...groups.entries()].map(([key, group]) => {
    const [week, product] = key.split("|");
    const productId = product === "*" ? null : Number(product);
    const finished = group.filter((g) => g.check.video.editStatus === "hecho");
    const ord = group.flatMap((g) => g.check.orders);
    const cumplidas = ord.filter((o) => o.verdict === "cumplida").length;
    const incumplidas = ord.filter((o) => o.verdict === "incumplida").length;
    const frames = group.map((g) => firstTime(g.gens, "frame")).filter((x): x is boolean => x !== null);
    const clips = group.map((g) => firstTime(g.gens, "clip")).filter((x): x is boolean => x !== null);
    const firstPass = (g: (typeof group)[number]) => firstTime(g.gens, "frame") === true && firstTime(g.gens, "clip") === true;
    const withEx = group.filter((g) => g.withExamples === true && firstTime(g.gens, "clip") !== null);
    const withoutEx = group.filter((g) => g.withExamples === false && firstTime(g.gens, "clip") !== null);
    const credits = finished.reduce((s, g) => s + g.check.produced.totalCredits, 0);
    const corrections = group.reduce((s, g) => s + (g.corrections ?? 0), 0);
    return {
      week, productId, productName: productId === null ? "Todos los productos" : names.get(productId) ?? `Producto ${productId}`,
      videos: group.length, finished: finished.length, unfinished: group.length - finished.length,
      orders: { total: ord.length, cumplidas, incumplidas, sinComprobar: ord.length - cumplidas - incumplidas, pct: ratio(cumplidas, ord.length) },
      frameFirst: { n: frames.length, ok: frames.filter(Boolean).length, pct: ratio(frames.filter(Boolean).length, frames.length) },
      clipFirst: { n: clips.length, ok: clips.filter(Boolean).length, pct: ratio(clips.filter(Boolean).length, clips.length) },
      creditsPerFinished: finished.length ? credits / finished.length : null,
      corrections: { total: corrections, perVideo: group.length ? corrections / group.length : null },
      examples: {
        withN: withEx.length, withOk: withEx.filter(firstPass).length, withPct: ratio(withEx.filter(firstPass).length, withEx.length),
        withoutN: withoutEx.length, withoutOk: withoutEx.filter(firstPass).length, withoutPct: ratio(withoutEx.filter(firstPass).length, withoutEx.length),
      },
      trend: { orders: null, frame: null, clip: null, credits: null, unfinished: null, corrections: null },
    };
  });
  rows.sort((a, b) => (a.productId === null ? -1 : 0) - (b.productId === null ? -1 : 0) || a.productName.localeCompare(b.productName) || a.week.localeCompare(b.week));
  // Tendencia: frente a la semana anterior con datos del mismo producto (o de todos).
  for (const [i, row] of rows.entries()) {
    const prev = rows.slice(0, i).reverse().find((r) => r.productId === row.productId);
    if (!prev) continue;
    row.trend = {
      orders: trend(row.orders.pct, prev.orders.pct),
      frame: trend(row.frameFirst.pct, prev.frameFirst.pct),
      clip: trend(row.clipFirst.pct, prev.clipFirst.pct),
      credits: trend(row.creditsPerFinished, prev.creditsPerFinished, false),
      unfinished: trend(row.videos ? row.unfinished / row.videos : null, prev.videos ? prev.unfinished / prev.videos : null, false),
      corrections: trend(row.corrections.perVideo, prev.corrections.perVideo, false),
    };
  }
  return rows;
}

export async function indicators(viewer: AuthUser): Promise<Indicator[]> {
  const videos = (await visibleVideos(viewer)).filter((v) => !v.autoSkipped);
  const data = await load(videos);
  const names = await productNamesByIds([...new Set(videos.map((v) => v.productId))]);
  // Sus rondas de corrección por vídeo: solo las suyas (no las del sistema ni las de los chats).
  const signals = videos.length ? await getDb().select({ videoId: schema.learningSignals.videoId, text: schema.learningSignals.text })
    .from(schema.learningSignals)
    .where(and(inArray(schema.learningSignals.kind, ["rechazado", "cambio_pedido", "montaje_rechazado"]), inArray(schema.learningSignals.videoId, videos.map((v) => v.id)))) : [];
  const corrections = new Map<number, number>();
  for (const s of signals) if (s.videoId !== null && isOwnerText(s.text) && !notCounted(s.text)) corrections.set(s.videoId, (corrections.get(s.videoId) ?? 0) + 1);
  const checks = videos.map((v) => ({
    corrections: corrections.get(v.id) ?? 0,
    check: checkOne(v, data, names.get(v.productId) ?? "", null),
    gens: data.gens.get(v.id) ?? [],
    withExamples: data.analyses.get(v.id) ? (data.analyses.get(v.id)!.exampleIds.length > 0) : null,
  }));
  return indicatorsOf(checks, names);
}

// ───────────────────────── Cambios aplicados ─────────────────────────

export const GITHUB_REPO = process.env.GITHUB_REPO ?? "emmanuelmartinezduque9-coder/PRINCIPAL";

export interface CodeChange { sha: string; title: string; date: string; pr: number | null; files: string[] }
const changeCache = new Map<string, CodeChange>();
let listCache: { at: number; shas: string[] } | null = null;

/** Los últimos cambios de `main` (repositorio público): la lista cada 10 minutos, cada cambio una sola vez. */
export async function recentChanges(fetcher: typeof fetch = fetch, limit = 20): Promise<{ changes: CodeChange[]; error: string | null }> {
  const headers = { accept: "application/vnd.github+json", "user-agent": "principal-comprobacion" };
  let error: string | null = null;
  try {
    if (!listCache || Date.now() - listCache.at > 10 * 60_000) {
      const res = await fetcher(`https://api.github.com/repos/${GITHUB_REPO}/commits?sha=main&per_page=${limit}`, { headers });
      if (!res.ok) throw new Error(`GitHub respondió ${res.status}`);
      const list = (await res.json()) as Array<{ sha: string }>;
      listCache = { at: Date.now(), shas: list.map((c) => c.sha) };
    }
    for (const sha of listCache.shas) {
      if (changeCache.has(sha)) continue;
      const res = await fetcher(`https://api.github.com/repos/${GITHUB_REPO}/commits/${sha}`, { headers });
      if (!res.ok) throw new Error(`GitHub respondió ${res.status}`);
      const c = (await res.json()) as { sha: string; commit: { message: string; committer?: { date?: string }; author?: { date?: string } }; files?: Array<{ filename: string }> };
      const title = c.commit.message.split("\n")[0];
      changeCache.set(sha, { sha, title: title.replace(/\s*\(#\d+\)\s*$/, ""), pr: Number(title.match(/\(#(\d+)\)\s*$/)?.[1]) || null, date: c.commit.committer?.date ?? c.commit.author?.date ?? "", files: (c.files ?? []).map((f) => f.filename) });
    }
  } catch (e) {
    error = `No se pudo leer la lista de cambios de GitHub (${e instanceof Error ? e.message : String(e)}).`;
  }
  const changes = (listCache?.shas ?? []).flatMap((sha) => (changeCache.has(sha) ? [changeCache.get(sha)!] : []));
  return { changes, error };
}

export function resetChangeCache() {
  changeCache.clear();
  listCache = null;
}

export interface AppliedChange extends CodeChange {
  stage: "imagen" | "clip" | "montaje";
  proofs: string[];
  confirmedBy: { videoId: number; productId: number; title: string; at: Date } | null;
  /** Vídeos con ese paso hecho después del cambio que aún no ha aprobado él. */
  pending: Array<{ videoId: number; productId: number; title: string }>;
}

export async function appliedChanges(viewer: AuthUser, fetcher: typeof fetch = fetch): Promise<{ changes: AppliedChange[]; error: string | null }> {
  const { changes, error } = await recentChanges(fetcher);
  const db = getDb();
  const videos = await visibleVideos(viewer);
  const ids = videos.map((v) => v.id);
  const byId = new Map(videos.map((v) => [v.id, v]));
  const gens = ids.length ? await db.select({ id: schema.generations.id, videoId: schema.generations.videoId, kind: schema.generations.kind, intentAt: schema.generations.intentAt, status: schema.generations.status }).from(schema.generations).where(inArray(schema.generations.videoId, ids)) : [];
  const results = ids.length ? await db.select({ id: schema.generationResults.id, generationId: schema.generationResults.generationId }).from(schema.generationResults).where(inArray(schema.generationResults.generationId, gens.map((g) => g.id).concat(-1))) : [];
  const runs = ids.length ? await db.select({ id: schema.editRuns.id, videoId: schema.editRuns.videoId, createdAt: schema.editRuns.createdAt, status: schema.editRuns.status, finishedAt: schema.editRuns.finishedAt }).from(schema.editRuns).where(inArray(schema.editRuns.videoId, ids)) : [];
  const genOf = new Map(results.map((r) => [r.id, gens.find((g) => g.id === r.generationId)]));
  // Aprobaciones suyas: la imagen o el clip aprobados (y cuándo se generaron) y los montajes que aprobó.
  const approved = { imagen: [] as Array<{ videoId: number; at: Date }>, clip: [] as Array<{ videoId: number; at: Date }>, montaje: [] as Array<{ videoId: number; at: Date }> };
  for (const v of videos) {
    const frame = v.approvedFrameResultId ? genOf.get(v.approvedFrameResultId) : undefined;
    if (frame) approved.imagen.push({ videoId: v.id, at: frame.intentAt });
    const clip = v.approvedClipResultId ? genOf.get(v.approvedClipResultId) : undefined;
    if (clip) approved.clip.push({ videoId: v.id, at: clip.intentAt });
    const lastRun = runs.filter((r) => r.videoId === v.id && r.status === "done").sort((a, b) => b.id - a.id)[0];
    if (lastRun && v.editReview === "aprobado") approved.montaje.push({ videoId: v.id, at: lastRun.createdAt });
  }
  const made = {
    imagen: gens.filter((g) => /^frame/.test(g.kind) && g.status === "done").map((g) => ({ videoId: g.videoId, at: g.intentAt })),
    clip: gens.filter((g) => /^clip/.test(g.kind) && g.status === "done").map((g) => ({ videoId: g.videoId, at: g.intentAt })),
    montaje: runs.filter((r) => r.status === "done").map((r) => ({ videoId: r.videoId, at: r.createdAt })),
  };
  const ref = (videoId: number) => ({ videoId, productId: byId.get(videoId)!.productId, title: byId.get(videoId)!.title });
  return {
    error,
    changes: changes.map((c) => {
      const stage = changeStage(c.title);
      const since = new Date(c.date);
      const ok = approved[stage].filter((a) => a.at > since).sort((a, b) => a.at.getTime() - b.at.getTime())[0];
      const after = [...new Set(made[stage].filter((m) => m.at > since).map((m) => m.videoId))].filter((id) => !approved[stage].some((a) => a.videoId === id && a.at > since));
      return { ...c, stage, proofs: provingFiles(c.files), confirmedBy: ok ? { ...ref(ok.videoId), at: ok.at } : null, pending: after.slice(0, 12).map(ref) };
    }),
  };
}

// ───────────────────────── Sus rechazos y dónde se aplicaron ─────────────────────────

export interface PromptUse {
  videoId: number;
  productId: number;
  title: string;
  /** Dónde: un intento de imagen o de clip (con su ronda) o un montaje. */
  where: string;
  /** El trozo del prompt o de la nota del montaje que lo lleva; `null` si no se guardó el texto. */
  snippet: string | null;
  outcome: "aprobado" | "corregido" | null;
}

export interface RejectionUse {
  signalId: number;
  videoId: number | null;
  productId: number | null;
  stage: string;
  /** Lo que escribió, tal cual. */
  reason: string;
  at: Date;
  /** En qué quedó convertida (al momento, `aprendizaje/correccion.ts`, o en el destilado del lote). */
  conversion: { estado: "preferencia" | "refuerzo" | "solo_este_video" | "descartada" | "pendiente"; motivo: string };
  /** La preferencia en que quedó, con su peso; él la puede desactivar. */
  preference: { id: number; directive: string; directiveEn: string; stages: string[]; status: string; retiredBy: string | null; weight: number; supports: number } | null;
  /** Los intentos siguientes del MISMO vídeo que la llevaron (acumulada con las demás). */
  sameVideo: PromptUse[];
  /** Vídeos posteriores que la recibieron: como ejemplo «evitar» en el desglose o por una preferencia aprendida de ella. */
  appliedIn: Array<{ videoId: number; productId: number; title: string; how: "ejemplo" | "preferencia"; outcome: "aprobado" | "corregido" | null; directive?: string; snippet?: string | null; where?: string }>;
  /** Si quien mira puede desactivar lo aprendido (solo el dueño). */
  canEdit: boolean;
}

const promptOf = (request: unknown) => ((request as { prompt?: unknown } | null)?.prompt as string | undefined) ?? null;

export async function rejectionUses(viewer: AuthUser): Promise<RejectionUse[]> {
  const db = getDb();
  const videos = await visibleVideos(viewer);
  const ids = videos.map((v) => v.id);
  if (!ids.length) return [];
  const byId = new Map(videos.map((v) => [v.id, v]));
  const signals = await db.select().from(schema.learningSignals)
    .where(and(inArray(schema.learningSignals.kind, ["rechazado", "montaje_rechazado", "cambio_pedido"]), inArray(schema.learningSignals.videoId, ids)))
    .orderBy(desc(schema.learningSignals.occurredAt));
  // Solo los suyos: un rechazo que el sistema o un chat escribió («Plan de la tarjeta: …», «Rehacer con las mismas
  // indicaciones…») o que luego se anuló como «Corrección automática» (p. ej. el falso cambio del plan del lote 17) no
  // es una corrección suya.
  const genIds = signals.flatMap((s) => { const m = s.sourceKey.match(/^gen:(\d+):/); return m ? [Number(m[1])] : []; });
  const current = genIds.length ? await db.select({ id: schema.generations.id, rejectReason: schema.generations.rejectReason }).from(schema.generations).where(inArray(schema.generations.id, genIds)) : [];
  const systemNow = new Set(current.filter((g) => !g.rejectReason || (/^Corrección automática:/.test(g.rejectReason) && !/^Corrección automática: del dueño:/.test(g.rejectReason))).map((g) => g.id));
  const withReason = signals.filter((s) => {
    const gen = Number(s.sourceKey.match(/^gen:(\d+):/)?.[1]);
    return isOwnerText(s.text) && !notCounted(s.text) && !(gen && systemNow.has(gen));
  });
  if (!withReason.length) return [];
  const examples = await db.select({ id: schema.approvedExamples.id, sourceKey: schema.approvedExamples.sourceKey }).from(schema.approvedExamples).where(inArray(schema.approvedExamples.sourceKey, withReason.map((s) => s.sourceKey)));
  const exampleOf = new Map(examples.map((e) => [e.sourceKey, e.id]));
  const analyses = await db.select({ videoId: schema.videoAnalyses.videoId, exampleIds: schema.videoAnalyses.exampleIds }).from(schema.videoAnalyses).where(inArray(schema.videoAnalyses.videoId, ids));
  const prefs = await db.select().from(schema.learnedPreferences);
  const apps = await db.select().from(schema.preferenceApplications).where(inArray(schema.preferenceApplications.videoId, ids));
  const approvals = await db.select({ videoId: schema.learningSignals.videoId, kind: schema.learningSignals.kind, polarity: schema.learningSignals.polarity }).from(schema.learningSignals).where(inArray(schema.learningSignals.videoId, ids));
  const touched = [...new Set([...withReason.flatMap((s) => (s.videoId ? [s.videoId] : [])), ...apps.map((a) => a.videoId)])];
  const gens = touched.length ? await db.select({ id: schema.generations.id, videoId: schema.generations.videoId, kind: schema.generations.kind, round: schema.generations.round, rejectReason: schema.generations.rejectReason, request: schema.generations.request, intentAt: schema.generations.intentAt })
    .from(schema.generations).where(inArray(schema.generations.videoId, touched)).orderBy(asc(schema.generations.id)) : [];
  const results = gens.length ? await db.select({ id: schema.generationResults.id, generationId: schema.generationResults.generationId }).from(schema.generationResults).where(inArray(schema.generationResults.generationId, gens.map((g) => g.id))) : [];
  const runs = touched.length ? await db.select({ id: schema.editRuns.id, videoId: schema.editRuns.videoId, notes: schema.editRuns.notes, createdAt: schema.editRuns.createdAt, status: schema.editRuns.status }).from(schema.editRuns).where(inArray(schema.editRuns.videoId, touched)).orderBy(asc(schema.editRuns.id)) : [];
  const outcomeOf = (videoId: number): "aprobado" | "corregido" | null => {
    const own = approvals.filter((a) => a.videoId === videoId);
    if (own.some((a) => a.polarity === -1 && a.kind !== "candidata_descartada")) return "corregido";
    return own.some((a) => a.kind === "aprobado" || a.kind === "montaje_aprobado") ? "aprobado" : null;
  };
  const approvedIds = (videoId: number) => {
    const v = byId.get(videoId);
    return v ? [v.approvedFrameResultId, v.approvedClipResultId, ...Object.values(v.tramoApprovals ?? {})] : [];
  };
  const genOutcome = (g: (typeof gens)[number]): "aprobado" | "corregido" | null => {
    if (g.rejectReason) return "corregido";
    return results.some((r) => r.generationId === g.id && approvedIds(g.videoId).includes(r.id)) ? "aprobado" : null;
  };
  const ref = (videoId: number) => ({ videoId, productId: byId.get(videoId)!.productId, title: byId.get(videoId)!.title });
  const family = (kind: string) => kind.split(":")[0];
  const label = (g: { kind: string; round: number }) => `${family(g.kind) === "frame" ? "imagen" : family(g.kind) === "clip" ? "clip" : g.kind} · intento ${g.round}${g.kind.includes(":") ? ` (toma ${g.kind.split(":")[1]})` : ""}`;
  return withReason.map((s) => {
    const text = s.text.replace(/^Cambio pedido en el montaje:\s*/, "").trim();
    const learning = learningOf(s.value);
    const fromPrefs = prefs.filter((p) => p.sourceSignalIds.includes(s.id));
    const pref = (learning?.preferenceId ? prefs.find((p) => p.id === learning.preferenceId) : undefined) ?? fromPrefs[0];
    const conversion: RejectionUse["conversion"] = learning
      ? { estado: learning.estado, motivo: learning.motivo }
      : pref
        ? { estado: "preferencia", motivo: "Se aprendió al cerrar el lote." }
        : { estado: "pendiente", motivo: s.distilledAt ? "Ya se repasó al cerrar el lote y no salió ninguna preferencia." : "Aún no se ha convertido (se hace en el minuto siguiente)." };
    // El mismo vídeo: los intentos siguientes de esa fase, con el trozo del prompt que la lleva.
    const genId = Number(s.sourceKey.match(/^gen:(\d+):/)?.[1]);
    const source = genId ? gens.find((g) => g.id === genId) : undefined;
    const sameVideo: PromptUse[] = s.videoId === null ? [] : source
      ? gens.filter((g) => g.videoId === s.videoId && g.kind === source.kind && g.round > source.round).map((g) => ({ ...ref(g.videoId), where: label(g), snippet: promptSnippet(promptOf(g.request), text), outcome: genOutcome(g) }))
      : runs.filter((r) => r.videoId === s.videoId && r.createdAt.getTime() >= s.occurredAt.getTime() - 1000).map((r) => ({ ...ref(r.videoId), where: `montaje ${r.id}`, snippet: (r.notes ?? []).find((n) => n.startsWith("Cambio pedido aplicado")) ?? null, outcome: outcomeOf(r.videoId) }));
    const exampleId = exampleOf.get(s.sourceKey);
    const viaExample = exampleId ? [...new Set(analyses.filter((a) => a.videoId !== s.videoId && a.exampleIds.includes(exampleId)).map((a) => a.videoId))] : [];
    const viaPref = apps.filter((a) => a.videoId !== s.videoId && fromPrefs.some((p) => p.id === a.preferenceId));
    // El trozo del prompt: el primer intento de esa fase del vídeo pedido después de aplicarla.
    const usedIn = (a: (typeof apps)[number], directiveEn: string) => {
      const kind = a.stage === "imagen" || a.stage === "pinterest" || a.stage === "desglose" ? "frame" : a.stage === "clip" ? "clip" : null;
      const g = kind ? gens.find((x) => x.videoId === a.videoId && family(x.kind) === kind && x.intentAt !== null && x.intentAt.getTime() >= a.createdAt.getTime() - 60_000) : undefined;
      return g ? { where: label(g), snippet: promptSnippet(promptOf(g.request), directiveEn) } : { where: a.stage, snippet: null };
    };
    const appliedIn: RejectionUse["appliedIn"] = [
      ...viaExample.map((videoId) => ({ ...ref(videoId), how: "ejemplo" as const, outcome: outcomeOf(videoId) })),
      ...viaPref.map((a) => {
        const p = fromPrefs.find((x) => x.id === a.preferenceId)!;
        return { ...ref(a.videoId), how: "preferencia" as const, outcome: (a.outcome as "aprobado" | "corregido" | null) ?? outcomeOf(a.videoId), directive: p.directive, ...usedIn(a, p.directiveEn) };
      }),
    ];
    return {
      signalId: s.id, videoId: s.videoId, productId: s.productId, stage: s.stage, reason: text, at: s.occurredAt, conversion,
      preference: pref ? { id: pref.id, directive: pref.directive, directiveEn: pref.directiveEn, stages: pref.stages, status: pref.status, retiredBy: pref.retiredBy, weight: pref.weight, supports: pref.supports } : null,
      sameVideo, appliedIn, canEdit: true,
    };
  });
}

/**
 * Él desactiva (o vuelve a activar) lo aprendido de una corrección suya. Solo el dueño: lo aprendido es suyo y vale
 * para todo el producto.
 */
export async function setPreferenceActive(viewer: AuthUser, preferenceId: number, active: unknown): Promise<{ id: number; status: string }> {
  if (typeof active !== "boolean") throw new HttpError(400, "Falta «activa» (sí o no).");
  const [row] = await getDb().update(schema.learnedPreferences)
    .set(active ? { status: "activa", retiredBy: null, updatedAt: new Date() } : { status: "retirada", retiredBy: "dueno", updatedAt: new Date() })
    .where(eq(schema.learnedPreferences.id, preferenceId)).returning({ id: schema.learnedPreferences.id, status: schema.learnedPreferences.status });
  if (!row) throw new HttpError(404, "Esa preferencia no existe.");
  return row;
}
