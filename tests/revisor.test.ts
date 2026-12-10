import { beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { getDb, schema } from "@/db/client";
import { checkMeasurements, isSongLyric, decideRepair, enqueueReview, recoverPendingReviews, reviewVideo, reviewSummaryForBatch, type Expectations, type Finding, type Measurements } from "@/server/videos/revisor";
import { saveEdit } from "@/server/videos/edits";
import { createVideo, getVideoFor } from "@/server/videos/videos";
import { makeProduct, makeUser } from "./helpers/fixtures";
import { truncateAll } from "./helpers/global-setup";
import { addVideoToBatch, createBatch } from "@/server/videos/batches";

vi.mock("@/jobs/boss", () => ({ enqueueJob: vi.fn(async () => "review-job") }));
import { enqueueJob } from "@/jobs/boss";

const expected: Expectations = { durationS: 16, shots: 5, language: "de", speechRequired: true };
const good: Measurements = { durationS: 16, cuts: [3000, 6000, 9000, 12000], audio: true, silencio: false, frases: [{ desde: 1, hasta: 3, texto: "Das ist mein neues Fahrrad", idioma: "de", no_habla: .01, prob: .98 }] };
const defect: Finding = { tipo: "duracion", detalle: "Dura 6,5 s en vez de 16 s", segundo: null, repararEn: "montaje", correccion: "Incluir las cinco tomas completas" };

describe("medidas universales del revisor", () => {
  it("rechaza 6,5 s frente a 16 s", () => expect(checkMeasurements({ ...good, durationS: 6.5 }, expected).some(f => f.tipo === "duracion")).toBe(true));
  it("usa el máximo entre 0,6 s y el 6 %", () => {
    expect(checkMeasurements({ ...good, durationS: 16.9 }, expected)).toEqual([]);
    expect(checkMeasurements({ ...good, durationS: 17 }, expected).some(f => f.tipo === "duracion")).toBe(true);
    expect(checkMeasurements({ ...good, durationS: 4.5 }, { ...expected, durationS: 4 })).toEqual([]);
  });
  it("traducción sin habla alemana falla aunque haya canción audible", () => {
    expect(checkMeasurements({ ...good, frases: [] }, expected).map(f => f.tipo)).toEqual(["idioma"]);
    expect(checkMeasurements({ ...good, frases: [{ ...good.frases[0], idioma: "en" }] }, expected).filter(f => f.tipo === "idioma")).toHaveLength(2);
  });
  it("exige no_habla bajo y rechaza habla extranjera", () => {
    expect(checkMeasurements({ ...good, frases: [{ ...good.frases[0], no_habla: .8 }] }, expected).map(f => f.tipo)).toEqual(["idioma"]);
    expect(checkMeasurements({ ...good, frases: [...good.frases, { ...good.frases[0], texto: "This is my bicycle", desde: 7, hasta: 8, idioma: "en" }] }, expected).map(f => f.tipo)).toEqual(["idioma"]);
  });
  it("detecta frase duplicada solapada o con eco ±1,5 s", () => {
    const frases = [...good.frases, { ...good.frases[0], desde: 2.2, hasta: 4 }];
    expect(checkMeasurements({ ...good, frases }, expected).map(f => f.tipo)).toEqual(["audio"]);
    expect(checkMeasurements({ ...good, frases: [...good.frases, { ...good.frases[0], desde: 6, hasta: 8 }] }, expected)).toEqual([]);
  });
  it("un vídeo correcto pasa y el idioma no aplica sin diálogo", () => {
    expect(checkMeasurements(good, expected)).toEqual([]);
    expect(checkMeasurements({ ...good, frases: [] }, { ...expected, speechRequired: false })).toEqual([]);
  });
  it("tolera una toma de diferencia, pero falla si faltan dos", () => {
    expect(checkMeasurements({ ...good, cuts: [3000, 6000, 9000] }, expected)).toEqual([]);
    expect(checkMeasurements({ ...good, cuts: [3000, 6000] }, expected).map(f => f.tipo)).toEqual(["tomas"]);
  });
  it.each([{ audio: false, silencio: false }, { audio: true, silencio: true }])("falla sin pista o en silencio: %j", audio => {
    expect(checkMeasurements({ ...good, ...audio }, expected).map(f => f.tipo)).toEqual(["audio"]);
  });
  it("la letra conocida de la canción no acredita diálogo ni habla extranjera", () => {
    const song = { ...good.frases[0], texto: "We wish you a merry Christmas", idioma: "en" };
    expect(checkMeasurements({ ...good, frases: [song] }, { ...expected, songLyrics: song.texto }).map(f => f.tipo)).toEqual(["idioma"]);
    expect(checkMeasurements({ ...good, frases: [...good.frases, song] }, { ...expected, songLyrics: song.texto })).toEqual([]);
  });
  it("vídeo 301: la letra de «Jingle Bell Rock» oída como «Jingle Bell Swing» (es) no es habla extranjera", () => {
    const lyric = { desde: 3.72, hasta: 5.1, texto: "Jingle Bell Swing", idioma: "es", no_habla: .1, prob: .9 };
    const heard = "Jingle bell, jingle bell, jingle bell rock. Jingle bells swing and jingle bells ring.";
    expect(checkMeasurements({ ...good, frases: [...good.frases, lyric] }, expected).map(f => f.detalle)).toEqual(["Se oye habla en es: Jingle Bell Swing"]);
    expect(checkMeasurements({ ...good, frases: [...good.frases, lyric] }, { ...expected, songLyrics: heard })).toEqual([]);
    // Una frase que no es de la canción sigue contando como habla extranjera.
    const english = { ...lyric, texto: "Okay, fine.", idioma: "en" };
    expect(checkMeasurements({ ...good, frases: [...good.frases, english] }, { ...expected, songLyrics: heard }).map(f => f.detalle)).toEqual(["Se oye habla en en: Okay, fine."]);
    expect(isSongLyric("Jingle", heard)).toBe(false);
    expect(isSongLyric("Das ist mein neues Fahrrad", heard)).toBe(false);
  });
  it("acepta ISO 639-3 del producto", () => expect(checkMeasurements(good, { ...expected, language: "deu" })).toEqual([]));
});

describe("decisión de reparación con topes persistentes", () => {
  it("dos montajes, un desglose; nunca un clip ni una imagen", () => {
    expect(decideRepair([defect], {})).toBe("montaje");
    expect(decideRepair([defect], { montaje: 1 })).toBe("montaje");
    expect(decideRepair([defect], { montaje: 2 })).toBeNull();
    expect(decideRepair([{ ...defect, repararEn: "desglose" }], {})).toBe("desglose");
    expect(decideRepair([{ ...defect, repararEn: "desglose" }], { desglose: 1 })).toBeNull();
    expect(decideRepair([{ ...defect, repararEn: "clip" }], {})).toBeNull();
    expect(decideRepair([{ ...defect, repararEn: "imagen" }], {})).toBeNull();
    expect(decideRepair([defect, { ...defect, repararEn: "imagen" }], {})).toBe("montaje");
  });
});

async function fixture(batch = false) {
  const user = await makeUser("dueno");
  const product = await makeProduct(user, { language: "de" });
  const lot = batch ? await createBatch(user, "Revisor") : null;
  const video = lot ? await addVideoToBatch(user, lot.id, { productId: product.id, avatarMode: "sin_sustitucion", avatarPhotoId: null }) : await createVideo(user, product.id, {});
  await getDb().update(schema.videos).set({ kind: "desde_cero", segmentDurationMs: 16000 }).where(eq(schema.videos.id, video.id));
  const spec = { version: 2, videoId: video.id, kind: "desde_cero", product: { name: product.name, language: "de" }, cardPlan: { version: 1, orders: [], bodySource: "generated", segments: [0, 1, 2, 3, 4].map(i => ({ startS: i * 3.2, endS: (i + 1) * 3.2, audio: { dialogue: [] } })) }, dialogueRequired: [{ startS: 1, endS: 3, text: "Das ist mein neues Fahrrad", language: "de", speaker: "persona" }] };
  const ctx = { jobName: "video.revisar", userId: user.id, productId: product.id };
  async function complete() {
    const [run] = await getDb().insert(schema.editRuns).values({ videoId: video.id, spec, requestedBy: user.id, status: "done" }).returning();
    await getDb().update(schema.videos).set({ editRunId: run.id }).where(eq(schema.videos.id, video.id));
    await getDb().transaction(tx => saveEdit(tx, { videoId: video.id, runId: run.id, size: 4, bytes: Buffer.from("mp4!"), storageKey: null, durationMs: 16000, selfCheck: { ok: true, avisos: [], planos: 5, cortesEnBeat: null, intentos: 1, referencia: false } }));
    return run;
  }
  return { user, product, video, lot, ctx, complete, run: await complete() };
}

describe("revisor con PostgreSQL real; medidas y servicios externos simulados", () => {
  it("una reparación de clip guardada antes del cambio tampoco se lanza: un solo intento (10/12/2026)", async () => {
    const f = await fixture();
    await getDb().insert(schema.generations).values({ videoId: f.video.id, kind: "clip", round: 1, status: "done", userId: f.user.id, request: { model: "happy_wan_prime", prompt: "x", medias: [] }, count: 1, quotedCredits: 0, intentAt: new Date() });
    const issue: Finding = { ...defect, tipo: "producto", repararEn: "clip", segundo: 2, correccion: "Quitar Costco" };
    await getDb().update(schema.videos).set({ review: { status: "reparando", checkedEditRunId: f.run.id, issues: [issue], repairs: 1, attempts: { clip: 1 }, at: new Date().toISOString(), action: { kind: "clip", correction: "Quitar Costco", sourceRunId: f.run.id, clipKind: "clip", afterGenerationId: 0 } } }).where(eq(schema.videos.id, f.video.id));
    await reviewVideo(f.video.id, f.run.id, f.ctx, { measure: async () => good, verdict: async () => ({ cumple: false, fallos: [issue] }) });
    const gens = await getDb().select().from(schema.generations).where(eq(schema.generations.videoId, f.video.id));
    expect(gens).toHaveLength(1);
    expect(gens[0].rejectReason).toBeNull();
    expect((await getVideoFor(f.user, f.video.id)).review?.status).toBe("no_cumple");
  });
  it("un fallo del clip no regenera nada: queda anotado como no cumple (10/12/2026, vídeos duplicados)", async () => {
    const f = await fixture();
    const repair = vi.fn(async () => {});
    await reviewVideo(f.video.id, f.run.id, f.ctx, { measure: async () => good, verdict: async () => ({ cumple: false, fallos: [{ ...defect, tipo: "producto", repararEn: "clip", segundo: 8, correccion: "Corregir el producto" }] }), repair });
    expect(repair).not.toHaveBeenCalled();
    expect((await getVideoFor(f.user, f.video.id)).review).toMatchObject({ status: "no_cumple", repairs: 0 });
  });

  beforeEach(async () => { await truncateAll(); vi.clearAllMocks(); });
  it("montaje done → review pendiente → cola → ok; una sola revisión por montaje", async () => {
    const f = await fixture();
    expect((await getVideoFor(f.user, f.video.id)).review?.status).toBe("pendiente");
    await enqueueReview(f.video.id, f.run.id);
    expect(enqueueJob).toHaveBeenCalledWith("video.revisar", expect.anything(), { videoId: f.video.id, editRunId: f.run.id });
    const verdict = vi.fn(async () => ({ cumple: true, fallos: [] }));
    const measure = vi.fn(async () => good);
    await reviewVideo(f.video.id, f.run.id, f.ctx, { measure, verdict });
    await reviewVideo(f.video.id, f.run.id, f.ctx, { measure, verdict });
    expect((await getVideoFor(f.user, f.video.id)).review).toMatchObject({ status: "ok", checkedEditRunId: f.run.id, repairs: 0 });
    expect(verdict).toHaveBeenCalledTimes(1);
    expect(measure).toHaveBeenCalledTimes(1);
  });
  it("canción de la biblioteca: se oye su letra y no se marca como habla extranjera (vídeo 301)", async () => {
    const f = await fixture();
    await getDb().update(schema.editRuns).set({ spec: { ...(f.run.spec as object), song: { id: 24, title: "Jingle Bell Rock", dropMs: 7790, startMs: 0, durationMs: 60029 } } }).where(eq(schema.editRuns.id, f.run.id));
    const songLyrics = vi.fn(async () => "Jingle bell, jingle bell, jingle bell rock. Jingle bells swing and jingle bells ring.");
    const measure = async () => ({ ...good, frases: [...good.frases, { desde: 3.72, hasta: 5.1, texto: "Jingle Bell Swing", idioma: "es", no_habla: .1, prob: .9 }] });
    await reviewVideo(f.video.id, f.run.id, f.ctx, { measure, songLyrics, verdict: async () => ({ cumple: true, fallos: [] }) });
    expect(songLyrics).toHaveBeenCalledWith(24, expect.any(String));
    expect((await getVideoFor(f.user, f.video.id)).review).toMatchObject({ status: "ok", issues: [] });
  });
  it("fallo de montaje → remonta → ok, conserva topes y auditoría por lote", async () => {
    const f = await fixture(true);
    const repair = vi.fn(async () => {});
    await reviewVideo(f.video.id, f.run.id, f.ctx, { measure: async () => ({ ...good, durationS: 6.5 }), verdict: async () => ({ cumple: true, fallos: [] }), repair });
    expect(repair).toHaveBeenCalledWith(f.video.id, "montaje", expect.stringContaining("tomas"));
    expect((await getVideoFor(f.user, f.video.id)).review).toMatchObject({ status: "reparando", repairs: 1, attempts: { montaje: 1 } });
    const next = await f.complete();
    expect((await getVideoFor(f.user, f.video.id)).review).toMatchObject({ status: "pendiente", repairs: 1 });
    await reviewVideo(f.video.id, next.id, f.ctx, { measure: async () => good, verdict: async () => ({ cumple: true, fallos: [] }) });
    expect((await getVideoFor(f.user, f.video.id)).review).toMatchObject({ status: "ok", repairs: 1 });
    expect((await reviewSummaryForBatch(f.lot!.id)).findings).toEqual([expect.objectContaining({ tipo: "duracion", reparado: true, editRunId: f.run.id })]);
  });
  it("topes agotados → no_cumple con el MP4 visible", async () => {
    const f = await fixture();
    const review = (await getVideoFor(f.user, f.video.id)).review!;
    await getDb().update(schema.videos).set({ review: { ...review, repairs: 2, attempts: { montaje: 2 } } }).where(eq(schema.videos.id, f.video.id));
    const repair = vi.fn(async () => {});
    await reviewVideo(f.video.id, f.run.id, f.ctx, { measure: async () => ({ ...good, durationS: 6.5 }), verdict: async () => ({ cumple: true, fallos: [] }), repair });
    expect((await getVideoFor(f.user, f.video.id)).review?.status).toBe("no_cumple");
    expect((await getDb().select().from(schema.edits))).toHaveLength(1);
    expect(repair).not.toHaveBeenCalled();
  });
  it("un clip que pidió el dueño con su corrección nunca lo rechaza ni lo rehace el revisor (vídeo 75)", async () => {
    const f = await fixture();
    const [own] = await getDb().insert(schema.generations).values({ videoId: f.video.id, kind: "clip", round: 3, ownerOverride: true, status: "done", userId: f.user.id, request: { model: "hf_mult_motion_control", prompt: "x", medias: [] }, count: 1, quotedCredits: 0, intentAt: new Date() }).returning();
    await reviewVideo(f.video.id, f.run.id, f.ctx, { measure: async () => good, verdict: async () => ({ cumple: false, fallos: [{ ...defect, tipo: "caja", repararEn: "clip", segundo: 1, correccion: "Volver a generar s1 con wan3_0_prime" }] }) });
    const gens = await getDb().select().from(schema.generations).where(eq(schema.generations.videoId, f.video.id));
    expect(gens).toHaveLength(1);
    expect(gens[0]).toMatchObject({ id: own.id, rejectReason: null });
    const review = (await getVideoFor(f.user, f.video.id)).review!;
    expect(review.status).toBe("no_cumple");
  });
  it("caso 329: ni el fallo de imagen ni el del cierre regeneran nada", async () => {
    const f = await fixture();
    await getDb().update(schema.videos).set({ kind: "replicar", segmentDurationMs: 15750 }).where(eq(schema.videos.id, f.video.id));
    const approvedBefore = (await getVideoFor(f.user, f.video.id)).approvedFrameResultId;
    const repair = vi.fn(async () => {});
    const image: Finding = { ...defect, tipo: "instruccion_no_cumplida", detalle: "El cartel de la imagen aprobada no es Lidl", repararEn: "imagen" };
    const clip: Finding = { ...defect, tipo: "instruccion_no_cumplida", detalle: "La madre no da la cucharada al niño", segundo: 13, repararEn: "clip", correccion: "La madre da una cucharada de helado al niño en Lidl" };
    await reviewVideo(f.video.id, f.run.id, f.ctx, { measure: async () => ({ ...good, durationS: 15.75 }), verdict: async () => ({ cumple: false, fallos: [image, clip] }), repair });
    const after = await getVideoFor(f.user, f.video.id);
    expect(after.review).toMatchObject({ status: "no_cumple", repairs: 0 });
    expect(after.review!.issues).toContainEqual(image);
    expect(after.review!.issues).toContainEqual(clip);
    expect(repair).not.toHaveBeenCalled();
    expect(after.approvedFrameResultId).toBe(approvedBefore);
  });
  it("un fallo de imagen no genera nada", async () => {
    const f = await fixture();
    const repair = vi.fn(async () => {});
    await reviewVideo(f.video.id, f.run.id, f.ctx, { measure: async () => good, verdict: async () => ({ cumple: false, fallos: [{ ...defect, tipo: "producto", repararEn: "imagen" }] }), repair });
    expect((await getVideoFor(f.user, f.video.id)).review?.status).toBe("no_cumple");
    expect(repair).not.toHaveBeenCalled();
  });
  it("el vigilante relanza pendientes tras más de veinte minutos", async () => {
    const f = await fixture();
    const review = (await getVideoFor(f.user, f.video.id)).review!;
    const at = new Date(review.at);
    await recoverPendingReviews(new Date(at.getTime() + 20 * 60_000));
    expect(enqueueJob).not.toHaveBeenCalled();
    await recoverPendingReviews(new Date(at.getTime() + 21 * 60_000));
    expect(enqueueJob).toHaveBeenCalledWith("video.revisar", expect.anything(), { videoId: f.video.id, editRunId: f.run.id });
  });
  it("un trabajo viejo no revisa ni modifica el nuevo montaje", async () => {
    const f = await fixture();
    const next = await f.complete();
    const verdict = vi.fn(async () => ({ cumple: true, fallos: [] }));
    await reviewVideo(f.video.id, f.run.id, f.ctx, { verdict });
    expect(verdict).not.toHaveBeenCalled();
    expect((await getVideoFor(f.user, f.video.id)).review).toMatchObject({ status: "pendiente", checkedEditRunId: next.id });
  });
});
