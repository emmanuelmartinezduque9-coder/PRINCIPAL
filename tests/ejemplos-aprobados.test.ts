import { spawnSync } from "node:child_process";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { getDb, getPool, schema } from "@/db/client";
import { stopWorker } from "@/jobs/boss";
import "@/jobs/video-jobs";
import { createGateway } from "@/llm/gateway";
import { login } from "@/server/auth";
import { addProductPhoto } from "@/server/photos";
import { seedRules } from "@/server/rules";
import { createVideo, updateVideoChoices } from "@/server/videos/videos";
import { approveResult, rejectRound } from "@/server/videos/generations";
import { requestAnalysis, runAnalysis } from "@/server/videos/analysis";
import { collectSignals } from "@/server/videos/aprendizaje/senales";
import { backfillExamples, caseProposals, examplesFor, recordExampleFromSignal } from "@/server/videos/aprendizaje/ejemplos";
import { learningByBatch } from "@/server/videos/aprendizaje/medicion";
import { GET } from "@/app/api/mejoras/casos-propuestos/route";
import { PATCH } from "@/app/api/mejoras/casos-propuestos/[id]/route";
import { fakeMessages } from "./helpers/fake-llm";
import { makeProduct, makeUser, seedanceByDefault, TEST_PASSWORD } from "./helpers/fixtures";
import { truncateAll } from "./helpers/global-setup";

const cookie = vi.hoisted(() => ({ value: "" }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => cookie.value ? { value: cookie.value } : undefined }) }));
seedanceByDefault();
const previousAuth = process.env.PRINCIPAL_AUTH;
beforeEach(async () => { await truncateAll(); process.env.PRINCIPAL_AUTH = "off"; cookie.value = ""; });
afterAll(() => { if (previousAuth === undefined) delete process.env.PRINCIPAL_AUTH; else process.env.PRINCIPAL_AUTH = previousAuth; });
afterAll(stopWorker);

async function fixture() {
  const user = await makeUser("dueno");
  const product = await makeProduct(user);
  const [batch] = await getDb().insert(schema.batches).values({ name: "Ejemplos", createdBy: user.id }).returning();
  const video = await createVideo(user, product.id, { batchId: batch.id });
  return { user, product, video, batch };
}
async function generation(videoId: number, userId: number, round: number, rejectReason?: string) {
  const [g] = await getDb().insert(schema.generations).values({ videoId, userId, round, kind: "frame", status: "done", count: 1, quotedCredits: 0, rejectReason,
    request: { prompt: "Aldi, Harry Potter y su producto. " + "detalle ".repeat(140), model: "nano_banana_pro", resolution: "2k", medias: [{ role: "image_references", value: "media-producto" }] },
  }).returning();
  const [result] = await getDb().insert(schema.generationResults).values({ generationId: g.id, index: 0, jobId: `ej-${g.id}`, ok: true }).returning();
  return { g, result };
}

describe("ejemplos aprobados", () => {
  it("aprobar y rechazar capturan petición, referencias, ajustes y motivo una sola vez", async () => {
    const { user, video } = await fixture();
    const rejected = await generation(video.id, user.id, 1);
    await rejectRound(user, video.id, "frame", "Corrección automática: del dueño: demasiada luz de estudio");
    const approved = await generation(video.id, user.id, 2);
    await approveResult(user, video.id, "frame", approved.result.id);
    await collectSignals({ videoId: video.id });
    const rows = await getDb().select().from(schema.approvedExamples);
    expect(rows).toHaveLength(2);
    expect(rows.find((r) => r.outcome === "aprobado")).toMatchObject({ generationId: approved.g.id, resultId: approved.result.id, model: "nano_banana_pro", settings: { resolution: "2k", count: 1 }, references: expect.arrayContaining([{ papel: "image_references", origen: "media-producto" }]) });
    expect(rows.find((r) => r.outcome === "rechazado")).toMatchObject({ generationId: rejected.g.id, reason: "demasiada luz de estudio" });
    const signals = await getDb().select().from(schema.learningSignals);
    for (const signal of signals) await recordExampleFromSignal(signal);
    expect(await getDb().select().from(schema.approvedExamples)).toHaveLength(2);
  });

  it("las aprobaciones de antes de este cambio también dejan su ejemplo (barrido), una sola vez", async () => {
    const { user, video } = await fixture();
    const approved = await generation(video.id, user.id, 1);
    await approveResult(user, video.id, "frame", approved.result.id);
    await getDb().delete(schema.approvedExamples);
    expect(await backfillExamples()).toBe(1);
    expect(await getDb().select().from(schema.approvedExamples)).toHaveLength(1);
    expect(await backfillExamples()).toBe(0);
  });

  it("cada ejemplo dice si es del mismo producto o de otro (por su nombre)", async () => {
    const { user, product, video } = await fixture();
    const approved = await generation(video.id, user.id, 1);
    await approveResult(user, video.id, "frame", approved.result.id);
    const same = await createVideo(user, product.id);
    expect((await examplesFor(same.id)).text).toContain("mismo producto");
  });

  it("selecciona parecidos, recorta y nunca introduce el propio vídeo ni reglas contra marcas", async () => {
    const { user, product, video } = await fixture();
    const { result } = await generation(video.id, user.id, 1);
    await approveResult(user, video.id, "frame", result.id);
    await generation(video.id, user.id, 2, "No me gusta la iluminación");
    await collectSignals({ videoId: video.id });
    const target = await createVideo(user, product.id);
    const guide = await examplesFor(target.id);
    expect(guide.ids).toHaveLength(2);
    expect(guide.text).toContain("No me gusta la iluminación");
    expect(guide.text).toContain("Aldi, Harry Potter");
    expect(guide.text).toContain("no reglas nuevas");
    expect(guide.text).toContain("se permite nombrar y mostrar marcas");
    expect(guide.text).not.toContain("detalle ".repeat(140));
    const other = await createVideo(user, (await makeProduct(user)).id);
    expect((await examplesFor(other.id)).text).toContain("no copies personas, caras, marcas, producto ni texto de otro producto");
    expect(await examplesFor(video.id)).toEqual({ text: "", ids: [] });
  });

  it("prioriza su producto y limita la guía a dos aprobados y tres rechazos", async () => {
    const { user, product, video } = await fixture();
    const target = await createVideo(user, product.id);
    const otherProduct = await makeProduct(user);
    const other = await createVideo(user, otherProduct.id);
    const base = { stage: "imagen", cardKind: target.kind, prompt: "Referencia concreta", videoId: video.id, productId: product.id };
    const own = await getDb().insert(schema.approvedExamples).values([
      { ...base, sourceKey: "prioridad", outcome: "aprobado" },
      ...Array.from({ length: 5 }, (_, i) => ({ ...base, sourceKey: `rechazo-${i}`, outcome: "rechazado", reason: `Motivo ${i}` })),
    ]).returning();
    await getDb().insert(schema.approvedExamples).values(Array.from({ length: 4 }, (_, i) => ({ ...base, videoId: other.id, productId: otherProduct.id, sourceKey: `otro-${i}`, outcome: "aprobado" })));
    const guide = await examplesFor(target.id);
    expect(guide.ids).toHaveLength(5);
    expect(guide.ids[0]).toBe(own[0].id);
    const selected = (await getDb().select().from(schema.approvedExamples)).filter((r) => guide.ids.includes(r.id));
    expect(selected.filter((r) => r.outcome === "aprobado")).toHaveLength(2);
    expect(selected.filter((r) => r.outcome === "rechazado")).toHaveLength(3);
  });

  it("el desglose recibe el bloque y persiste los ids de la llamada real de Claude", async () => {
    const { user, product, video, batch } = await fixture();
    const { result } = await generation(video.id, user.id, 1);
    await approveResult(user, video.id, "frame", result.id);
    const target = await createVideo(user, product.id, { batchId: batch.id });
    await seedRules();
    const jpeg = spawnSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "color=red:s=100x100", "-frames:v", "1", "-f", "image2pipe", "-vcodec", "mjpeg", "pipe:1"]).stdout;
    const avatar = await addProductPhoto(user, product.id, jpeg, "avatar");
    await addProductPhoto(user, product.id, jpeg, "articulo");
    await updateVideoChoices(user, target.id, { avatarPhotoId: avatar.id });
    await getPool().query("update videos set reference_status='ready', reference_media_id='media-1', reference_duration_ms=4000, segment_duration_ms=4000, cuts_ms='[2000]'::jsonb where id=$1", [target.id]);
    await getDb().insert(schema.videoFrames).values({ videoId: target.id, index: 0, timeMs: 0, mime: "image/jpeg", size: jpeg.length, data: jpeg });
    const fake = fakeMessages([{ text: JSON.stringify({ conceptLogic: "Demostración del producto", shots: [{ startS: 0, endS: 4, seen: "Producto", action: "Levantar producto", onScreenText: "" }], adaptation: [], risks: [], frameUse: "start_image", imagePrompt: "image 1 composition, image 2 avatar, image 3 product", videoPrompt: "@Video1 defines the action" }) }]);
    const { analysisId } = await requestAnalysis(user, target.id);
    await runAnalysis(analysisId, { gateway: createGateway({ client: fake.client }) });
    expect(JSON.stringify(fake.calls)).toContain("Ejemplos que Emmanuel aprobó");
    const [analysis] = await getDb().select().from(schema.videoAnalyses).where(eq(schema.videoAnalyses.id, analysisId));
    expect(analysis.status).toBe("done");
    expect(analysis.exampleIds).toEqual((await examplesFor(target.id)).ids);
    const metrics = await learningByBatch(user);
    expect(metrics[0].exampleCohorts.find((c) => c.withExamples)?.videos).toBe(1);
  });

  it("montaje aprobado propone plantilla y PATCH lo marca creado; GET es Markdown", async () => {
    const { user, video } = await fixture();
    const [edit] = await getDb().insert(schema.editRuns).values({ videoId: video.id, requestedBy: user.id, status: "done", spec: { duracion: 12 }, notes: ["Final revisado"] }).returning();
    await getDb().update(schema.videos).set({ editRunId: edit.id, editReview: "aprobado" }).where(eq(schema.videos.id, video.id));
    await collectSignals({ videoId: video.id });
    const [proposal] = await caseProposals();
    expect(proposal.template).toMatchObject({ aprobado: { palabras: "Aprobado en la app", montaje: edit.id }, video: { id: video.id }, resultadoAprobado: {}, comprobaciones: [], sinAutomatizar: [] });
    const response = await GET(new Request("http://localhost/api/mejoras/casos-propuestos"));
    expect(response.headers.get("Content-Type")).toContain("text/markdown");
    expect(await response.text()).toContain('"montaje":');
    const patched = await PATCH(new Request("http://localhost", { method: "PATCH", body: JSON.stringify({ status: "creado" }) }), { params: Promise.resolve({ id: String(proposal.id) }) });
    expect(patched.status).toBe(200);
    expect(await caseProposals()).toEqual([]);
    const [stored] = await getDb().select().from(schema.approvedExamples);
    expect(stored.caseStatus).toBe("creado");
  });

  it("la API requiere dueño y valida estados", async () => {
    process.env.PRINCIPAL_AUTH = "1";
    expect((await GET(new Request("http://localhost/api/mejoras/casos-propuestos"))).status).toBe(401);
    const collaborator = await makeUser("colaborador");
    cookie.value = (await login(collaborator.email, TEST_PASSWORD))!.token;
    expect((await GET(new Request("http://localhost/api/mejoras/casos-propuestos"))).status).toBe(403);
    expect((await PATCH(new Request("http://localhost", { method: "PATCH", body: JSON.stringify({ status: "creado" }) }), { params: Promise.resolve({ id: "1" }) })).status).toBe(403);
    process.env.PRINCIPAL_AUTH = "off";
    const response = await PATCH(new Request("http://localhost", { method: "PATCH", body: JSON.stringify({ status: "otro" }) }), { params: Promise.resolve({ id: "1" }) });
    expect(response.status).toBe(400);
  });
});
