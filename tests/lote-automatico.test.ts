import { createVariant } from "@/server/variants";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createFakeHiggsfield, type FakeHiggsfield } from "@/connectors/higgsfield/fake";
import { getPool } from "@/db/client";
import { stopWorker } from "@/jobs/boss";
import "@/jobs/video-jobs";
import { createGateway } from "@/llm/gateway";
import { login, resetLoginAttempts, type AuthUser } from "@/server/auth";
import { addProductPhoto } from "@/server/photos";
import type { Product } from "@/server/products";
import { seedRules } from "@/server/rules";
import { runAnalysis, type Analysis } from "@/server/videos/analysis";
import { addVideoToBatch, createBatch, getBatchFor } from "@/server/videos/batches";
import { approveFrame, rejectFrame } from "@/server/videos/frame";
import { finalizeGeneration, NO_CREDITS, requestGeneration, submitGeneration, TIMED_OUT, type GenDeps } from "@/server/videos/generations";
import {
  advanceBatch,
  advanceRunningBatches,
  includeBatchVideo,
  approveAllFrames,
  AUTO_PARALLEL,
  autoView,
  batchQuestions,
  answerQuestion,
  confirmBatch,
  onBatchReady,
  quoteBatch,
  resumeBatch,
  sendBatch,
  stageOf,
  MAX_BLOCKED_RETRIES,
} from "@/server/videos/lote";
import { getVideoFor, manifestRefsFor, type Video } from "@/server/videos/videos";
import { clipManifest } from "@/server/videos/manifest";
import { downloadableClip } from "@/server/videos/clip";
import { POST as enviarRoute } from "@/app/api/lotes/[id]/enviar/route";
import { fakeMessages, fakeMessagesWithPlan, type FakeCall } from "./helpers/fake-llm";
import { makeProduct, makeUser, TEST_PASSWORD, seedanceByDefault } from "./helpers/fixtures";
import { truncateAll } from "./helpers/global-setup";
import { instantPinterest } from "./helpers/pinterest";

const cookie = vi.hoisted(() => ({ value: undefined as string | undefined }));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (name === "pr_sesion" && cookie.value ? { name, value: cookie.value } : undefined),
  }),
}));

/**
 * «Enviar lote» de principio a fin con Claude y Higgsfield simulados. Precios del simulado: cada
 * imagen 2 créditos y cada clip de 6 s a 480p, 18 créditos. Estas pruebas usan un lote de los de
 * «Confirmar» que pide 2 imágenes por vídeo (4 créditos); el lote nuevo (1 imagen, sin confirmar)
 * va en «Flujo automático del lote», al final.
 */

const failover = vi.hoisted(() => ({ next: null as null | { outcome: string } }));
vi.mock("@/server/videos/higgsfield-failover", async (original) => {
  const real = await original<typeof import("@/server/videos/higgsfield-failover")>();
  return { ...real, switchAccountForCredits: async (userId: number) => failover.next ?? real.switchAccountForCredits(userId) };
});

const FRAME = 4;
const CLIP = 18;
/** La previsión de Topaz a 1080p de un clip de 6 s (`upscaleEstimate`): va en la previsión del clip. */
const UPSCALE = 2;
const CLIP_EST = CLIP + UPSCALE;

const REPLY: Analysis = {
  conceptLogic: "El producto resuelve en un gesto lo que antes costaba un rato.",
  shots: [{ startS: 0, endS: 6, seen: "Mujer con una botella", action: "La levanta", onScreenText: "" }],
  adaptation: [],
  risks: [],
  frameUse: "start_image",
  imagePrompt: "Image 1 sets the composition and the framing. The woman is the person from image 2. She holds the bottle from image 3 at chest height.",
  videoPrompt:
    "@Video1 gives only the camera movement, the rhythm and the action. @Image1 is the first frame. The woman is @Image2. The bottle is @Image3.",
};

let dir: string;
let jpeg: Buffer;
let mp4: Buffer;
let fake: FakeHiggsfield;
let deps: GenDeps;
let ana: AuthUser;
let luis: AuthUser;
let producto: Product;
let avatar: number;

function ffmpeg(args: string[]): void {
  const made = spawnSync("ffmpeg", ["-v", "error", "-y", ...args]);
  if (made.status !== 0) throw new Error(made.stderr.toString());
}


// Pruebas del flujo de Seedance (antes de poder elegir el modelo del clip).
seedanceByDefault();
beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "prueba-lote-auto-"));
  ffmpeg(["-f", "lavfi", "-i", "color=c=red:s=360x640", "-frames:v", "1", path.join(dir, "foto.jpg")]);
  ffmpeg(["-f", "lavfi", "-i", "color=c=blue:s=360x640:r=30:d=1", "-c:v", "libx264", "-pix_fmt", "yuv420p", path.join(dir, "clip.mp4")]);
  jpeg = fs.readFileSync(path.join(dir, "foto.jpg"));
  mp4 = fs.readFileSync(path.join(dir, "clip.mp4"));
});

afterAll(async () => {
  fs.rmSync(dir, { recursive: true, force: true });
  await stopWorker();
});

beforeEach(async () => {
  failover.next = null;
  await truncateAll();
  // Regla fija: la imagen lleva siempre Pinterest; aquí se resuelve al momento con una foto.
  instantPinterest(() => jpeg);
  resetLoginAttempts();
  delete process.env.PRINCIPAL_AUTH;
  cookie.value = undefined;
  await seedRules();
  fake = createFakeHiggsfield();
  const fakeFetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    return new Response(new Uint8Array(url.endsWith(".mp4") ? mp4 : jpeg), { status: 200 });
  }) as typeof fetch;
  deps = { higgsfield: fake.port, fetch: fakeFetch };
  await makeUser("dueno");
  ana = await makeUser("colaborador");
  luis = await makeUser("colaborador");
  producto = await makeProduct(ana, { name: "BrilloMax" });
  await addProductPhoto(ana, producto.id, jpeg, "articulo");
  avatar = (await addProductPhoto(ana, producto.id, Buffer.concat([jpeg, Buffer.from("avatar")]), "avatar")).id;
});

// ───────────────────────── Ayudas ─────────────────────────

/** Referencia lista (6 s) como la dejaría la preparación. */
async function readyReference(videoId: number): Promise<void> {
  await getPool().query(
    "update videos set reference_status = 'ready', reference_media_id = $2, reference_duration_ms = 6000, segment_duration_ms = 6000, cuts_ms = '[]'::jsonb where id = $1",
    [videoId, `ref-${videoId}`],
  );
  await getPool().query("insert into video_frames (video_id, index, time_ms, mime, size, data) values ($1, 0, 0, 'image/jpeg', $2, $3)", [
    videoId,
    jpeg.length,
    jpeg,
  ]);
}

/** Un lote de Ana con `n` vídeos con su referencia lista y el avatar elegido. */
async function batchWith(n: number, options: { avatar?: boolean; automatic?: boolean } = {}): Promise<{ batchId: number; videos: Video[] }> {
  const batch = await createBatch(ana, "Lote", { autoAnalyze: false });
  // Por defecto, un lote de los de «Confirmar» con 2 imágenes por vídeo (las cifras de estas pruebas).
  if (!options.automatic) await getPool().query("update batches set auto_confirm = false, frame_count = 2 where id = $1", [batch.id]);
  const videos: Video[] = [];
  for (let i = 0; i < n; i++) {
    const video = await addVideoToBatch(ana, batch.id, { productId: producto.id, avatarPhotoId: avatar, avatarMode: "elegido" });
    // Sin elegir todavía (como un vídeo suelto de un producto sin avatar habitual).
    if (options.avatar === false && i === 0) await getPool().query("update videos set avatar_photo_id = null where id = $1", [video.id]);
    await readyReference(video.id);
    videos.push(video);
  }
  return { batchId: batch.id, videos };
}

/** Ejecuta con Claude simulado los desgloses en cola (lo que haría `video.desglose`), con estas respuestas por vídeo. */
async function runQueuedAnalyses(replyFor: (videoId: number) => Analysis = () => REPLY, checkVariant = false): Promise<FakeCall[]> {
  const { rows } = await getPool().query("select id, video_id as \"videoId\" from video_analyses where status = 'queued' order by id");
  const all: FakeCall[] = [];
  for (const row of rows as Array<{ id: number; videoId: number }>) {
    // Con texto en la tarjeta (p. ej. una respuesta del sistema), la llamada del plan va antes y se responde sola.
    const { client, calls } = fakeMessagesWithPlan([{ text: JSON.stringify(replyFor(row.videoId)), usage: { inputTokens: 1000, outputTokens: 500 } }, ...(checkVariant ? [{ text: JSON.stringify({ matches: true, problem: null }) }] : [])]);
    await runAnalysis(row.id, { gateway: createGateway({ client }) });
    all.push(...calls);
  }
  return all;
}

const generations = async () =>
  (
    await getPool().query(
      "select id, video_id as \"videoId\", kind, status, quoted_credits as \"quotedCredits\", round from generations order by id",
    )
  ).rows as Array<{ id: number; videoId: number; kind: string; status: string; quotedCredits: number; round: number }>;

const active = async () => (await generations()).filter((g) => ["intent", "submitting", "submitted", "unknown"].includes(g.status));

/** Envía las apuntadas (`video.enviar`) y termina en el simulado las enviadas (`video.finalizar`). */
async function sendAndFinish(): Promise<void> {
  for (const g of await generations()) if (g.status === "intent") await submitGeneration(g.id, deps);
  for (const g of await generations()) {
    if (g.status !== "submitted") continue;
    const { rows } = await getPool().query("select job_ids as \"jobIds\" from generations where id = $1", [g.id]);
    for (const jobId of rows[0].jobIds as string[]) {
      const url = g.kind === "frame" ? `https://cdn.test/${jobId}.png` : `https://d8j0ntlcm91z4.cloudfront.net/${jobId}.mp4`;
      fake.state.jobs[jobId] = { jobId, status: "done", failure: null, error: null, urls: [url] };
    }
    await finalizeGeneration(g.id, deps);
  }
}

const statusOf = async (batchId: number) => (await getBatchFor(ana, batchId)).status;

/** Primera candidata de la última imagen del vídeo. */
async function firstCandidate(videoId: number): Promise<number> {
  const { rows } = await getPool().query(
    "select r.id from generation_results r join generations g on g.id = r.generation_id where g.video_id = $1 and g.kind = 'frame' order by g.id desc, r.index limit 1",
    [videoId],
  );
  return rows[0].id;
}

/** Envía el lote, desglosa (sin preguntas) y confirma el presupuesto que da. */
async function sentAndConfirmed(n: number): Promise<{ batchId: number; videos: Video[] }> {
  const made = await batchWith(n);
  await sendBatch(ana, made.batchId);
  await runQueuedAnalyses();
  const quote = await quoteBatch(ana, made.batchId, deps);
  await confirmBatch(ana, made.batchId, { expectedCredits: quote.total }, deps);
  return made;
}

/** Avanza (con el Higgsfield simulado) y envía/termina, hasta `times` vueltas. */
async function cycle(batchId: number, times = 1): Promise<void> {
  for (let i = 0; i < times; i++) {
    await advanceBatch(batchId, deps);
    expect((await active()).length).toBeLessThanOrEqual(AUTO_PARALLEL);
    await sendAndFinish();
  }
}

async function committed(batchId: number): Promise<number> {
  const { rows } = await getPool().query(
    "select coalesce(sum(g.credits_spent), 0)::int as total from generations g join videos v on v.id = g.video_id where v.batch_id = $1 and g.status <> 'not_sent'",
    [batchId],
  );
  return rows[0].total;
}

// ───────────────────────── Estados ─────────────────────────

describe("pausas por algo interno", () => {
  it("una pausa antigua por un prompt interno se quita sola y el lote vuelve a donde estaba; una de saldo no", async () => {
    const prompt = await createBatch(ana, "Prompt");
    const saldo = await createBatch(ana, "Saldo");
    const pause = (reason: string, kind: string) => JSON.stringify({ kind, reason, from: "clips", extraCredits: 0, videoId: null, kindOf: "clip", quoted: null });
    await getPool().query("update batches set status = 'pausado', pause = $2::jsonb where id = $1", [prompt.id, pause("Video 2: Falta decir para qué sirve image [4].", "fallo")]);
    await getPool().query("update batches set status = 'pausado', pause = $2::jsonb where id = $1", [saldo.id, pause(NO_CREDITS, "saldo")]);
    await advanceRunningBatches(deps);
    // Sin vídeos, al reanudarse sigue avanzando (aquí hasta «listo»): lo que cuenta es que ya no está en pausa.
    expect((await getBatchFor(ana, prompt.id)).status).not.toBe("pausado");
    expect((await getBatchFor(ana, prompt.id)).pause).toBeNull();
    expect((await getBatchFor(ana, saldo.id)).status).toBe("pausado");
  });

  it("una pausa del dueño (sin tipo, como la del lote 10) nunca se reanuda sola", async () => {
    const owner = await createBatch(ana, "Parado");
    const pause = { from: "revision_imagenes", kindOf: null, quoted: null, reason: "Parado por Emmanuel: no hacer un clip por sitio.", videoId: null, extraCredits: 0 };
    await getPool().query("update batches set status = 'pausado', pause = $2::jsonb where id = $1", [owner.id, JSON.stringify(pause)]);
    await advanceRunningBatches(deps);
    await advanceRunningBatches(deps);
    expect((await getBatchFor(ana, owner.id)).status).toBe("pausado");
    expect((await getBatchFor(ana, owner.id)).pause).toMatchObject({ reason: pause.reason });
  });

  it("«Saltar» en una pausa por un prompt interno no saca el vídeo; «Volver a incluir» devuelve uno saltado", async () => {
    const { batchId, videos } = await batchWith(1);
    const pause = { kind: "fallo", reason: "Video 1: Falta decir para qué sirve image [4].", from: "clips", extraCredits: 0, videoId: videos[0].id, kindOf: "clip", quoted: null };
    await getPool().query("update batches set status = 'pausado', pause = $2::jsonb where id = $1", [batchId, JSON.stringify(pause)]);
    await resumeBatch(ana, batchId, { skip: true });
    expect((await getVideoFor(ana, videos[0].id)).autoSkipped).toBe(false);
    await getPool().query("update videos set auto_skipped = true where id = $1", [videos[0].id]);
    await includeBatchVideo(ana, batchId, videos[0].id);
    expect((await getVideoFor(ana, videos[0].id)).autoSkipped).toBe(false);
  });
});

describe("estados del envío", () => {
  it("borrador → preguntas → imágenes → revisión → clips → listo, sin molestar entre medias", async () => {
    const ready: number[] = [];
    onBatchReady(async (id) => void ready.push(id));
    const { batchId, videos } = await batchWith(3);
    expect(await statusOf(batchId)).toBe("borrador");

    await sendBatch(ana, batchId);
    expect(await statusOf(batchId)).toBe("preguntas");
    // Un desglose por vídeo, pedido al enviar.
    expect((await getPool().query("select count(*)::int as n from video_analyses where status = 'queued'")).rows[0].n).toBe(3);
    let auto = await autoView(ana, await getBatchFor(ana, batchId));
    expect(auto.readyToConfirm).toBe(false);

    await runQueuedAnalyses();
    // Sin preguntas: directo al presupuesto.
    expect(await batchQuestions(ana, batchId)).toEqual([]);
    auto = await autoView(ana, await getBatchFor(ana, batchId));
    expect(auto).toMatchObject({ readyToConfirm: false, questions: 0, total: 3 });

    const quote = await quoteBatch(ana, batchId, deps);
    expect(quote).toMatchObject({ frames: 0, clips: 0, total: 0, balance: null });
    await confirmBatch(ana, batchId, { expectedCredits: quote.total }, deps);
    const confirmed = await getBatchFor(ana, batchId);
    expect(confirmed).toMatchObject({ status: "imagenes", budgetCredits: null });
    expect(confirmed.estimates).toBeNull();

    // Imágenes: todas a la vez.
    await advanceBatch(batchId, deps);
    expect((await active()).map((g) => g.kind)).toEqual(["frame", "frame", "frame"]);
    await sendAndFinish();
    await cycle(batchId);
    expect((await generations()).filter((g) => g.kind === "frame" && g.status === "done")).toHaveLength(3);
    await advanceBatch(batchId, deps);
    expect(await statusOf(batchId)).toBe("revision_imagenes");

    for (const video of videos) await approveFrame(ana, video.id, await firstCandidate(video.id));
    await advanceBatch(batchId, deps);
    expect(await statusOf(batchId)).toBe("clips");
    // Los 3 clips a la vez: con ellos hechos, el siguiente avance deja el lote `listo`.
    expect((await active()).map((g) => g.kind)).toEqual(["clip", "clip", "clip"]);
    await sendAndFinish();
    await advanceBatch(batchId, deps);
    // Con los clips hechos, la subida a 1080p de los 3 (Topaz) antes de dar el lote por listo.
    expect(await statusOf(batchId)).toBe("clips");
    expect((await active()).map((g) => g.kind)).toEqual(["upscale", "upscale", "upscale"]);
    await sendAndFinish();
    await advanceBatch(batchId, deps);
    // `listo` y enseguida el montaje (`onBatchReady`): cada vídeo entra en la cola de la nube (sin Mac).
    expect(await statusOf(batchId)).toBe("listo");
    expect(ready).toEqual([batchId]);
    for (const video of videos) expect((await getVideoFor(ana, video.id)).editStatus).toBe("en_marcha");
    expect((await generations()).filter((g) => g.kind === "clip" && g.status === "done")).toHaveLength(3);
    // 3 imágenes, 3 clips y 3 subidas a 1080p: justo lo autorizado.
    expect(await committed(batchId)).toBe(3 * (FRAME + CLIP_EST));
  });

  it("enviar: solo quien creó el lote, una vez y con vídeos", async () => {
    const { batchId } = await batchWith(1);
    await expect(sendBatch(luis, batchId)).rejects.toMatchObject({ status: 404 });
    cookie.value = (await login(luis.email, TEST_PASSWORD))!.token;
    expect((await enviarRoute(new Request("http://localhost/x", { method: "POST" }), { params: Promise.resolve({ id: String(batchId) }) })).status).toBe(404);
    await sendBatch(ana, batchId);
    await expect(sendBatch(ana, batchId)).rejects.toMatchObject({ status: 409 });
    const empty = await createBatch(ana, "Vacío");
    await expect(sendBatch(ana, empty.id)).rejects.toMatchObject({ status: 400 });
    // Ya presupuestado no admite vídeos nuevos.
    await runQueuedAnalyses();
    await confirmBatch(ana, batchId, { expectedCredits: FRAME + CLIP_EST }, deps);
    await expect(addVideoToBatch(ana, batchId, { productId: producto.id, avatarPhotoId: avatar, avatarMode: "elegido" })).rejects.toMatchObject({ status: 409 });
  });

  it("el estado de cada generación: pedir, en marcha, fallida (pausa) o pedir de nuevo tras «Continuar»", () => {
    const at = new Date("2026-11-22T10:00:00Z");
    const before = new Date("2026-11-22T09:00:00Z");
    const after = new Date("2026-11-22T11:00:00Z");
    const g = (status: string, extra: { rejectReason?: string; finishedAt?: Date } = {}) => ({
      status,
      rejectReason: extra.rejectReason ?? null,
      finishedAt: extra.finishedAt ?? null,
      intentAt: before,
    });
    expect(stageOf([], false, at)).toBe("need");
    expect(stageOf([g("submitted")], false, at)).toBe("busy");
    expect(stageOf([g("unknown")], false, at)).toBe("busy");
    expect(stageOf([g("done")], false, at)).toBe("done");
    expect(stageOf([g("done")], true, at)).toBe("approved");
    expect(stageOf([g("done", { rejectReason: "No" })], false, at)).toBe("correction");
    expect(stageOf([g("done", { rejectReason: "No" }), g("done", { rejectReason: "No" }), g("done", { rejectReason: "No" })], false, at)).toBe("correction");
    expect(stageOf([g("failed", { finishedAt: after })], false, at)).toBe("failed");
    expect(stageOf([g("not_sent", { finishedAt: after })], false, at)).toBe("failed");
    expect(stageOf([g("not_sent", { finishedAt: before })], false, at)).toBe("need");
  });
});

// ───────────────────────── Preguntas ─────────────────────────

describe("preguntas del lote", () => {
  it("nunca enseña preguntas que el lote resuelve solo (quién sale, las de Claude, riesgos): solo las obligatorias", async () => {
    const { batchId, videos } = await batchWith(2, { avatar: false });
    await sendBatch(ana, batchId);
    // Aunque Claude devuelva preguntas o riesgos, y aunque falte elegir quién sale, no se pregunta nada.
    await runQueuedAnalyses(() => ({
      ...REPLY,
      questions: [{ id: "luz", text: "¿Cocina de día o de noche?", options: ["día", "noche"] }],
      risks: [{ kind: "funcion_inexistente", detail: "El producto no pulveriza." }],
    }));
    expect(await batchQuestions(ana, batchId)).toEqual([]);
    await advanceBatch(batchId, deps);
    expect(await batchQuestions(ana, batchId)).toEqual([]);
    // Quién sale se resolvió solo.
    expect(["automatico", "sin_sustitucion"]).toContain((await getVideoFor(ana, videos[0].id)).avatarMode);
  });

  it("un clip vencido por tiempo que Higgsfield aún puede entregar se espera: ni se regenera (pagar dos veces) ni saca el vídeo", async () => {
    const { batchId, videos } = await batchWith(1, { automatic: true });
    await getPool().query("update batches set budget_credits = 1000 where id = $1", [batchId]);
    await sendBatch(ana, batchId);
    await runQueuedAnalyses();
    await advanceBatch(batchId, deps);
    await cycle(batchId, 2);
    await approveFrame(ana, videos[0].id, await firstCandidate(videos[0].id));
    await advanceBatch(batchId, deps);
    const clip = (await generations()).find((g) => g.kind.startsWith("clip"))!;
    await getPool().query(
      "update generations set status = 'failed', error = $2, finished_at = now(), recheck_until = now() + interval '6 hours' where id = $1",
      [clip.id, TIMED_OUT],
    );
    await advanceBatch(batchId, deps);
    expect((await generations()).filter((g) => g.kind.startsWith("clip"))).toHaveLength(1);
    expect((await getVideoFor(ana, videos[0].id)).autoSkipped).toBe(false);
    expect((await getBatchFor(ana, batchId)).pause).toBeNull();
  });

  it("un vídeo cuya referencia aún no ha llegado espera (no sale del lote); al llegar, sigue", async () => {
    const { batchId, videos } = await batchWith(2, { automatic: true });
    await getPool().query("update videos set reference_status = 'none', reference_media_id = null where id = $1", [videos[1].id]);
    await sendBatch(ana, batchId);
    await runQueuedAnalyses();
    await advanceBatch(batchId, deps);
    expect((await getVideoFor(ana, videos[1].id)).autoSkipped).toBe(false);
    // El otro vídeo no espera (orden del 30/11/2026): el lote sigue y la pregunta de la referencia queda a la vista.
    expect(await statusOf(batchId)).toBe("imagenes");
    expect((await batchQuestions(ana, batchId)).map((q) => [q.videoId, q.kind])).toEqual([[videos[1].id, "referencia"]]);
    // Uno que salió así antes de este arreglo vuelve solo en cuanto su referencia está lista.
    await getPool().query("update videos set auto_skipped = true, auto_stop = 'Falta el vídeo de referencia.' where id = $1", [videos[1].id]);
    await getPool().query("update videos set reference_status = 'ready', reference_media_id = $2 where id = $1", [videos[1].id, `ref-${videos[1].id}`]);
    await advanceRunningBatches(deps);
    expect((await getVideoFor(ana, videos[1].id)).autoSkipped).toBe(false);
  });

  it("una referencia que falló ya no saca el vídeo: queda su pregunta (con el enlace para subirla) y el otro vídeo sigue", async () => {
    const { batchId, videos } = await batchWith(2, { automatic: true });
    await getPool().query("update videos set reference_status = 'failed', reference_error = 'No se pudo preparar el vídeo de referencia.' where id = $1", [videos[1].id]);
    await sendBatch(ana, batchId);
    await runQueuedAnalyses();
    await advanceBatch(batchId, deps);
    expect((await getVideoFor(ana, videos[1].id)).autoSkipped).toBe(false);
    expect(await statusOf(batchId)).toBe("imagenes");
    const questions = await batchQuestions(ana, batchId);
    expect(questions.map((q) => [q.videoId, q.kind, q.text])).toEqual([[videos[1].id, "referencia", "No se pudo preparar el vídeo de referencia."]]);
    expect(questions[0].href).toContain(`/videos/${videos[1].id}`);
  });

  it("los vídeos que salieron por un fallo de la API de Claude vuelven solos y su imagen se suma a la revisión; un «Saltar» a mano no", async () => {
    const { batchId, videos } = await batchWith(4, { automatic: true });
    await sendBatch(ana, batchId);
    await runQueuedAnalyses();
    // El vídeo 3 salió por la API de Claude (lote 6, 24/11/2026); el 4 lo saltó él a mano.
    await getPool().query(
      "update videos set auto_skipped = true, auto_stop = 'El desglose falló 3 veces: La petición a Claude no es válida; avisa al dueño.' where id = $1",
      [videos[2].id],
    );
    await getPool().query("update video_analyses set status = 'failed', result = null, error = 'La petición a Claude no es válida; avisa al dueño.' where video_id = $1", [videos[2].id]);
    await getPool().query("update videos set auto_skipped = true, auto_stop = null where id = $1", [videos[3].id]);
    await advanceBatch(batchId, deps);
    await cycle(batchId, 2);
    expect(await statusOf(batchId)).toBe("revision_imagenes");


    await advanceRunningBatches(deps);
    const back = await getVideoFor(ana, videos[2].id);
    expect(back).toMatchObject({ autoSkipped: false, autoStop: null });
    expect((await getVideoFor(ana, videos[3].id)).autoSkipped).toBe(true);
    expect((await getBatchFor(ana, batchId)).budgetCredits).toBeNull();
    // Rehace su desglose y, con él, pide su imagen; el lote sigue en la revisión.
    await runQueuedAnalyses();
    await advanceBatch(batchId, deps);
    expect((await active()).map((g) => [g.videoId, g.kind])).toEqual([[videos[2].id, "frame"]]);
    expect(await statusOf(batchId)).toBe("revision_imagenes");
    expect((await getBatchFor(ana, batchId)).pause).toBeNull();
  });

  it("la pregunta de un vídeo no para a los demás: el lote genera la imagen del vídeo listo (lote 41, 04/12/2026)", async () => {
    const { batchId, videos } = await batchWith(2, { automatic: true });
    await sendBatch(ana, batchId);
    const { rows } = await getPool().query("select id, video_id from video_analyses where status = 'queued' and video_id = $1", [videos[1].id]);
    for (const row of rows as Array<{ id: number }>) {
      const { client } = fakeMessages([{ text: JSON.stringify(REPLY), usage: { inputTokens: 10, outputTokens: 10 } }]);
      await runAnalysis(row.id, { gateway: createGateway({ client }) });
    }
    // El vídeo 0 sigue con su desglose en cola; el 1 ya está listo.
    await advanceBatch(batchId, deps);
    expect(await statusOf(batchId)).toBe("imagenes");
    await advanceBatch(batchId, deps);
    expect((await active()).some((g) => g.videoId === videos[1].id && g.kind === "frame")).toBe(true);
  });

  it("un desglose que falla se repite solo (sin preguntar) y, agotados los intentos, espera sin sacar el vídeo", async () => {
    const { batchId, videos } = await batchWith(2, { automatic: true });
    await sendBatch(ana, batchId);
    const fail = async () => {
      const { rows } = await getPool().query("select id, video_id from video_analyses where status = 'queued' order by id");
      for (const row of rows as Array<{ id: number; video_id: number }>) {
        const reply = row.video_id === videos[0].id ? "esto no es JSON" : JSON.stringify(REPLY);
        const { client } = fakeMessages([{ text: reply, usage: { inputTokens: 10, outputTokens: 10 } }]);
        await runAnalysis(row.id, { gateway: createGateway({ client }) }).catch(() => {});
      }
    };
    await fail();
    await advanceBatch(batchId, deps);
    expect(await batchQuestions(ana, batchId)).toEqual([]);
    // Se ha vuelto a pedir solo.
    expect((await getPool().query("select count(*)::int as n from video_analyses where status = 'queued' and video_id = $1", [videos[0].id])).rows[0].n).toBe(1);
    for (let i = 0; i < 3; i++) {
      await fail();
      await advanceBatch(batchId, deps);
    }
    // Agotados: sigue en el lote, esperando; nada de preguntas. El otro vídeo no lo espera (04/12/2026): el lote
    // ya genera su imagen.
    expect((await getVideoFor(ana, videos[0].id)).autoSkipped).toBe(false);
    expect(await batchQuestions(ana, batchId)).toEqual([]);
    expect(await statusOf(batchId)).toBe("imagenes");
  });
});

// ───────────────────────── Dinero ─────────────────────────

describe("presupuesto y dinero", () => {
  it("confirma y pide imágenes sin cotizaciones, estimaciones ni saldo previo", async () => {
    const { batchId } = await batchWith(2);
    await sendBatch(ana, batchId);
    await runQueuedAnalyses();
    const quoteImages = vi.spyOn(fake.port, "quoteImages").mockRejectedValue(new Error("Prohibido cotizar"));
    const quoteVideo = vi.spyOn(fake.port, "quoteVideo").mockRejectedValue(new Error("Prohibido cotizar"));
    const balance = vi.spyOn(fake.port, "balance").mockRejectedValue(new Error("Prohibido consultar saldo"));
    await confirmBatch(ana, batchId, { expectedCredits: 0 }, deps);
    await advanceBatch(batchId, deps);
    await sendAndFinish();
    expect((await generations()).map((g) => [g.kind, g.status])).toEqual([["frame", "done"], ["frame", "done"]]);
    expect(await getBatchFor(ana, batchId)).toMatchObject({ budgetCredits: null, estimates: null, pause: null });
    expect(quoteImages).not.toHaveBeenCalled(); expect(quoteVideo).not.toHaveBeenCalled(); expect(balance).not.toHaveBeenCalled();
  });

  it("un presupuesto histórico de cero no frena el lote", async () => {
    const { batchId } = await sentAndConfirmed(2);
    await getPool().query("update batches set budget_credits = 0 where id = $1", [batchId]);
    await advanceBatch(batchId, deps);
    expect((await getBatchFor(ana, batchId)).pause).toBeNull();
    expect((await active()).map((g) => g.kind)).toEqual(["frame", "frame"]);
  });

  it("un rechazo del dueño no regenera solo ni pausa por presupuesto: espera su corrección", async () => {
    const { batchId, videos } = await sentAndConfirmed(2);
    await cycle(batchId, 2);
    expect(await statusOf(batchId)).toBe("revision_imagenes");
    await approveFrame(ana, videos[1].id, await firstCandidate(videos[1].id));
    await rejectFrame(ana, videos[0].id, "La botella sale torcida");
    await advanceBatch(batchId, deps);
    // Nada a sus espaldas: ni imagen nueva, ni pausa, ni el vídeo fuera del lote.
    expect((await getBatchFor(ana, batchId)).pause).toBeNull();
    // El aprobado sigue con su clip; el rechazado no pide nada hasta que él escriba la corrección.
    expect((await generations()).filter((g) => g.videoId === videos[1].id && g.kind === "clip")).toHaveLength(1);
    expect((await generations()).filter((g) => g.videoId === videos[0].id && g.kind === "frame").map((g) => g.round)).toEqual([1]);
    expect((await getVideoFor(ana, videos[0].id)).autoSkipped).toBe(false);
  });

  // Lote 149 (16/12/2026): pasó a la cuenta nueva con 3318 créditos y aun así se paró con el aviso de saldo.
  it("sin créditos en una cuenta pero sí en otra: cambia y sigue solo, sin aviso ni «Continuar»", async () => {
    const { batchId } = await sentAndConfirmed(1);
    failover.next = { outcome: "busy" };
    fake.state.credits = 0;
    await advanceBatch(batchId, deps);
    for (const g of await active()) await submitGeneration(g.id, deps);
    // Otro trabajo suyo sigue en la cuenta anterior: espera, sin preguntar.
    expect(await getBatchFor(ana, batchId)).toMatchObject({ status: "imagenes", pause: null });
    failover.next = { outcome: "switched" };
    const later = async () => {
      await getPool().query("update generations set finished_at = now() - interval '10 minutes' where status = 'not_sent'");
      await advanceBatch(batchId, deps);
      for (const g of await active()) await submitGeneration(g.id, deps);
    };
    await later();
    expect(await getBatchFor(ana, batchId)).toMatchObject({ status: "imagenes", pause: null });
    fake.state.credits = 3318;
    await later();
    expect((await generations()).map((g) => g.status)).toEqual(["not_sent", "not_sent", "submitted"]);
    expect((await getPool().query("select 1 from generations where error = $1", [NO_CREDITS])).rowCount).toBe(0);
    expect(await getBatchFor(ana, batchId)).toMatchObject({ status: "imagenes", pause: null });
  });

  it("sin créditos al enviar: una pregunta, ningún reintento; recargar permite continuar", async () => {
    const { batchId } = await sentAndConfirmed(2);
    fake.state.credits = 0;
    await advanceBatch(batchId, deps);
    for (const g of await active()) await submitGeneration(g.id, deps);
    const batch = await getBatchFor(ana, batchId);
    expect(batch).toMatchObject({ status: "pausado", pause: { kind: "saldo", reason: NO_CREDITS, extraCredits: 0 } });
    expect(fake.calls.filter((c) => c.method === "submitImages")).toHaveLength(1);
    await advanceBatch(batchId, deps);
    for (const g of await active()) await submitGeneration(g.id, deps);
    expect(fake.calls.filter((c) => c.method === "submitImages")).toHaveLength(1);
    expect(fake.calls.filter((c) => /quote|balance/.test(c.method))).toHaveLength(0);
    fake.state.credits = 1000;
    await resumeBatch(ana, batchId, {});
    await advanceBatch(batchId, deps);
    await sendAndFinish();
    expect((await getBatchFor(ana, batchId)).pause).toBeNull();
  });

  it("un vídeo que falla en Higgsfield se repite solo; sin rondas, queda fuera y el resto sigue (sin pausa)", async () => {
    const { batchId, videos } = await sentAndConfirmed(2);
    await getPool().query("update batches set budget_credits = 1000 where id = $1", [batchId]);
    const failFirst = async () => {
      for (const g of await generations()) if (g.status === "intent") await submitGeneration(g.id, deps);
      for (const g of await generations()) {
        if (g.status !== "submitted" || g.videoId !== videos[0].id) continue;
        const { rows } = await getPool().query("select job_ids as \"jobIds\" from generations where id = $1", [g.id]);
        for (const jobId of rows[0].jobIds) fake.state.jobs[jobId] = { jobId, status: "failed", failure: null, error: "Error interno", urls: [] };
        await finalizeGeneration(g.id, deps);
      }
    };
    await advanceBatch(batchId, deps);
    await failFirst();
    await advanceBatch(batchId, deps);
    expect((await getBatchFor(ana, batchId)).pause).toBeNull();
    // Repetida sola: otra imagen del primero en marcha.
    expect((await active()).some((g) => g.videoId === videos[0].id && g.kind === "frame")).toBe(true);
    for (let i = 0; i < 3; i++) {
      await failFirst();
      await advanceBatch(batchId, deps);
    }
    // Sin rondas ya no se aparta en silencio (05/12/2026, paradas.ts): queda una pregunta visible de fallo con coste.
    const stopped = await getVideoFor(ana, videos[0].id);
    expect(stopped.autoSkipped).toBe(false);
    expect((await import("@/server/videos/paradas")).readStop(stopped.autoStop)?.type).toBe("fallo_con_coste");
    expect((await getBatchFor(ana, batchId)).pause).toBeNull();
    await sendAndFinish();
    await advanceBatch(batchId, deps);
    expect(await statusOf(batchId)).toBe("revision_imagenes");
  });
});

describe("una imagen aprobada por el dueño", () => {
  it("la aplicación no puede rechazarla sola; él sí (MuffelGrün vídeo 20, 08/12/2026)", async () => {
    const { batchId, videos } = await sentAndConfirmed(1);
    await cycle(batchId, 1);
    const approved = await firstCandidate(videos[0].id);
    await approveFrame(ana, videos[0].id, approved);
    const { rejectFrame, OWNER_APPROVED_FRAME } = await import("@/server/videos/frame");
    await expect(rejectFrame(ana, videos[0].id, "Corrección automática: otra imagen sin pósteres")).rejects.toThrow(OWNER_APPROVED_FRAME);
    expect((await getVideoFor(ana, videos[0].id)).approvedFrameResultId).toBe(approved);
    await rejectFrame(ana, videos[0].id, "No me gusta la luz");
    expect((await getVideoFor(ana, videos[0].id)).approvedFrameResultId).toBeNull();
  });
});

describe("clip bloqueado por el filtro de Higgsfield", () => {
  const blockClip = async (id: number) => {
    await submitGeneration(id, deps);
    const { rows } = await getPool().query("select job_ids as \"jobIds\" from generations where id = $1", [id]);
    for (const jobId of rows[0].jobIds) fake.state.jobs[jobId] = { jobId, status: "failed", failure: "ip_detected", error: null, urls: [] };
    await finalizeGeneration(id, deps);
  };

  it("no pausa ni espera al dueño: repite el clip con el prompt reescrito y la MISMA imagen aprobada; al agotarlos pregunta UNA vez y su imagen aprobada nunca se rechaza sola (órdenes de Emmanuel, 30/11 y 08/12/2026)", async () => {
    const { batchId, videos } = await sentAndConfirmed(1);
    await getPool().query("update batches set budget_credits = 1000 where id = $1", [batchId]);
    await cycle(batchId, 1);
    const approved = await firstCandidate(videos[0].id);
    await approveFrame(ana, videos[0].id, approved);
    await advanceBatch(batchId, deps);
    const clips = async () => (await generations()).filter((g) => g.kind === "clip");
    await blockClip((await clips())[0].id);
    expect((await getPool().query("select credits_spent as c from generations where id = $1", [(await clips())[0].id])).rows[0].c).toBe(0);

    // Bloqueos 1 y 2: la imagen sigue aprobada, el desglose se rehace con la indicación y el clip sale solo.
    for (let n = 1; n <= MAX_BLOCKED_RETRIES; n++) {
      await advanceBatch(batchId, deps);
      expect((await getBatchFor(ana, batchId)).status).not.toBe("pausado");
      const video = await getVideoFor(ana, videos[0].id);
      expect(video.approvedFrameResultId).toBe(approved);
      expect(video.ownerAnswers.some((a) => a.key.startsWith("sys:imagen-bloqueada-"))).toBe(false);
      expect(video.ownerAnswers.find((a) => a.key === `sys:bloqueo-${n}`)?.inBrief).toBe(true);
      expect(video.clipModel).toBe("seedance_2_5");
      await runQueuedAnalyses();
      await advanceBatch(batchId, deps);
      expect((await clips()).length).toBe(n + 1);
      expect((await clips()).at(-1)!.status).toBe("intent");
      await blockClip((await clips()).at(-1)!.id);
    }

    // Tercer bloqueo: una sola pregunta; la imagen que él aprobó se queda y no se pide otra (MuffelGrün vídeo 20).
    await advanceBatch(batchId, deps);
    const video = await getVideoFor(ana, videos[0].id);
    expect(video.approvedFrameResultId).toBe(approved);
    expect(video.autoStop).toContain("con la imagen que aprobaste");
    await runQueuedAnalyses();
    await advanceBatch(batchId, deps);
    expect((await generations()).filter((g) => g.kind === "frame").map((g) => g.status)).toEqual(["done"]);
    expect((await clips()).length).toBe(MAX_BLOCKED_RETRIES + 1);

    // «Continuar» repite el clip, nunca rehace su imagen aprobada aunque lo último generado sea una imagen
    // (MuffelGrün 18 y 20, 08/12/2026).
    await getPool().query(
      `insert into generations (video_id, kind, round, user_id, request, count, quoted_credits, status, reject_reason)
       select video_id, kind, round + 1, user_id, request, count, quoted_credits, 'failed', 'Rechazada antes' from generations where video_id = $1 and kind = 'frame' limit 1`,
      [videos[0].id],
    );
    await answerQuestion(ana, batchId, { videoId: videos[0].id, key: "sys:parada", value: "continuar" });
    const after = await getVideoFor(ana, videos[0].id);
    expect(after.approvedFrameResultId).toBe(approved);
    expect((await generations()).filter((g) => g.kind === "frame")).toHaveLength(2);
    expect((await clips()).length).toBe(MAX_BLOCKED_RETRIES + 2);
  });
});

// ───────────────────────── Concurrencia e idempotencia ─────────────────────────

describe("como mucho 2 a la vez y sin envíos dobles", () => {
  it("con 5 vídeos nunca hay más de 2 generaciones en marcha", async () => {
    const { batchId } = await sentAndConfirmed(5);
    for (let i = 0; i < 4; i++) {
      await advanceBatch(batchId, deps);
      expect((await active()).length).toBeLessThanOrEqual(AUTO_PARALLEL);
      await advanceBatch(batchId, deps);
      expect((await active()).length).toBeLessThanOrEqual(AUTO_PARALLEL);
      await sendAndFinish();
    }
    expect((await generations()).filter((g) => g.kind === "frame")).toHaveLength(5);
  });

  it("repetir el avance (o dos a la vez) no pide ni envía dos veces", async () => {
    const { batchId, videos } = await sentAndConfirmed(3);
    await Promise.all([advanceBatch(batchId, deps), advanceBatch(batchId, deps), advanceBatch(batchId, deps)]);
    expect(await generations()).toHaveLength(3);
    // Aunque la reserva se pierda (proceso caído), repetirlo no apunta nada nuevo.
    await getPool().query("update batches set advancing_at = null");
    await advanceBatch(batchId, deps);
    expect(await generations()).toHaveLength(3);
    // Y el núcleo no deja apuntar otra mientras hay una en marcha.
    await expect(requestGeneration(ana, videos[0].id, "frame", { expectedCredits: FRAME }, deps)).rejects.toMatchObject({ status: 409 });
    // El envío del trabajo repetido tampoco envía dos veces.
    const [g] = await generations();
    await Promise.all([submitGeneration(g.id, deps), submitGeneration(g.id, deps)]);
    expect(fake.calls.filter((c) => c.method === "submitImages")).toHaveLength(1);
  });
});

// ───────────────────────── Clips ─────────────────────────

describe("clips", () => {
  it("cada vídeo sigue solo: su clip en cuanto se aprueba su imagen y su montaje en cuanto acaba su clip", async () => {
    const { batchId, videos } = await sentAndConfirmed(3);
    await cycle(batchId, 3);
    expect(await statusOf(batchId)).toBe("revision_imagenes");
    // Solo la primera aprobada: su clip sale ya, sin esperar a las otras dos.
    await approveFrame(ana, videos[0].id, await firstCandidate(videos[0].id));
    await advanceBatch(batchId, deps);
    expect((await active()).map((g) => [g.videoId, g.kind, g.quotedCredits])).toEqual([[videos[0].id, "clip", 0]]);
    expect(await statusOf(batchId)).toBe("revision_imagenes");

    // Terminado su clip, se sube a 1080p con Topaz (configuración de Codex) y no se monta todavía.
    await sendAndFinish();
    await advanceBatch(batchId, deps);
    expect((await getVideoFor(ana, videos[0].id)).editStatus).toBeNull();
    const [upscale] = (await getPool().query("select kind, request from generations where kind = 'upscale'")).rows;
    expect(upscale.request).toMatchObject({
      model: "topaz_video",
      resolution: "1080p",
      aspectRatio: "auto",
      enhancement: { model: "thd-3", astra_params: null, params: null },
      frameInterpolation: null,
      medias: [{ role: "video_references" }],
    });
    // Subido, se monta en la nube sin esperar a que el lote esté «listo», con el clip a 1080p.
    await sendAndFinish();
    await advanceBatch(batchId, deps);
    expect((await getVideoFor(ana, videos[0].id)).editStatus).toBe("en_marcha");
    const clip = await downloadableClip(await getVideoFor(ana, videos[0].id));
    const { rows: upscaled } = await getPool().query("select r.job_id as \"jobId\" from generation_results r join generations g on g.id = r.generation_id where g.kind = 'upscale'");
    expect(clip?.jobId).toBe(upscaled[0].jobId);
    expect((await getPool().query("select video_id as \"videoId\" from edit_runs")).rows).toEqual([{ videoId: videos[0].id }]);
    expect((await getVideoFor(ana, videos[1].id)).editStatus).toBeNull();

    await approveFrame(ana, videos[1].id, await firstCandidate(videos[1].id));
    await approveFrame(ana, videos[2].id, await firstCandidate(videos[2].id));
    await advanceBatch(batchId, deps);
    expect(await statusOf(batchId)).toBe("clips");
    // Los dos clips que faltan, a la vez, cada uno con su propio precio.
    expect((await active()).map((g) => [g.kind, g.quotedCredits])).toEqual([
      ["clip", 0],
      ["clip", 0],
    ]);
  });

  it("«Aprobar todas» aprueba de un clic y todos los clips salen a la vez; rechazar una espera su corrección y las demás siguen", async () => {
    // Un lote nuevo: se autoriza solo al enviarlo, con margen para regenerar.
    const { batchId, videos } = await batchWith(3, { automatic: true });
    await sendBatch(ana, batchId);
    await runQueuedAnalyses();
    await advanceBatch(batchId, deps);
    expect(await statusOf(batchId)).toBe("imagenes");
    await advanceBatch(batchId, deps);
    // Las 3 imágenes a la vez.
    expect((await active()).map((g) => g.kind)).toEqual(["frame", "frame", "frame"]);
    await sendAndFinish();
    await advanceBatch(batchId, deps);
    expect(await statusOf(batchId)).toBe("revision_imagenes");

    await rejectFrame(ana, videos[2].id, "La mano sale rara");
    for (let i = 0; i < 12; i++) await advanceBatch(batchId, deps);
    expect((await getVideoFor(ana, videos[2].id)).autoSkipped).toBe(false);
    expect((await generations()).filter((g) => g.videoId === videos[2].id)).toHaveLength(1);
    expect(await approveAllFrames(ana, batchId)).toEqual({ approved: 2 });
    await advanceBatch(batchId, deps);
    // Solo los clips de las aprobadas; la rechazada espera una petición explícita.
    expect((await active()).map((g) => [g.videoId, g.kind]).sort()).toEqual(
      [
        [videos[0].id, "clip"],
        [videos[1].id, "clip"],
      ].sort(),
    );
  });
});


describe("rechazos del dueño: ninguna ronda a sus espaldas", () => {
  it("muchos rechazos no generan, no excluyen y no dan el lote por listo", async () => {
    const { batchId, videos } = await sentAndConfirmed(1);
    await advanceBatch(batchId, deps);
    await sendAndFinish();
    for (let round = 2; round <= 20; round++) {
      await getPool().query(`insert into generations (video_id, user_id, kind, round, status, count, quoted_credits, request, reject_reason)
        values ($1, $2, 'frame', $3, 'done', 1, 4, '{}', 'Cambiar la luz')`, [videos[0].id, ana.id, round]);
    }
    await getPool().query("update batches set status = 'clips' where id = $1", [batchId]);
    const before = (await generations()).length;
    for (let i = 0; i < 10; i++) await advanceBatch(batchId, deps);
    expect(await generations()).toHaveLength(before);
    expect((await getVideoFor(ana, videos[0].id)).autoSkipped).toBe(false);
    expect(await statusOf(batchId)).toBe("clips");
  });

  it("un vídeo fuera del envío sigue pendiente: no termina un lote vacío", async () => {
    const { batchId, videos } = await sentAndConfirmed(1);
    await getPool().query("update videos set auto_skipped = true where id = $1", [videos[0].id]);
    await getPool().query("update batches set status = 'clips' where id = $1", [batchId]);
    await advanceBatch(batchId, deps);
    expect(await statusOf(batchId)).toBe("clips");
  });
});

it.each([false, true])("hija sin foto: Pinterest relajado resuelve; solo pregunta si todo falla (agotado: %s) y la elección del dueño manda", async (exhausted) => {
  const pinterest = await import("@/server/videos/pinterest");
  const avatars = await import("@/server/avatars");
  const find = vi.spyOn(pinterest, "findRealAvatar").mockRejectedValue(new Error("Sin retrato de niña"));
  try {
    const { batchId, videos } = await batchWith(2, { automatic: true });
    const [waiting, other] = videos;
    await getPool().query("update videos set title = 'Vídeo 38' where id = $1", [waiting.id]);
    const people = [
      { id: "padre", gender: "hombre" as const, approxAge: 38, notes: "", opening: true, appearances: [{ startS: 0, endS: 6 }], hardRequirements: [], wardrobe: [] },
      { id: "hija", gender: "mujer" as const, approxAge: 8, notes: "", opening: false, appearances: [{ startS: 2, endS: 6 }], hardRequirements: [], wardrobe: [] },
    ];
    if (!exhausted) {
      find.mockImplementation(async ({ relaxationLevel }) => {
        if (relaxationLevel === 0) throw new Error("Sin retrato con los criterios iniciales");
        return (await avatars.storeRealAvatar(ana.id, Buffer.concat([jpeg, Buffer.from("hija Pinterest relajado")]), { name: "Hija Pinterest", group: "nina", ageYears: 8, tags: ["aleman"] })).avatar;
      });
    }
    const reply = { ...REPLY, people };
    await sendBatch(ana, batchId);
    await runQueuedAnalyses((id) => id === waiting.id ? reply : REPLY);
    const first = (await getPool().query("select * from video_analyses where video_id = $1", [waiting.id])).rows;
    expect(first).toHaveLength(1);
    expect(first[0].status).toBe("done");
    expect(first[0].error).toBeNull();
    if (!exhausted) {
      expect(first[0].result.questions ?? []).toEqual([]);
      expect(first[0].result.autoAvatars).toEqual(expect.arrayContaining([expect.objectContaining({ personId: "hija" })]));
      expect(new Set(first[0].result.autoAvatars.map((a: { avatarId: number }) => a.avatarId)).size).toBe(first[0].result.autoAvatars.length);
      expect(find.mock.calls.map(([input]) => input.relaxationLevel)).toEqual([0, 1]);
      for (let i = 0; i < 3; i++) await advanceBatch(batchId, deps);
      expect(await batchQuestions(ana, batchId)).toEqual([]);
      for (const video of videos) {
        expect((await generations()).some((g) => g.videoId === video.id)).toBe(true);
        expect((await getVideoFor(ana, video.id)).autoSkipped).toBe(false);
      }
      expect(find).toHaveBeenCalledTimes(2);
      return;
    }
    // Sin otra niña en la biblioteca: agota cada nivel una vez y solo entonces pregunta.
    expect(find.mock.calls.map(([input]) => input.relaxationLevel)).toEqual([0, 1, 2, 3]);
    expect(first[0].result.questions).toEqual([{ id: "persona:hija", text: "Falta una foto real para la hija (niña de ~8 años) del Vídeo 38: elige un avatar de la biblioteca o sube una foto." }]);
    await advanceBatch(batchId, deps);
    await advanceBatch(batchId, deps);
    await advanceBatch(batchId, deps);
    expect((await generations()).some((g) => g.videoId === other.id)).toBe(true);
    expect((await generations()).some((g) => g.videoId === waiting.id)).toBe(false);
    expect((await getVideoFor(ana, waiting.id)).autoSkipped).toBe(false);
    expect((await getPool().query("select id from video_analyses where video_id = $1", [waiting.id])).rows).toHaveLength(1);
    const questions = await batchQuestions(ana, batchId);
    expect(questions).toHaveLength(1);
    expect(questions[0].kind).toBe("persona");
    expect((await getVideoFor(ana, waiting.id)).ownerAnswers).toEqual([]);
    const photo = await avatars.storeRealAvatar(ana.id, Buffer.concat([jpeg, Buffer.from("foto real hija")]), { name: "Hija real", group: "nina", ageYears: 8, tags: ["aleman"] });
    const updatedQuestion = (await batchQuestions(ana, batchId))[0];
    expect(updatedQuestion.options.some((o) => o.avatarId === photo.avatar.id)).toBe(true);
    await answerQuestion(ana, batchId, { videoId: waiting.id, key: updatedQuestion.key, value: `bib:${photo.avatar.id}` });
    expect((await getVideoFor(ana, waiting.id)).ownerAnswers).toContainEqual(expect.objectContaining({ key: "persona:hija", answer: `bib:${photo.avatar.id}` }));
    await runQueuedAnalyses(() => reply);
    const last = (await getPool().query("select status, result from video_analyses where video_id = $1 order by version desc limit 1", [waiting.id])).rows[0];
    expect(last.status).toBe("done");
    expect(last.result.autoAvatars).toContainEqual({ personId: "hija", avatarId: photo.avatar.id });
    expect(last.result.questions ?? []).toEqual([]);
    expect(find).toHaveBeenCalledTimes(4);
  } finally {
    find.mockRestore();
  }
});


describe("lote 20, vídeo 167: con la imagen aprobada, el clip lleva las personas asignadas y el vídeo nunca sale del lote", () => {
  /** Un vídeo «Automático» con su imagen aprobada y un desglose con cinco personas repartidas (como el 277). */
  async function approvedWithCast(cast: boolean) {
    const { batchId, videos } = await sentAndConfirmed(1);
    await getPool().query("update batches set budget_credits = 1000 where id = $1", [batchId]);
    await cycle(batchId, 1);
    await approveFrame(ana, videos[0].id, await firstCandidate(videos[0].id));
    const people = ["p1", "p2", "p3", "p4", "p5"].map((id, i) => ({ id, gender: "mujer", approxAge: 30, notes: "", opening: i < 3, appearances: [{ startS: 0, endS: 4 }] }));
    // Cinco avatares de la biblioteca (como 50, 59, 43, 14 y 16 del caso real).
    const ids: number[] = [];
    for (let i = 0; i < 5; i++) {
      const { rows } = await getPool().query(
        "insert into avatars (name, \"group\", mime, size, sha256, data, created_by) values ($1, 'mujer', 'image/jpeg', 3, $2, '\\x010203', $3) returning id",
        [`Avatar ${i + 1}`, `sha-167-${i}-${Date.now()}`, ana.id],
      );
      ids.push(Number(rows[0].id));
    }
    const autoAvatars = ids.map((avatarId, i) => ({ personId: people[i].id, avatarId }));
    await getPool().query(
      `update video_analyses set auto_avatar_id = $2, result = result || $3::jsonb where id = (select id from video_analyses where video_id = $1 and status = 'done' order by version desc limit 1)`,
      [videos[0].id, cast ? ids[0] : null, JSON.stringify(cast ? { people, autoAvatars } : { people: [], autoAvatars: [] })],
    );
    // «Automático» en el vídeo y en el desglose: el desglose sigue al día (como el 277 del caso real).
    await getPool().query("update videos set avatar_mode = 'automatico', avatar_photo_id = null where id = $1", [videos[0].id]);
    await getPool().query("update video_analyses set avatar_mode = 'automatico', avatar_photo_id = null where video_id = $1", [videos[0].id]);
    return { batchId, ids, video: await getVideoFor(ana, videos[0].id) };
  }

  it("el manifiesto del clip usa los cinco avatares asignados, nunca «avatar_pending»", async () => {
    const { video, ids } = await approvedWithCast(true);
    const manifest = clipManifest(video, await manifestRefsFor(ana, video));
    expect(manifest.some((item) => item.source.kind === "avatar_pending")).toBe(false);
    expect(manifest.filter((item) => item.source.kind === "avatar").map((item) => (item.source as { avatarId: number }).avatarId)).toEqual(ids);
    // Si después de aprobar cambia el encargo (aquí, el modelo del clip), el reparto con el que se hizo la imagen sigue.
    await getPool().query("update videos set clip_model = 'hf_mult_replace_object' where id = $1", [video.id]);
    const changed = await getVideoFor(ana, video.id);
    const again = clipManifest(changed, await manifestRefsFor(ana, changed));
    expect(again.some((item) => item.source.kind === "avatar_pending")).toBe(false);
    expect(again.filter((item) => item.source.kind === "avatar").map((item) => (item.source as { avatarId: number }).avatarId)).toEqual(ids);
  });

  it("si aun así falta el avatar del clip, el vídeo sigue en el lote y se rehace el desglose", async () => {
    const { batchId, video } = await approvedWithCast(false);
    const before = (await getPool().query("select count(*)::int as n from video_analyses where video_id = $1", [video.id])).rows[0].n;
    await advanceBatch(batchId, deps);
    const after = await getVideoFor(ana, video.id);
    expect({ skipped: after.autoSkipped, stop: after.autoStop }).toEqual({ skipped: false, stop: after.autoStop });
    expect(after.autoStop).not.toBe("Ningún avatar encaja: elige uno antes de generar.");
    expect((await getPool().query("select count(*)::int as n from video_analyses where video_id = $1", [video.id])).rows[0].n).toBeGreaterThan(before);
  });

  it("si el desglose se rehace después de aprobar y reparte otros avatares, el clip lleva los de la imagen aprobada", async () => {
    const { video, ids } = await approvedWithCast(true);
    // Un desglose nuevo (posterior a la imagen) con el reparto al revés.
    const swapped = [...ids].reverse();
    const { rows: [last] } = await getPool().query("select id from video_analyses where video_id = $1 and status = 'done' order by version desc limit 1", [video.id]);
    const client = await getPool().connect();
    try {
      await client.query("create temp table nuevo as select * from video_analyses where id = $1", [last.id]);
      await client.query(
        `update nuevo set id = nextval(pg_get_serial_sequence('video_analyses', 'id')), version = version + 1, auto_avatar_id = $1,
           result = result || jsonb_build_object('autoAvatars', (select jsonb_agg(jsonb_build_object('personId', p->>'personId', 'avatarId', ($2::int[])[ord::int]))
             from jsonb_array_elements(result->'autoAvatars') with ordinality as t(p, ord))),
           created_at = now() + interval '1 minute', updated_at = now() + interval '1 minute'`,
        [swapped[0], swapped],
      );
      await client.query("insert into video_analyses select * from nuevo");
      await client.query("drop table nuevo");
    } finally {
      client.release();
    }
    const manifest = clipManifest(video, await manifestRefsFor(ana, video));
    expect(manifest.filter((item) => item.source.kind === "avatar").map((item) => (item.source as { avatarId: number }).avatarId)).toEqual(ids);
  });

  it("una indicación nueva en el encargo (p. ej. tras un bloqueo del filtro) no saca el vídeo: se espera al desglose nuevo (vídeo 171)", async () => {
    const { batchId, video } = await approvedWithCast(true);
    const answer = { key: "sys:imagen-bloqueada-1", question: "Higgsfield bloqueó el clip", answer: "Sin cuadros con personas.", inBrief: true };
    await getPool().query("update videos set owner_answers = owner_answers || $2::jsonb where id = $1", [video.id, JSON.stringify([answer])]);
    const before = (await getPool().query("select count(*)::int as n from video_analyses where video_id = $1", [video.id])).rows[0].n;
    await advanceBatch(batchId, deps);
    const after = await getVideoFor(ana, video.id);
    expect(after.autoSkipped).toBe(false);
    expect(after.autoStop).not.toBe("Las indicaciones del vídeo cambiaron; repite el desglose.");
    expect((await getPool().query("select count(*)::int as n from video_analyses where video_id = $1", [video.id])).rows[0].n).toBeGreaterThan(before);
  });

  it("volver a incluir un vídeo con un lote ya «listo» lo devuelve al paso que le falta (vídeo 171, lote 21)", async () => {
    const { batchId, video } = await approvedWithCast(true);
    await getPool().query("update batches set status = 'listo' where id = $1", [batchId]);
    await getPool().query("update videos set auto_skipped = true where id = $1", [video.id]);
    await includeBatchVideo(ana, batchId, video.id);
    expect((await getVideoFor(ana, video.id)).autoSkipped).toBe(false);
    expect((await getBatchFor(ana, batchId)).status).toBe("clips");
  });
});


it("lote 39: agota Pinterest y repara el reparto con biblioteca del mismo grupo, respeta al dueño y deja avanzar las imágenes", async () => {
  const pinterest = await import("@/server/videos/pinterest");
  const avatars = await import("@/server/avatars");
  const gateway = await import("@/llm/gateway");
  const { batchId, videos: [waiting, other] } = await batchWith(2, { automatic: true });
  await sendBatch(ana, batchId);
  await runQueuedAnalyses();
  const photo = await avatars.storeRealAvatar(ana.id, Buffer.concat([jpeg, Buffer.from("nina real")]), { name: "Niña real", group: "nina", ageYears: 9, tags: ["aleman"] });
  // El último recurso puede tener otra edad y estar usado en otro vídeo del mismo lote.
  const fallback = await avatars.storeRealAvatar(ana.id, Buffer.concat([jpeg, Buffer.from("otra nina real biblioteca")]), { name: "Otra niña real", group: "nina", ageYears: 12, tags: ["aleman"] });
  await getPool().query("update video_analyses set auto_avatar_id = $2 where video_id = $1", [other.id, fallback.avatar.id]);
  await getPool().query("update videos set owner_answers = $2::jsonb where id = $1", [waiting.id, JSON.stringify([{ key: "persona:nina_pequena", question: "Elige su foto", answer: `bib:${photo.avatar.id}` }])]);
  const people = ["nina_pelirroja", "nina_pequena"].map((id, i) => ({ id, gender: "mujer" as const, approxAge: i ? 3 : 9, notes: "", opening: true, appearances: [{ startS: 0, endS: 6 }], hardRequirements: [], wardrobe: [] }));
  await getPool().query("update videos set avatar_mode = 'automatico', avatar_photo_id = null where id = $1", [waiting.id]);
  await getPool().query(`update video_analyses set avatar_mode = 'automatico', avatar_photo_id = null,
    auto_avatar_id = $2, result = result || $3::jsonb where video_id = $1`,
  [waiting.id, photo.avatar.id, JSON.stringify({ castVersion: 5, people, autoAvatars: people.map((p) => ({ personId: p.id, avatarId: photo.avatar.id })) })]);
  const { client } = fakeMessages([{ text: JSON.stringify({ people }), usage: { inputTokens: 10, outputTokens: 10 } }]);
  const llm = vi.spyOn(gateway, "getGateway").mockReturnValue(createGateway({ client }));
  const find = vi.spyOn(pinterest, "findRealAvatar").mockRejectedValue(new Error("No hay otra niña real"));
  try {
    await advanceBatch(batchId, deps);
    expect(await batchQuestions(ana, batchId)).toEqual([]);
    expect(find.mock.calls.map(([input]) => input.relaxationLevel)).toEqual([0, 1, 2, 3]);
    const repaired = (await getPool().query("select result from video_analyses where video_id = $1 order by version desc limit 1", [waiting.id])).rows[0].result;
    expect(repaired.autoAvatars).toEqual(expect.arrayContaining([
      { personId: "nina_pelirroja", avatarId: fallback.avatar.id },
      { personId: "nina_pequena", avatarId: photo.avatar.id },
    ]));
    expect(repaired.autoAvatars).toHaveLength(2);
    expect(new Set(repaired.autoAvatars.map((a: { avatarId: number }) => a.avatarId)).size).toBe(2);
    await advanceBatch(batchId, deps);
    await advanceBatch(batchId, deps);
    expect(find).toHaveBeenCalledTimes(4);
    for (const video of [waiting, other]) {
      expect((await generations()).some((g) => g.videoId === video.id)).toBe(true);
      expect((await getVideoFor(ana, video.id)).autoSkipped).toBe(false);
    }
    expect(await batchQuestions(ana, batchId)).toEqual([]);
  } finally {
    llm.mockRestore();
    find.mockRestore();
  }
});


it("Pinterest de tienda agotado espera aparte: las otras dos imágenes se generan y se revisan", async () => {
  const pinterest = await import("@/server/videos/pinterest");
  const { batchId, videos: [waiting, ...others] } = await batchWith(3, { automatic: true });
  await sendBatch(ana, batchId);
  await runQueuedAnalyses();
  await getPool().query(`update video_pinterest_refs set status = 'failed', attempts = $2,
    scene = '{"namedPlace":"Sephora Madrid"}'::jsonb, refs = null,
    error = 'No hay fotos reales de esta tienda', updated_at = now() where video_id = $1`,
  [waiting.id, pinterest.MAX_PINTEREST_ATTEMPTS]);
  const retry = vi.fn(async () => {
    await getPool().query(`update video_pinterest_refs set status = 'failed', attempts = attempts + 1,
      error = 'La tienda sigue sin referencias', updated_at = now() where video_id = $1`, [waiting.id]);
  });
  pinterest.setPinterestForTests(retry);
  try {
    await advanceBatch(batchId, deps);
    await advanceBatch(batchId, deps);
    expect(await statusOf(batchId)).toBe("imagenes");
    expect((await generations()).map((g) => g.videoId).sort()).toEqual(others.map((v) => v.id).sort());
    expect(retry).not.toHaveBeenCalled();
    const batch = await getBatchFor(ana, batchId);
    expect(batch.estimates).toBeNull();
    await cycle(batchId, 2);
    expect(await statusOf(batchId)).toBe("revision_imagenes");
    expect((await approveAllFrames(ana, batchId)).approved).toBe(2);
    await advanceBatch(batchId, deps);
    expect((await generations()).filter((g) => g.kind === "clip").map((g) => g.videoId).sort()).toEqual(others.map((v) => v.id).sort());
    expect(retry).not.toHaveBeenCalled();
    expect((await pinterest.pinterestView(waiting.id))?.error).toBe("No hay fotos reales de esta tienda");
    await getPool().query("update video_pinterest_refs set updated_at = now() - interval '31 minutes' where video_id = $1", [waiting.id]);
    await advanceBatch(batchId, deps);
    await advanceBatch(batchId, deps);
    expect(retry).toHaveBeenCalledTimes(1);
    // Cuando por fin hay referencias, entra solo, incluso con las otras imágenes ya aprobadas.
    instantPinterest(() => jpeg);
    const { rows } = await getPool().query("select id from video_pinterest_refs where video_id = $1", [waiting.id]);
    const sha256 = await pinterest.storePinterestImage(jpeg, { url: "https://i.pinimg.com/tienda.jpg", pinId: "tienda", width: null, height: null });
    await pinterest.markPinterestReadyForTests(rows[0].id, [{ sha256, query: "Sephora Madrid", pinId: "tienda", sourceUrl: "https://i.pinimg.com/tienda.jpg", reason: "Tienda concreta" }]);
    await advanceBatch(batchId, deps);
    expect((await generations()).some((g) => g.videoId === waiting.id && g.kind === "frame")).toBe(true);
    expect((await getBatchFor(ana, batchId)).estimates).toBeNull();
  } finally {
    instantPinterest(() => jpeg);
  }
});


it("sin foto real del sitio, el lote pregunta por ella, los demás siguen y con la foto entra solo", async () => {
  const pinterest = await import("@/server/videos/pinterest");
  const { savePlacePhoto } = await import("@/server/videos/foto-sitio");
  const { batchId, videos: [waiting, other] } = await batchWith(2, { automatic: true });
  await sendBatch(ana, batchId);
  await runQueuedAnalyses();
  await getPool().query(`update video_pinterest_refs set status = 'failed', attempts = 3, refs = null, updated_at = now(),
    scene = '{"namedPlace":"Tienda del club","needsOwnerPhoto":true}'::jsonb, error = 'Ninguna foto valía' where video_id = $1`, [waiting.id]);
  await advanceBatch(batchId, deps);
  await advanceBatch(batchId, deps);
  expect(await statusOf(batchId)).toBe("imagenes");
  expect((await generations()).map((g) => g.videoId)).toEqual([other.id]);
  const questions = await batchQuestions(ana, batchId);
  expect(questions).toMatchObject([{ videoId: waiting.id, kind: "sitio", key: "sys:entorno:0", text: expect.stringContaining("Tienda del club") }]);
  const sha256 = await pinterest.storePinterestImage(jpeg, { url: "subida-a-mano", pinId: "", width: null, height: null });
  await savePlacePhoto(ana, waiting.id, { key: questions[0].key, sha256 });
  expect(await batchQuestions(ana, batchId)).toEqual([]);
  await advanceBatch(batchId, deps);
  await advanceBatch(batchId, deps);
  expect((await generations()).some((g) => g.videoId === waiting.id && g.kind === "frame")).toBe(true);
});

it.each([false, true])("una caja que no se puede hacer (sin logo de la marca) pregunta una vez y deja seguir el lote (variante explícita: %s)", async (explicit) => {
  const article = (await import("@/server/photos")).listProductPhotos;
  const photos = await article(ana, producto.id);
  const variant = await createVariant(ana, producto.id, { name: "Blanco", articlePhotoIds: [photos.find((p) => p.role === "articulo")!.id] });
  const { batchId, videos } = await batchWith(2, { automatic: true });
  if (explicit) await getPool().query("update videos set variant_id = $2 where id = $1", [videos[0].id, variant.id]);
  await sendBatch(ana, batchId);
  await runQueuedAnalyses((id) => id === videos[0].id ? { ...REPLY, shots: [{ startS: 0, endS: 6, seen: "Mujer con cajas Curlier", action: "Abre la caja", onScreenText: "" }] } : REPLY, true);
  await advanceBatch(batchId, deps);
  const questions = await batchQuestions(ana, batchId);
  expect(questions.filter((q) => q.key === "sys:embalaje")).toEqual([expect.objectContaining({ videoId: videos[0].id, text: `Falta la caja de la variante ${variant.name}: no hay logo de la marca para hacerla. Súbelo en el producto (o una foto de la caja) y la caja se hace sola.` })]);
  await expect(requestGeneration(ana, videos[0].id, "frame", { expectedCredits: 4 }, deps)).rejects.toMatchObject({ status: 409 });
  await advanceBatch(batchId, deps);
  expect((await generations()).filter((g) => g.videoId === videos[0].id)).toHaveLength(0);
  expect((await generations()).filter((g) => g.videoId === videos[1].id && g.kind === "frame")).toHaveLength(1);
  expect((await batchQuestions(ana, batchId)).filter((q) => q.key === "sys:embalaje")).toHaveLength(1);
});

// BecherWacht (08/12/2026): el lote preguntaba «Falta la caja del producto: ¿la genero o subes una foto?» en cada vídeo
// mientras la caja seguía «pendiente» en los recursos. Orden de Emmanuel: que se genere sola y el lote siga.
it("una caja que se puede hacer no pregunta: el lote espera a que se genere sola y sigue", async () => {
  const { requestBrandAssets, advanceBrandAssets, brandAssetsOf } = await import("@/server/product-brand-assets");
  await addProductPhoto(ana, producto.id, Buffer.concat([jpeg, Buffer.from("logo")]), "marca");
  await requestBrandAssets(producto.id, ana.id);
  await getPool().query("update product_brand_assets set status = 'hecho' where product_id = $1 and kind <> 'caja'", [producto.id]);
  const { batchId, videos } = await batchWith(2, { automatic: true });
  await sendBatch(ana, batchId);
  await runQueuedAnalyses((id) => id === videos[0].id ? { ...REPLY, shots: [{ startS: 0, endS: 6, seen: "Mujer con la caja del producto", action: "Abre la caja", onScreenText: "" }] } : REPLY, true);
  await advanceBatch(batchId, deps);
  expect((await batchQuestions(ana, batchId)).filter((q) => q.key === "sys:embalaje")).toEqual([]);
  await advanceBatch(batchId, deps);
  expect((await generations()).filter((g) => g.videoId === videos[0].id)).toHaveLength(0);
  expect((await generations()).filter((g) => g.videoId === videos[1].id && g.kind === "frame")).toHaveLength(1);

  // La tarea de recursos la genera sola (sin petición ni aprobación) y queda como embalaje del producto.
  const brandDeps = { higgsfield: fake.port, download: async () => Buffer.concat([jpeg, Buffer.from("caja")]), brief: async () => ({}) };
  await advanceBrandAssets(producto.id, brandDeps);
  const caja = (await brandAssetsOf(producto.id)).find((r) => r.kind === "caja")!;
  expect(caja).toMatchObject({ status: "enviado", packagingReview: null });
  fake.state.jobs[caja.jobId!] = { ...fake.state.jobs[caja.jobId!], status: "done", urls: ["https://cdn.example/caja.png"] };
  await advanceBrandAssets(producto.id, brandDeps);
  expect((await brandAssetsOf(producto.id)).find((r) => r.kind === "caja")).toMatchObject({ status: "hecho" });

  await advanceBatch(batchId, deps);
  await advanceBatch(batchId, deps);
  expect((await batchQuestions(ana, batchId)).filter((q) => q.key === "sys:embalaje")).toEqual([]);
  expect((await generations()).filter((g) => g.videoId === videos[0].id && g.kind === "frame")).toHaveLength(1);
});
