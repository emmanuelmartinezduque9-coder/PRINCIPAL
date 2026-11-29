import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { getDb, schema } from "@/db/client";
import { stopWorker } from "@/jobs/boss";
import {
  changeStage, checkOrders, checksFromNotes, combine, firstTime, isoWeek, measuredEvidence, mentionedModels, producedOf, provingFiles, trend, visionEvidence,
  type GenerationRow,
} from "@/lib/comprobacion";
import { appliedChanges, recentChanges, rejectionUses, resetChangeCache, videoChecks, indicators } from "@/server/videos/comprobacion";
import { GET } from "@/app/api/comprobacion/route";
import { createVideo } from "@/server/videos/videos";
import { makeProduct, makeUser } from "./helpers/fixtures";
import { truncateAll } from "./helpers/global-setup";

vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));
const previousAuth = process.env.PRINCIPAL_AUTH;
beforeEach(async () => { await truncateAll(); process.env.PRINCIPAL_AUTH = "off"; resetChangeCache(); });
afterAll(() => { if (previousAuth === undefined) delete process.env.PRINCIPAL_AUTH; else process.env.PRINCIPAL_AUTH = previousAuth; });
afterAll(stopWorker);

// Datos reales del vídeo 144 (lote 17, 29/11/2026): pidió los 2 primeros clips con Genjutsu y el resto con Seedance 2.5;
// se replicó la referencia entera con Genjutsu y no hubo ningún clip de Seedance.
const SEG_144 = 13075;
const CUTS_144 = [3375, 4667, 5458, 6250, 11417];
const BOUNDS_144 = [0, ...CUTS_144, SEG_144].map((ms) => ms / 1000);
const gen = (id: number, kind: string, round: number, model: string, extra: Partial<GenerationRow> & { prompt?: string; duration?: number } = {}): GenerationRow => ({
  id, kind, round, status: "done", creditsSpent: extra.creditsSpent ?? 2, rejectReason: extra.rejectReason ?? null,
  request: { model, ...(extra.prompt ? { prompt: extra.prompt } : {}), ...(extra.duration ? { duration: extra.duration } : {}) },
});
const GENS_144: GenerationRow[] = [
  gen(576, "frame", 1, "nano_banana_2_1", { rejectReason: "Corrección automática: personas: solo hay un ciclista de espaldas" }),
  gen(578, "frame", 2, "nano_banana_2_1", { rejectReason: "Corrección automática: falso cambio del plan de la tarjeta durante el montaje (no cuenta)" }),
  gen(581, "clip", 1, "hf_mult_motion_control", { creditsSpent: 39, rejectReason: "Corrección automática: falso cambio del plan de la tarjeta durante el montaje (no cuenta)", prompt: "The source video is the WHOLE reference (0 s to 13.1 s); any mention…" }),
  gen(590, "upscale", 1, "topaz_video", { creditsSpent: 5, rejectReason: "Corrección automática: falso cambio del plan de la tarjeta durante el montaje (no cuenta)" }),
  gen(593, "frame", 3, "nano_banana_2_1"),
  gen(598, "clip", 2, "hf_mult_motion_control", { creditsSpent: 39, prompt: "The source video is the WHOLE reference (0 s to 13.1 s); any mention of a shorter segment is outdated" }),
  gen(601, "upscale", 2, "topaz_video", { creditsSpent: 5 }),
];
const ORDERS_144 = [
  { id: 1, text: "Replicar los dos primeros clips con Genjutsu Motion Transfer (modelo de clip hf_mult_motion_control).", phases: ["desglose", "clip", "montaje"], verification: "procedencia" },
  { id: 2, text: "Los clips restantes después de los dos primeros se generan con el modelo 2.5 para que se vea natural.", phases: ["desglose", "imagen", "clip", "montaje"], verification: "procedencia" },
  { id: 6, text: "En la primera de esas dos tomas laterales las ruedas deben alumbrar de color azul.", phases: ["desglose", "imagen", "clip"], verification: "visión" },
];

describe("comprobación: lo que se hizo de verdad", () => {
  it("vídeo 144: la réplica fue la referencia entera con Genjutsu, sin clips de Seedance; los créditos cuentan todas las rondas", () => {
    const p = producedOf({ segmentDurationMs: SEG_144 }, GENS_144);
    expect(p.replica).toMatchObject({ generationId: 598, model: "hf_mult_motion_control", fromS: 0, toS: 13.1, whole: true, credits: 39 });
    expect(p.shots).toEqual([]);
    expect(p.frames).toEqual({ rounds: 3, rejected: 2, credits: 6 });
    expect(p.totalCredits).toBe(2 + 2 + 39 + 5 + 2 + 39 + 5);
    expect(p.rejectedCredits).toBe(2 + 2 + 39 + 5);
  });

  it("vídeo 144: las órdenes de modelo se miden y salen ❌ aunque la visión dijera ✅", () => {
    const p = producedOf({ segmentDurationMs: SEG_144 }, GENS_144);
    const checks = checkOrders(ORDERS_144, p, BOUNDS_144, { checks: [
      { id: 1, fulfilled: true, evidence: "La procedencia muestra hf_mult_motion_control como único clip." },
      { id: 2, fulfilled: false, evidence: "No hay ningún clip generado con el modelo 2.5." },
      { id: 6, fulfilled: true, evidence: "Se ve un reflejo azul. No se puede comprobar con precisión si lo emiten las ruedas." },
    ] });
    expect(checks[0].verdict).toBe("incumplida");
    expect(checks[0].evidence[0]).toMatchObject({ kind: "medida", verdict: "incumplida" });
    expect(checks[0].evidence[0].text).toContain("la referencia entera");
    expect(checks[0].evidence[0].text).toContain("0–4,7 s");
    expect(checks[1].verdict).toBe("incumplida");
    expect(checks[1].evidence[0].text).toContain("No hay ningún clip con Seedance 2.5");
    // Una duda de la visión nunca es ✅.
    expect(checks[2]).toMatchObject({ verdict: "sin_comprobar" });
  });

  it("vídeo 142: gancho con Genjutsu y cuerpo con Seedance (5 tomas de 4 s) se miden como cumplidos", () => {
    const gens = [
      gen(574, "frame", 1, "nano_banana_2_1"),
      gen(579, "clip", 1, "hf_mult_motion_control", { creditsSpent: 12, prompt: "Replicate from 0 s to 3.7 s of the reference" }),
      ...[1, 2, 3, 4, 5].map((n) => gen(587 + n, `clip:${n}`, 1, "seedance_2_5", { creditsSpent: 12, duration: 4 })),
    ];
    const p = producedOf({ segmentDurationMs: 4000 }, gens);
    expect(p.replica).toMatchObject({ toS: 3.7, whole: false });
    expect(p.shots.map((s) => [s.model, s.durationS])).toEqual(Array(5).fill(["seedance_2_5", 4]));
    const gancho = measuredEvidence({ id: 3, text: "Generar el gancho con Genjutsu Motion Transfer.", phases: ["clip"], verification: "" }, p, [0, 3.668, 4]);
    const cuerpo = measuredEvidence({ id: 4, text: "Generar el resto del video con Seedance 2.5, no con Genjutsu.", phases: ["clip"], verification: "" }, p, [0, 3.668, 4]);
    expect(gancho?.verdict).toBe("cumplida");
    expect(cuerpo?.verdict).toBe("cumplida");
    expect(cuerpo?.text).toContain("Seedance 2.5 en 5 clips");
  });

  it("sin modelo en la orden o sin clips no hay medida; sin evidencia nunca es ✅", () => {
    const empty = producedOf({ segmentDurationMs: 1000 }, []);
    expect(measuredEvidence({ id: 1, text: "Con Seedance", phases: ["clip"], verification: "" }, empty, [0, 1])).toBeNull();
    const [only] = checkOrders([{ id: 1, text: "El coche es un Mercedes.", phases: ["imagen"], verification: "" }], empty, [0, 1], null);
    expect(only.verdict).toBe("sin_comprobar");
    expect(only.evidence[0].kind).toBe("ninguna");
  });

  it("nombres del modelo como los escribe él", () => {
    expect(mentionedModels("replica los dos primeros clips con gentjutsu motion transfer")).toEqual(["hf_mult_motion_control"]);
    expect(mentionedModels("El resto lo coincida en 2.5 para que se vea natural")).toEqual(["seedance_2_5"]);
    expect(mentionedModels("duración de 2,5 s")).toEqual([]);
  });

  it("la visión: dudas y montajes anteriores cuentan como «sin comprobar»; la peor evidencia manda", () => {
    expect(visionEvidence({ fulfilled: true, evidence: "Se ven dos policías y una ciclista." }).verdict).toBe("cumplida");
    expect(visionEvidence({ fulfilled: true, evidence: "No se puede verificar la variante de forma concluyente." }).verdict).toBe("sin_comprobar");
    expect(visionEvidence({ fulfilled: false, evidence: "No hay corte en 8100 ms." }).verdict).toBe("incumplida");
    expect(visionEvidence({ fulfilled: true, evidence: "Se ve." }, { runId: 323 }).verdict).toBe("sin_comprobar");
    expect(combine([{ kind: "medida", verdict: "incumplida", text: "" }, { kind: "vision", verdict: "cumplida", text: "" }])).toBe("incumplida");
    expect(checksFromNotes(["Montaje: algo", "Plan tarjeta #7: incumplida: Tras la caja se pasa directamente a la rueda roja."])).toEqual([{ id: 7, fulfilled: false, evidence: "Tras la caja se pasa directamente a la rueda roja." }]);
  });

  it("a la primera: una ronda rechazada no lo es; la invalidada por error («no cuenta») no se cuenta", () => {
    expect(firstTime(GENS_144, "clip")).toBe(true);
    expect(firstTime(GENS_144, "frame")).toBe(false);
    expect(firstTime([], "clip")).toBeNull();
  });

  it("semana, tendencia, paso del cambio y archivos que lo fijan", () => {
    expect(isoWeek(new Date("2026-11-29T12:00:00Z"))).toBe("2026-S48");
    expect(isoWeek(new Date("2026-11-30T12:00:00Z"))).toBe("2026-S49");
    expect(trend(0.8, 0.5)).toBe("mejor");
    expect(trend(40, 30, false)).toBe("peor");
    expect(changeStage("Imagen inicial: un intento, siempre la ve el dueño")).toBe("imagen");
    expect(changeStage("Clip: un solo manifiesto")).toBe("clip");
    expect(changeStage("Montaje: la comprobación final solo informa")).toBe("montaje");
    expect(provingFiles(["src/a.ts", "tests/montaje.test.ts", "casos-aprobados/kreuzkapuze-16.json", "montador/test_montar_auto.py", "docs/x.md"]))
      .toEqual(["tests/montaje.test.ts", "casos-aprobados/kreuzkapuze-16.json", "montador/test_montar_auto.py"]);
  });
});

function fakeGithub(commits: Array<{ sha: string; message: string; date: string; files: string[] }>) {
  const calls: string[] = [];
  const fetcher = (async (url: string) => {
    calls.push(url);
    if (url.includes("/commits?")) return Response.json(commits.map((c) => ({ sha: c.sha })));
    const c = commits.find((x) => url.endsWith(`/commits/${x.sha}`))!;
    return Response.json({ sha: c.sha, commit: { message: c.message, committer: { date: c.date } }, files: c.files.map((filename) => ({ filename })) });
  }) as unknown as typeof fetch;
  return { fetcher, calls };
}

describe("comprobación con la base de datos", () => {
  async function video144() {
    const user = await makeUser("dueno");
    const product = await makeProduct(user);
    const [batch] = await getDb().insert(schema.batches).values({ name: "Lote 17", createdBy: user.id }).returning();
    const video = await createVideo(user, product.id, { batchId: batch.id });
    await getDb().update(schema.videos).set({ kind: "adaptacion_concepto", adaptation: "replica los dos primeros clips con gentjutsu motion transfer, El resto lo coincida en 2.5", segmentDurationMs: SEG_144, cutsMs: CUTS_144, editStatus: "hecho" }).where(eq(schema.videos.id, video.id));
    await getDb().insert(schema.videoAnalyses).values({ videoId: video.id, version: 1, status: "done", createdBy: user.id, kind: "adaptacion_concepto", result: { cardPlan: { version: 1, bodySource: "generated", orders: ORDERS_144 } } });
    const ids = new Map<number, number>();
    for (const g of GENS_144) {
      const [row] = await getDb().insert(schema.generations).values({ videoId: video.id, userId: user.id, kind: g.kind, round: g.round, status: g.status, count: 1, quotedCredits: g.creditsSpent ?? 0, creditsSpent: g.creditsSpent, rejectReason: g.rejectReason, request: g.request as object }).returning();
      ids.set(g.id, row.id);
    }
    await getDb().insert(schema.editRuns).values({ videoId: video.id, status: "failed", requestedBy: user.id, spec: {}, notes: ["Plan tarjeta #2: incumplida: No hay ningún clip con el modelo 2.5."] });
    await getDb().insert(schema.editRuns).values({ videoId: video.id, status: "done", requestedBy: user.id, spec: {}, notes: ["Plan tarjeta: no se pudo comprobar (No hemos podido leer este vídeo.)."], finishedAt: new Date() });
    return { user, product, video, batch, ids };
  }

  it("por vídeo y por lote: órdenes con su veredicto y evidencia; la comprobación de un montaje anterior no cuenta como ✅", async () => {
    const { video, batch } = await video144();
    const res = await GET(new Request(`http://x/api/comprobacion?video=${video.id}`));
    expect(res.status).toBe(200);
    const [check] = await res.json();
    expect(check.orders.map((o: { verdict: string }) => o.verdict)).toEqual(["incumplida", "incumplida", "sin_comprobar"]);
    expect(check.edit).toMatchObject({ checked: "no_se_pudo", note: expect.stringContaining("no se pudo comprobar") });
    expect(check.orders[1].evidence.find((e: { kind: string }) => e.kind === "vision")).toMatchObject({ verdict: "sin_comprobar", text: expect.stringContaining("montaje anterior") });
    expect(check.produced.replica).toMatchObject({ whole: true, model: "hf_mult_motion_control" });
    expect(check.asked.adaptation).toContain("gentjutsu");
    const user = await getDb().select().from(schema.users).limit(1);
    const byBatch = await videoChecks({ ...user[0], role: "dueno" } as never, { batchId: batch.id });
    expect(byBatch).toHaveLength(1);
    expect((await GET(new Request("http://x/api/comprobacion"))).status).toBe(400);
  });

  it("indicadores por semana y producto con la evidencia real", async () => {
    const { user, product } = await video144();
    const rows = await indicators(user);
    const all = rows.find((r) => r.productId === null)!;
    expect(all).toMatchObject({ videos: 1, finished: 1, unfinished: 0, orders: { total: 3, cumplidas: 0, incumplidas: 2, sinComprobar: 1, pct: 0 } });
    expect(all.frameFirst).toMatchObject({ n: 1, ok: 0 });
    expect(all.clipFirst).toMatchObject({ n: 1, ok: 1 });
    expect(all.creditsPerFinished).toBe(94);
    expect(rows.find((r) => r.productId === product.id)?.videos).toBe(1);
  });

  it("cambios aplicados: lo que lo fija y si un vídeo posterior aprobado lo confirma; GitHub se lee una vez por cambio", async () => {
    const { user, video, ids } = await video144();
    const [result] = await getDb().insert(schema.generationResults).values({ generationId: ids.get(593)!, index: 0, jobId: "r593", ok: true }).returning();
    await getDb().update(schema.generations).set({ intentAt: new Date("2026-11-29T18:00:00Z") }).where(eq(schema.generations.id, ids.get(593)!));
    await getDb().update(schema.videos).set({ approvedFrameResultId: result.id }).where(eq(schema.videos.id, video.id));
    const gh = fakeGithub([
      { sha: "a".repeat(40), message: "Imagen inicial: un intento (#7)", date: "2026-11-29T17:00:00Z", files: ["src/server/videos/frame.ts", "tests/flujo-automatico.test.ts"] },
      { sha: "b".repeat(40), message: "Montaje: solo informa (#9)", date: "2026-11-29T19:00:00Z", files: ["src/server/videos/montaje-nube.ts"] },
    ]);
    const { changes, error } = await appliedChanges(user, gh.fetcher);
    expect(error).toBeNull();
    expect(changes[0]).toMatchObject({ pr: 7, stage: "imagen", proofs: ["tests/flujo-automatico.test.ts"], confirmedBy: { videoId: video.id } });
    expect(changes[1]).toMatchObject({ pr: 9, stage: "montaje", proofs: [], confirmedBy: null });
    await recentChanges(gh.fetcher);
    expect(gh.calls).toHaveLength(3);
  });

  it("sus rechazos con motivo y dónde se aplicaron después (ejemplo «evitar» en el desglose)", async () => {
    const { user, product, video } = await video144();
    const [own] = await getDb().insert(schema.generations).values({ videoId: video.id, userId: user.id, kind: "frame", round: 9, status: "done", count: 1, quotedCredits: 0, request: {}, rejectReason: "Corrección automática: del dueño: demasiada luz de estudio" }).returning();
    const [signal] = await getDb().insert(schema.learningSignals).values({ sourceKey: `gen:${own.id}:rechazo`, kind: "rechazado", stage: "imagen", polarity: -1, videoId: video.id, productId: product.id, userId: user.id, text: "demasiada luz de estudio" }).returning();
    const [example] = await getDb().insert(schema.approvedExamples).values({ sourceKey: signal.sourceKey, stage: "imagen", outcome: "rechazado", reason: signal.text, videoId: video.id, productId: product.id, cardKind: "replicar", prompt: "x" }).returning();
    const later = await createVideo(user, product.id, {});
    await getDb().insert(schema.videoAnalyses).values({ videoId: later.id, version: 1, status: "done", createdBy: user.id, result: {}, exampleIds: [example.id] });
    await getDb().insert(schema.learningSignals).values({ sourceKey: "res:9:aprobado", kind: "aprobado", stage: "imagen", polarity: 1, videoId: later.id, productId: product.id, userId: user.id });
    // Un rechazo que el sistema anuló después («(no cuenta)») ya no es suyo.
    const [annulled] = await getDb().insert(schema.generations).values({ videoId: video.id, userId: user.id, kind: "clip", round: 8, status: "done", count: 1, quotedCredits: 0, request: {}, rejectReason: "Corrección automática: falso cambio del plan de la tarjeta durante el montaje (no cuenta)" }).returning();
    await getDb().insert(schema.learningSignals).values({ sourceKey: `gen:${annulled.id}:rechazo`, kind: "rechazado", stage: "clip", polarity: -1, videoId: video.id, productId: product.id, userId: user.id, text: "Plan de la tarjeta: Las indicaciones de la tarjeta cambiaron durante el montaje" });
    const rows = await rejectionUses(user);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ reason: "demasiada luz de estudio", appliedIn: [{ videoId: later.id, how: "ejemplo", outcome: "aprobado" }] });
  });
});
