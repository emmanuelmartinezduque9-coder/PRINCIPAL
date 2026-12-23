import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { getDb, schema } from "@/db/client";
import { stopWorker } from "@/jobs/boss";
import "@/jobs/video-jobs";
import { LocalStore, setObjectStoreForTests } from "@/lib/object-store";
import { agentHeartbeat, appendTaskChunk, claimTask, createAgentToken, finishTask, type ClaimedTask } from "@/server/agent";
import { login, resetLoginAttempts, type AuthUser } from "@/server/auth";
import { uploadSong } from "@/server/songs";
import { archiveSweep } from "@/server/videos/archive";
import { CHUNK_BYTES } from "@/server/videos/upload";
import { createVideo, getVideoFor, updateVideoChoices, videoView, type Video } from "@/server/videos/videos";
import { addVideoToBatch, batchView, createBatch } from "@/server/videos/batches";
import { editTextsFor, editVideoResponse, relaunchEditsWithoutClaude, setEditTexts, settleBatch, settleEditedBatches, standardCta, startBatchEdits, startEdit, type EditSpec } from "@/server/videos/edits";
import { LlmCapReachedError, type LlmGateway } from "@/llm/gateway";
import type { CardPlan } from "@/server/videos/card-plan";
import { currentCardPlan } from "@/server/videos/card-plan-current";
import { CARD_QUESTION_PREFIX, PLAN_CHANGED_REASON, releaseFalsePlanChangeStops } from "@/server/videos/card-plan-recovery";
import {
  claimRun,
  editLoopTick,
  INTERRUPTED,
  MAX_RUN_ATTEMPTS,
  MONTAJE_CONCURRENCY,
  requeueStaleRuns,
  RUN_STALE_MS,
  runEdit,
  waitForActiveEdits,
  type MontajeDeps,
  wakeRunsWaitingForClaude,
  WAITING_CLAUDE,
} from "@/server/videos/montaje-nube";
import { POST as startRoute } from "@/app/api/videos/[videoId]/montaje/route";
import { PUT as textsRoute } from "@/app/api/videos/[videoId]/montaje/textos/route";
import { GET as editVideoRoute } from "@/app/api/videos/[videoId]/montaje/video/route";
import { makeProduct, makeUser, TEST_PASSWORD, motionTransferByDefault } from "./helpers/fixtures";
import { truncateAll } from "./helpers/global-setup";
import { makeSampleAudio } from "./helpers/sample-audio";
import { DOBLAR_SIN_DIALOGO } from "./helpers/doblar-falso";
import { makeSampleVideo } from "./helpers/sample-video";

/**
 * Montaje en la nube (`montaje-nube.ts`): la ficha, la cola `edit_runs`, el montaje con un
 * montador simulado (un `montar_auto.py` de prueba que copia el primer clip y apunta lo que
 * recibió), los enlaces (nube con yt-dlp simulado y, si no, el Mac) y el lote. El montador de
 * verdad tiene sus pruebas en `montador/test_montar_auto.py`.
 */

const cookie = vi.hoisted(() => ({ value: undefined as string | undefined }));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (name === "pr_sesion" && cookie.value ? { name, value: cookie.value } : undefined),
  }),
  headers: async () => new Headers(),
}));

const T0 = new Date("2026-11-22T10:00:00Z");
const later = (ms: number) => new Date(T0.getTime() + ms);
const CLIP = "https://d1abc.cloudfront.net/clip.mp4";
const CAN = { can: ["enlace_medio"] as const };
const REEL = "https://www.instagram.com/reel/abc/";

let dueno: AuthUser;
let ana: AuthUser;
let beto: AuthUser;
let sampleDir: string;
let montadorDir: string;
let fontPath: string;
let mp4: Buffer;
let mp3: Buffer;
let otherMp3: Buffer;
let store: LocalStore;
const fetched: string[] = [];

/** Un `montar_auto.py` de prueba: copia el primer clip como salida y guarda la ficha que recibió. */
const FAKE_MONTADOR = `
import json, shutil, sys
from pathlib import Path
spec = json.loads(Path(sys.argv[1]).read_text())
work = Path(sys.argv[2])
(work / 'ficha-recibida.json').write_text(json.dumps(spec))
if spec.get('title') == 'falla':
    (work / 'resultado.json').write_text(json.dumps({'ok': False, 'error': 'Falta un clip descargado'}))
    sys.exit(1)
shutil.copy(spec['clips'][0]['path'], work / 'salida.mp4')
(work / 'resultado.json').write_text(json.dumps({'ok': True, 'avisos': spec.get('avisos', []),
  'autocomprobacion': {'ok': True, 'avisos': [], 'planos': 7, 'cortesEnBeat': '5/6', 'intentos': 1}}))
`;

const fakeFetch: typeof fetch = async (input) => {
  fetched.push(String(input));
  return new Response(new Uint8Array(mp4), { headers: { "content-length": String(mp4.length) } });
};

motionTransferByDefault();

beforeAll(async () => {
  sampleDir = fs.mkdtempSync(path.join(os.tmpdir(), "prueba-montaje-"));
  mp4 = fs.readFileSync(await makeSampleVideo(sampleDir, { seconds: 3 }));
  mp3 = fs.readFileSync(await makeSampleAudio(sampleDir, "mp3", { seconds: 12 }));
  otherMp3 = fs.readFileSync(await makeSampleAudio(sampleDir, "mp3", { seconds: 13 }));
  montadorDir = path.join(sampleDir, "montador");
  fs.mkdirSync(montadorDir);
  fs.writeFileSync(path.join(montadorDir, "montar_auto.py"), FAKE_MONTADOR);
  fs.writeFileSync(path.join(montadorDir, "doblar.py"), DOBLAR_SIN_DIALOGO);
  fontPath = path.join(sampleDir, "fuente.ttf");
  fs.writeFileSync(fontPath, "fuente de prueba");
}, 120_000);

afterAll(async () => {
  setObjectStoreForTests(undefined);
  fs.rmSync(sampleDir, { recursive: true, force: true });
  await stopWorker();
});

beforeEach(async () => {
  await truncateAll();
  resetLoginAttempts();
  cookie.value = undefined;
  fetched.length = 0;
  store = new LocalStore(path.join(sampleDir, `objetos-${Math.random().toString(36).slice(2)}`), Buffer.alloc(32, 3));
  setObjectStoreForTests(store);
  dueno = await makeUser("dueno");
  ana = await makeUser("colaborador");
  beto = await makeUser("colaborador");
});

/** El yt-dlp de la nube simulado: `ok` deja el vídeo de muestra donde se le pide. */
const ytDlp = (ok: boolean) => async (args: string[]) => {
  if (ok) fs.writeFileSync(args[args.indexOf("-o") + 1], mp4);
  return { ok, error: ok ? null : "ERROR: [Instagram] login required" };
};
const deps = (over: Partial<MontajeDeps> = {}): MontajeDeps => ({
  fetch: fakeFetch,
  python: "python3",
  reaPython: null,
  font: fontPath,
  montadorDir,
  runYtDlp: ytDlp(false),
  gateway: { call: async <T>() => ({ data: { rotulos: [] } as T, text: "", model: "fake", usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 }, costMicros: 0, spendEntryId: 0, ruleVersions: {}, webSources: [] }) } as LlmGateway,
  ...over,
});

const as = async (user: AuthUser) => {
  cookie.value = (await login(user.email, TEST_PASSWORD))!.token;
};
const params = (videoId: number) => ({ params: Promise.resolve({ videoId: String(videoId) }) });

/** Un Mac del dueño (programa 1.4.0) con un latido en `at`. */
async function mac(at: Date = new Date()) {
  const created = await createAgentToken(dueno, "Mac de casa");
  await agentHeartbeat(created.agentId, { version: "1.4.0", ytDlp: "2026.11.01" }, at);
  return created;
}

/** Un clip terminado (con su resultado de Higgsfield) para el vídeo. */
async function withClip(video: Video, url = CLIP): Promise<string> {
  const db = getDb();
  const [gen] = await db
    .insert(schema.generations)
    .values({ videoId: video.id, kind: "clip", round: 1, status: "done", userId: video.createdBy, request: {}, count: 1, quotedCredits: 10 })
    .returning({ id: schema.generations.id });
  const jobId = `job-${video.id}-${gen.id}`;
  await db.insert(schema.generationResults).values({ generationId: gen.id, index: 0, jobId, ok: true, url });
  return jobId;
}

/** Un cuerpo del producto (un clip de la biblioteca de `user`). */
async function body(user: AuthUser, productId: number, url: string, label: string): Promise<number> {
  const db = getDb();
  const [clip] = await db
    .insert(schema.libraryClips)
    .values({ userId: user.id, jobId: `lib-${label}`, videoUrl: url, createdAtHf: T0 })
    .returning({ id: schema.libraryClips.id });
  const [row] = await db.insert(schema.productBodies).values({ productId, libraryClipId: clip.id, label, createdBy: user.id }).returning({ id: schema.productBodies.id });
  return row.id;
}

async function videoWithClip(user: AuthUser, over: Partial<typeof schema.videos.$inferInsert> = {}, product?: { id: number }): Promise<Video> {
  const video = await createVideo(user, (product ?? (await makeProduct(user, { name: "EisWerk" }))).id);
  if (Object.keys(over).length > 0) await getDb().update(schema.videos).set(over).where(eq(schema.videos.id, video.id));
  await withClip(video);
  return getVideoFor(user, video.id);
}

const runRow = async (runId: number) => (await getDb().select().from(schema.editRuns).where(eq(schema.editRuns.id, runId)))[0];
const specOf = async (runId: number) => (await runRow(runId)).spec as EditSpec;
const editRows = (videoId: number) =>
  getDb()
    .select({ version: schema.edits.version, size: schema.edits.size, storageKey: schema.edits.storageKey, selfCheck: schema.edits.selfCheck })
    .from(schema.edits)
    .where(eq(schema.edits.videoId, videoId))
    .orderBy(schema.edits.version);

describe("ficha de montaje", () => {
  it.each(["happy_wan_prime", "hf_mult_motion_control"])("audio de la ficha de réplica con %s", async clipModel => {
    const video = await videoWithClip(dueno, {
      kind: "replicar", clipModel, segmentDurationMs: 15800, editReferenceUrl: REEL, dubDialogue: true,
    });
    await getDb().insert(schema.videoReferenceAudio).values({
      videoId: video.id, mime: "audio/mp4", size: 3, durationMs: 15800, data: Buffer.from("m4a"),
    });
    const spec = await specOf((await startEdit(dueno, video.id)).runId);
    if (clipModel === "happy_wan_prime") {
      expect(spec).toMatchObject({ preserveClipAudio: true, dubDialogue: false, referenceAudio: null });
    } else {
      expect(spec).toMatchObject({ fullMotionMs: 15800, hookMs: null, dubDialogue: true, referenceAudio: { source: "web" } });
    }
  });


  it.each(["replicar", "adaptacion_concepto", "solo_gancho", "desde_cero"] as const)("%s conserva la canción elegida hasta el montador de la nube", async (kind) => {
    const desdeCero = await import("@/server/videos/desde-cero");
    const splice = vi.spyOn(desdeCero, "splicePlan").mockResolvedValue([{ index: 0, durationMs: 3000 }]);
    try {
      const { song } = await uploadSong(dueno, mp3, { title: `Elegida ${kind}`, dropMs: 2000 });
      const video = await videoWithClip(dueno, { kind, songId: song.id, audioMode: "cancion" });
      const { runId } = await startEdit(dueno, video.id);
      expect(await specOf(runId)).toMatchObject({ song: { id: song.id }, referenceAudio: null });
      const guarded = path.join(sampleDir, `cancion-elegida-${kind}-${runId}`);
      fs.mkdirSync(guarded);
      fs.writeFileSync(path.join(guarded, "doblar.py"), "raise RuntimeError('Una canción elegida no se dobla')");
      fs.writeFileSync(path.join(guarded, "montar_auto.py"), FAKE_MONTADOR.replace("if spec.get('title')", `assert spec['song']['id'] == ${song.id}
assert spec['song']['path'].endswith('.mp3')
assert spec.get('referenceAudio') is None
if spec.get('title')`));
      expect(await runEdit((await claimRun(new Date()))!, deps({ montadorDir: guarded }))).toBe("done");
    } finally { splice.mockRestore(); }
  });

  it("no sustituye por audio original una canción elegida que no está disponible", async () => {
    const { song } = await uploadSong(dueno, mp3, { title: "Elegida" });
    const video = await videoWithClip(dueno, { songId: song.id, audioMode: "cancion" });
    // Simula una lectura incompleta de biblioteca sin violar la FK ni videos_audio_mode_song.
    const songs = await import("@/server/songs");
    const summary = vi.spyOn(songs, "songSummaries").mockResolvedValue(new Map());
    try {
      await expect(startEdit(dueno, video.id)).rejects.toThrow("¿Qué canción quieres usar?");
    } finally { summary.mockRestore(); }
  });

  it("no publica un montaje con la canción anterior si la tarjeta cambia durante la descarga", async () => {
    const { song: oldSong } = await uploadSong(dueno, mp3, { title: "Anterior" });
    const { song: selected } = await uploadSong(dueno, otherMp3, { title: "Elegida durante montaje" });
    expect(selected.id).not.toBe(oldSong.id);
    const video = await videoWithClip(dueno, { songId: oldSong.id, audioMode: "cancion" });
    const { runId } = await startEdit(dueno, video.id);
    let changed = false;
    const changeWhileDownloading: typeof fetch = async (...args) => {
      if (!changed) {
        changed = true;
        await getDb().update(schema.videos).set({ songId: selected.id }).where(eq(schema.videos.id, video.id));
      }
      return fakeFetch(...args);
    };
    expect(await runEdit((await claimRun(new Date()))!, deps({ fetch: changeWhileDownloading }))).toBe("deferred");
    expect(await editRows(video.id)).toHaveLength(0);
    expect(await specOf(runId)).toMatchObject({ song: { id: selected.id } });
    expect(await runEdit((await claimRun(new Date()))!, deps())).toBe("done");
  });

  it("una canción cambiada en la tarjeta mientras espera reemplaza la ficha congelada", async () => {
    const { song: oldSong } = await uploadSong(dueno, mp3, { title: "Anterior" });
    const { song: selected } = await uploadSong(dueno, otherMp3, { title: "Elegida ahora" });
    expect(selected.id).not.toBe(oldSong.id);
    const video = await videoWithClip(dueno, { songId: oldSong.id, audioMode: "cancion" });
    const { runId } = await startEdit(dueno, video.id);
    await getDb().update(schema.videos).set({ songId: selected.id }).where(eq(schema.videos.id, video.id));
    expect(await runEdit((await claimRun(new Date()))!, deps())).toBe("deferred");
    expect(await specOf(runId)).toMatchObject({ song: { id: selected.id }, referenceAudio: null });
    expect(await runEdit((await claimRun(new Date()))!, deps())).toBe("done");
  });

  it("canción personalizada: letra propia, audio desde 0 y sin doblaje ni audio original, también con ficha antigua", async () => {
    const product = await makeProduct(dueno, { name: "Suena" });
    await getDb().update(schema.products).set({ kind: "cancion" }).where(eq(schema.products.id, product.id));
    const { song } = await uploadSong(dueno, mp3, { title: "Hildegard", dropMs: 4000, startMs: 1000 });
    const lyrics = { sections: ["[Chorus]\nHildegard für dich"], words: [{ word: "Hildegard", startMs: 0, endMs: 1000 }, { word: "für", startMs: 1000, endMs: 1000 }, { word: "dich", startMs: 1000, endMs: 2000 }] };
    await getDb().insert(schema.songLyrics).values({ songId: song.id, lyrics: lyrics.sections.join("\n"), ...lyrics });
    const video = await videoWithClip(dueno, { songId: song.id, audioMode: "cancion", dubDialogue: true }, product);
    await getDb().insert(schema.videoReferenceAudio).values({ videoId: video.id, mime: "audio/mp4", size: 3, durationMs: 1000, data: Buffer.from("m4a") });
    const { runId } = await startEdit(dueno, video.id);
    const spec = await specOf(runId);
    expect(spec).toMatchObject({ product: { kind: "cancion" }, song: { id: song.id, dropMs: 0, startMs: 0 }, referenceAudio: null, dubDialogue: false, dubForced: false, lyrics });
    // Una ficha anterior con offsets o doblaje heredados también se normaliza antes de ejecutar Python.
    await getDb().update(schema.editRuns).set({ spec: { ...spec, song: { ...spec.song!, startMs: 1000, dropMs: 4000 }, referenceAudio: { source: "web" }, dubDialogue: true } }).where(eq(schema.editRuns.id, runId));
    const guarded = path.join(sampleDir, `solo-cancion-${runId}`);
    fs.mkdirSync(guarded);
    fs.writeFileSync(path.join(guarded, "doblar.py"), "raise RuntimeError('No se debe doblar una canción personalizada')");
    fs.writeFileSync(path.join(guarded, "montar_auto.py"), FAKE_MONTADOR.replace("if spec.get('title')", `assert spec['song']['startMs'] == 0 and spec['song']['dropMs'] == 0
assert spec.get('referenceAudio') is None and not spec.get('dubDialogue')
assert spec['lyrics']['words'][1]['startMs'] == spec['lyrics']['words'][1]['endMs']
if spec.get('title')`));
    expect(await runEdit((await claimRun(new Date()))!, deps({ montadorDir: guarded }))).toBe("done");
  });

  it("retoma el montaje de un lote listo cuando termina su canción, sin repetir montajes fallidos", async () => {
    const batch = await createBatch(dueno, "Reacciones");
    await getDb().update(schema.batches).set({ status: "listo" }).where(eq(schema.batches.id, batch.id));
    const product = await makeProduct(dueno, { name: "Suena", kind: "cancion" });
    const { song } = await uploadSong(dueno, mp3, { title: "Para ti" });
    const video = await videoWithClip(dueno, { batchId: batch.id }, product);
    const failed = await videoWithClip(dueno, { batchId: batch.id, songId: song.id, audioMode: "cancion", editStatus: "fallido" }, product);
    await settleEditedBatches();
    expect(await getVideoFor(dueno, video.id)).toMatchObject({ editStatus: null });
    await getDb().update(schema.videos).set({ songId: song.id, audioMode: "cancion" }).where(eq(schema.videos.id, video.id));
    await settleEditedBatches();
    expect(await getVideoFor(dueno, video.id)).toMatchObject({ editStatus: "en_marcha" });
    expect(await getVideoFor(dueno, failed.id)).toMatchObject({ editStatus: "fallido" });
    await settleEditedBatches();
    expect(await getDb().select().from(schema.editRuns).where(eq(schema.editRuns.videoId, video.id))).toHaveLength(1);
  });

  it("«Solo gancho»: el gancho y detrás los cuerpos en su orden, con su trabajo; la canción con su drop", async () => {
    const product = await makeProduct(dueno, { name: "EisWerk" });
    const b1 = await body(dueno, product.id, "https://d1abc.cloudfront.net/b1.mp4", "Uno");
    const b2 = await body(dueno, product.id, "https://d1abc.cloudfront.net/b2.mp4", "Dos");
    const { song } = await uploadSong(dueno, mp3, { title: "Canción 2", dropMs: 9320, startMs: 1000 });
    const video = await videoWithClip(
      dueno,
      { kind: "solo_gancho", hookSeconds: 5, segmentDurationMs: 4600, bodyClipIds: [b2, b1], songId: song.id, audioMode: "cancion", editReferenceUrl: REEL },
      product,
    );
    const { runId } = await startEdit(dueno, video.id, T0);
    expect(await specOf(runId)).toMatchObject({
      version: 2,
      videoId: video.id,
      kind: "solo_gancho",
      product: { name: "EisWerk", language: "de" },
      hookMs: 4600,
      clips: [
        { role: "hook", url: CLIP, jobId: expect.stringMatching(/^job-/) },
        { role: "body", url: "https://d1abc.cloudfront.net/b2.mp4", jobId: "lib-Dos" },
        { role: "body", url: "https://d1abc.cloudfront.net/b1.mp4", jobId: "lib-Uno" },
      ],
      song: { id: song.id, dropMs: 9320, startMs: 1000 },
      referenceAudio: null,
      texts: { main: "EISWERK 😍", cta: "Kommentiere „EisWerk“, wenn du auch eine willst! 🤩" },
      editReferenceUrl: REEL,
    });
    expect(await getVideoFor(dueno, video.id)).toMatchObject({ editStatus: "en_marcha", editRunId: runId, editMainText: "EISWERK 😍" });
    expect((await runRow(runId)).requestedBy).toBe(dueno.id);
  });

  it("envía el tramo por cuerpo al montador y deja los demás sin tramo", async () => {
    const product = await makeProduct(dueno);
    const b1 = await body(dueno, product.id, "https://d1abc.cloudfront.net/b1.mp4", "Uno");
    const b2 = await body(dueno, product.id, "https://d1abc.cloudfront.net/b2.mp4", "Dos");
    const trim = { fromS: 7, toS: 10 };
    const video = await videoWithClip(dueno, { kind: "solo_gancho", bodyClipIds: [b1, b2], bodyClipTrims: { [b1]: trim } }, product);
    const spec = await specOf((await startEdit(dueno, video.id, T0)).runId);
    expect(spec.clips[1].trim).toEqual(trim);
    expect(spec.clips[2]).not.toHaveProperty("trim");
  });

  it("recorta automáticamente la réplica en el límite del desglose antes de los dos cuerpos", async () => {
    const product = await makeProduct(dueno);
    const b1 = await body(dueno, product.id, "https://d1abc.cloudfront.net/b1.mp4", "Uno");
    const b2 = await body(dueno, product.id, "https://d1abc.cloudfront.net/b2.mp4", "Dos");
    const video = await videoWithClip(dueno, { kind: "adaptacion_concepto", segmentDurationMs: 12000, bodyClipIds: [b1, b2] }, product);
    // Un desglose vigente (mismas indicaciones y referencia que el vídeo): el montaje no usa uno caducado.
    await getDb().insert(schema.videoAnalyses).values({ videoId: video.id, version: 1, status: "done", kind: video.kind, referenceMediaId: video.referenceMediaId, clipModel: video.clipModel, createdBy: dueno.id, result: { replicarHastaS: 4, openingWithBodies: true } });
    const spec = await specOf((await startEdit(dueno, video.id, T0)).runId);
    expect(spec.hookMs).toBe(4000);
    expect(spec.clips.map((clip) => clip.role)).toEqual(["hook", "body", "body"]);
  });

  it("Adaptación: apertura completa y cuerpos ordenados; sin selección conserva el clip solo", async () => {
    const product = await makeProduct(dueno);
    const b1 = await body(dueno, product.id, "https://d1abc.cloudfront.net/b1.mp4", "Uno");
    const b2 = await body(dueno, product.id, "https://d1abc.cloudfront.net/b2.mp4", "Dos");
    const video = await videoWithClip(dueno, { kind: "adaptacion_concepto", segmentDurationMs: 12000, bodyClipIds: [b2, b1] }, product);
    const { runId } = await startEdit(dueno, video.id, T0);
    expect(await specOf(runId)).toMatchObject({ kind: "adaptacion_concepto", hookMs: 12000, clips: [
      { role: "hook", url: CLIP },
      { role: "body", jobId: "lib-Dos" },
      { role: "body", jobId: "lib-Uno" },
    ] });
    const plain = await videoWithClip(dueno, { kind: "adaptacion_concepto", bodyClipIds: [] }, product);
    const run = await startEdit(dueno, plain.id, T0);
    expect((await specOf(run.runId)).clips).toMatchObject([{ role: "clip", url: CLIP }]);
    expect((await specOf(run.runId)).clips).toHaveLength(1);
  });

  it("«Solo gancho» sin cuerpos elegidos: lleva los cuerpos del producto (gancho y cuerpo, nunca el gancho solo)", async () => {
    const product = await makeProduct(dueno, { name: "FalterPfote" });
    await body(dueno, product.id, "https://d1abc.cloudfront.net/bury.mp4", "bury");
    const video = await videoWithClip(dueno, { kind: "solo_gancho", hookSeconds: 4, segmentDurationMs: 4000, bodyClipIds: [] }, product);
    const { runId } = await startEdit(dueno, video.id, T0);
    expect((await specOf(runId)).clips).toMatchObject([{ role: "hook" }, { role: "body", url: "https://d1abc.cloudfront.net/bury.mp4", jobId: "lib-bury" }]);
  });

  it("«Audio original» es el audio de la referencia: el guardado; si no, el enlace; si no hay ninguno, nada", async () => {
    const audioOf = async (video: Video) => (await specOf((await startEdit(dueno, video.id, T0)).runId)).referenceAudio;
    const guardado = await videoWithClip(dueno, { referenceSource: "link", referenceUrl: REEL });
    await getDb().insert(schema.videoReferenceAudio).values({ videoId: guardado.id, mime: "audio/mp4", size: 3, durationMs: 1000, data: Buffer.from("m4a") });
    expect(await audioOf(guardado)).toEqual({ source: "web" });
    expect(await audioOf(await videoWithClip(dueno, { referenceSource: "link", referenceUrl: REEL }))).toEqual({ source: "enlace", url: REEL });
    expect(await audioOf(await videoWithClip(dueno, { referenceSource: "file" }))).toBeNull();
  });

  it("la edición de referencia: la del vídeo o, si no tiene, la de su producto en el lote", async () => {
    const batch = await createBatch(dueno, "Lote");
    const product = await makeProduct(dueno, { name: "EisWerk" });
    const GRUPO = "https://www.instagram.com/reel/grupo/";
    const PROPIA = "https://www.instagram.com/reel/propia/";
    await getDb().insert(schema.batchProducts).values({ batchId: batch.id, productId: product.id, editReferenceUrl: GRUPO });
    const heredada = await videoWithClip(dueno, { batchId: batch.id }, product);
    const propia = await videoWithClip(dueno, { batchId: batch.id, editReferenceUrl: PROPIA }, product);
    expect(await specOf((await startEdit(dueno, heredada.id, T0)).runId)).toMatchObject({ editReferenceUrl: GRUPO });
    expect(await specOf((await startEdit(dueno, propia.id, T0)).runId)).toMatchObject({ editReferenceUrl: PROPIA });
  });

  it("rótulos: los guardados mandan; si no, los del desglose; si no, las indicaciones y el CTA de siempre", () => {
    const product = { name: "FalterPfote", language: "de" };
    const none = { editMainText: null, editCtaText: null, note: null };
    expect(editTextsFor(none, product, null)).toEqual({ main: "FALTERPFOTE 😍", cta: standardCta("FalterPfote", "de") });
    expect(editTextsFor({ ...none, note: "Más luz\nTexto: LIDL × FALTERPFOTE 😳🦋" }, product, null).main).toBe("LIDL × FALTERPFOTE 😳🦋");
    const analysis = { editTexts: { main: "Das will jede! 😍", cta: "Kommentiere „FalterPfote“! 🦋" } };
    expect(editTextsFor({ ...none, note: "Texto: otro" }, product, analysis)).toEqual(analysis.editTexts);
    expect(editTextsFor({ ...none, editMainText: "Mío", editCtaText: "CTA mío" }, product, analysis)).toEqual({ main: "Mío", cta: "CTA mío" });
    expect(standardCta("Lumi", "it")).toContain("Lumi");
    expect(standardCta("TargetAlarm", "en")).toBe("Comment “TargetAlarm” if you want one too! 🤩");
  });

  it("los rótulos los cambia quien creó el vídeo o el dueño; con 1–200 caracteres", async () => {
    const product = await makeProduct(ana, { name: "Lumi" });
    const video = await videoWithClip(ana, {}, product);
    await getDb().insert(schema.productAssignments).values({ productId: product.id, userId: beto.id, assignedBy: dueno.id });
    expect(await setEditTexts(ana, video.id, { main: "  Hola   mundo " })).toMatchObject({ main: "Hola mundo" });
    expect(await setEditTexts(dueno, video.id, { cta: "Kommentiere!" })).toMatchObject({ main: "Hola mundo", cta: "Kommentiere!" });
    await expect(setEditTexts(beto, video.id, { main: "x" })).rejects.toMatchObject({ status: 403 });
    await expect(setEditTexts(ana, video.id, { main: "" })).rejects.toMatchObject({ status: 400 });
    await expect(setEditTexts(ana, video.id, { cta: "x".repeat(201) })).rejects.toMatchObject({ status: 400 });
    await as(ana);
    const response = await textsRoute(new Request("http://localhost/x", { method: "PUT", body: JSON.stringify({ main: "Neu" }) }), params(video.id));
    expect(response.status).toBe(200);
    expect((await videoView(ana, video.id)).editTexts).toMatchObject({ main: "Neu", cta: "Kommentiere!", editable: true });
  });
});

describe("quién monta", () => {
  it("quien creó el vídeo o el dueño; otra persona que lo ve, 403; quien no lo ve, 404; sin Mac", async () => {
    const product = await makeProduct(ana, { name: "Lumi" });
    const video = await videoWithClip(ana, {}, product);
    await expect(startEdit(beto, video.id)).rejects.toMatchObject({ status: 404 });
    await getDb().insert(schema.productAssignments).values({ productId: product.id, userId: beto.id, assignedBy: dueno.id });
    await expect(startEdit(beto, video.id)).rejects.toMatchObject({ status: 403 });
    expect((await startEdit(dueno, video.id)).runId).toBeGreaterThan(0);
    await expect(startEdit(ana, video.id)).rejects.toMatchObject({ status: 409, message: "Este vídeo ya se está montando." });
    // Va a la cola de la nube; el Mac no interviene.
    expect(await getDb().select().from(schema.agentTasks)).toHaveLength(0);
    expect(await getDb().select().from(schema.editRuns)).toHaveLength(1);
  });

  it("sin clip, 409; la ruta responde 202", async () => {
    const empty = await createVideo(dueno, (await makeProduct(dueno)).id);
    await expect(startEdit(dueno, empty.id)).rejects.toMatchObject({ status: 409, message: "El vídeo aún no tiene clip." });
    const video = await videoWithClip(dueno);
    await as(dueno);
    expect((await startRoute(new Request("http://localhost/x", { method: "POST" }), params(video.id))).status).toBe(202);
    expect((await videoView(dueno, video.id)).edit).toMatchObject({ status: "en_cola", canStart: false });
  });
});

describe("Traducción (queja del dueño, 29/11/2026)", () => {
  it("se marca al pedir el lote: el lote y cada vídeo la guardan, apagada por defecto", async () => {
    const product = await makeProduct(dueno, { name: "HaarZauber" });
    const lote = await createBatch(dueno, "Con traducción", { dubDialogue: true });
    expect(lote.dubDialogue).toBe(true);
    expect((await createBatch(dueno, "Sin traducción")).dubDialogue).toBe(false);
    await expect(createBatch(dueno, "Mal", { dubDialogue: "si" })).rejects.toMatchObject({ status: 400 });
    const con = await addVideoToBatch(dueno, lote.id, { productId: product.id, avatarPhotoId: null, avatarMode: "nadie", dubDialogue: true });
    const sin = await addVideoToBatch(dueno, lote.id, { productId: product.id, avatarPhotoId: null, avatarMode: "nadie" });
    expect(con.dubDialogue).toBe(true);
    expect(sin.dubDialogue).not.toBe(true);
    await expect(addVideoToBatch(dueno, lote.id, { productId: product.id, avatarPhotoId: null, avatarMode: "nadie", dubDialogue: "si" })).rejects.toMatchObject({ status: 400 });
    // El primer montaje ya lleva la traducción (doblaje con ElevenLabs), sin cambiar nada más.
    await withClip(con);
    const { runId } = await startEdit(dueno, con.id);
    expect(await specOf(runId)).toMatchObject({ dubDialogue: true });
  });

  it("encenderla en un vídeo ya montado rehace solo el montaje, con el diálogo doblado; apagarla lo rehace con el original", async () => {
    const video = await videoWithClip(dueno, { editStatus: "hecho" });
    const generations = async () => (await getDb().select().from(schema.generations).where(eq(schema.generations.videoId, video.id))).length;
    const before = await generations();
    const updated = await updateVideoChoices(dueno, video.id, { dubDialogue: true });
    expect(updated.editStatus).toBe("en_marcha");
    const runs = await getDb().select().from(schema.editRuns).where(eq(schema.editRuns.videoId, video.id));
    expect(runs).toHaveLength(1);
    expect((runs[0].spec as EditSpec).dubDialogue).toBe(true);
    // Ni imagen ni clip nuevos.
    expect(await generations()).toBe(before);
    // Con el montaje aún en cola, apagarla pone su ficha al día (no hay dos montajes).
    await updateVideoChoices(dueno, video.id, { dubDialogue: false });
    const after = await getDb().select().from(schema.editRuns).where(eq(schema.editRuns.videoId, video.id));
    expect(after).toHaveLength(1);
    expect((after[0].spec as EditSpec).dubDialogue).toBe(false);
  });

  it("sin montaje todavía no monta nada: el primero ya saldrá con ella", async () => {
    const video = await videoWithClip(dueno);
    await updateVideoChoices(dueno, video.id, { dubDialogue: true });
    expect(await getDb().select().from(schema.editRuns).where(eq(schema.editRuns.videoId, video.id))).toHaveLength(0);
    // Igual valor que antes: nada que rehacer.
    const hecho = await videoWithClip(dueno, { editStatus: "hecho", dubDialogue: true });
    await updateVideoChoices(dueno, hecho.id, { dubDialogue: true });
    expect(await getDb().select().from(schema.editRuns).where(eq(schema.editRuns.videoId, hecho.id))).toHaveLength(0);
  });
});

describe("la nube monta", () => {
  it("monta con los clips del almacén propio (o de Higgsfield si no están), la canción y guarda el MP4 en el almacén", async () => {
    const { song } = await uploadSong(dueno, mp3, { title: "Canción", dropMs: 4000 });
    const video = await videoWithClip(dueno, { songId: song.id, audioMode: "cancion" });
    await archiveSweep({ fetch: fakeFetch, store });
    expect((await getDb().select().from(schema.storedMedia)).map((r) => [r.status, r.error])).toEqual([["done", null]]);
    fetched.length = 0;
    const { runId } = await startEdit(dueno, video.id);
    const run = (await claimRun(new Date()))!;
    expect(run.id).toBe(runId);
    expect((await videoView(dueno, video.id)).edit).toMatchObject({ status: "montando" });
    expect(await runEdit(run, deps())).toBe("done");
    // El clip vino del almacén propio: no se pidió nada a Higgsfield.
    expect(fetched).toEqual([]);
    const [edit] = await editRows(video.id);
    expect(edit).toMatchObject({ version: 1, size: mp4.length, storageKey: `montajes/${video.id}/${runId}.mp4`, selfCheck: { ok: true, planos: 7, cortesEnBeat: "5/6" } });
    expect(await store.head(edit.storageKey!)).toBe(mp4.length);
    expect(await runRow(runId)).toMatchObject({ status: "done", attempts: 1 });
    expect((await videoView(dueno, video.id)).edit).toMatchObject({ status: "hecho", canStart: true, latest: { version: 1 } });
    // Se sirve con un enlace firmado del almacén (también la descarga, con su nombre).
    await as(dueno);
    const played = await editVideoRoute(new Request("http://localhost/x"), params(video.id));
    expect(played.status).toBe(302);
    expect(played.headers.get("location")).toMatch(/^\/api\/objetos\/montajes\//);
    const download = await editVideoRoute(new Request("http://localhost/x?descargar=1"), params(video.id));
    expect(download.headers.get("location")).toContain("n=EisWerk");
    // «Guardar en Fotos» del iPhone: el archivo entero desde esta web, sin redirigir al almacén.
    const direct = await editVideoRoute(new Request("http://localhost/x?descargar=1&directo=1"), params(video.id));
    expect(direct.status).toBe(200);
    expect(direct.headers.get("content-type")).toBe("video/mp4");
    expect(Buffer.from(await direct.arrayBuffer()).equals(mp4)).toBe(true);
    // «Volver a montar»: versión 2, ahora con el clip de Higgsfield (sin copia propia).
    await getDb().delete(schema.storedMedia);
    await startEdit(dueno, video.id);
    expect(await runEdit((await claimRun(new Date()))!, deps())).toBe("done");
    expect(fetched).toEqual([CLIP]);
    expect((await editRows(video.id)).map((row) => row.version)).toEqual([1, 2]);
  });

  it("si el montador no puede, el vídeo lo dice con su motivo y se puede volver a montar", async () => {
    const video = await videoWithClip(dueno, { title: "falla" });
    await startEdit(dueno, video.id);
    expect(await runEdit((await claimRun(new Date()))!, deps())).toBe("failed");
    expect(await getVideoFor(dueno, video.id)).toMatchObject({ editStatus: "fallido", editError: "No se pudo montar: Falta un clip descargado" });
    expect((await videoView(dueno, video.id)).edit).toMatchObject({ status: "fallido", canStart: true });
  });

  it("sin la fuente de los rótulos, falla con un motivo claro", async () => {
    const video = await videoWithClip(dueno);
    await startEdit(dueno, video.id);
    expect(await runEdit((await claimRun(new Date()))!, deps({ font: path.join(sampleDir, "no-existe.ttf") }))).toBe("failed");
    expect((await getVideoFor(dueno, video.id)).editError).toBe("No se pudo montar: falta la fuente de los rótulos en el servidor");
  });

  it("sin almacén, el MP4 va a la base de datos y se sirve con Range", async () => {
    setObjectStoreForTests(null);
    const video = await videoWithClip(dueno);
    await startEdit(dueno, video.id);
    expect(await runEdit((await claimRun(new Date()))!, deps({ store: null }))).toBe("done");
    expect((await editRows(video.id))[0]).toMatchObject({ storageKey: null, size: mp4.length });
    const partial = await editVideoResponse(dueno, video.id, "bytes=0-99");
    expect(partial.status).toBe(206);
    expect((await partial.arrayBuffer()).byteLength).toBe(100);
    expect((await editVideoResponse(dueno, video.id, `bytes=${mp4.length + 10}-`)).status).toBe(416);
  });

  it("un montaje sin latido vuelve a la cola; a los 3 intentos falla y el vídeo lo dice", async () => {
    const video = await videoWithClip(dueno);
    const { runId } = await startEdit(dueno, video.id, T0);
    for (let attempt = 1; attempt <= MAX_RUN_ATTEMPTS; attempt++) {
      const claimed = await claimRun(later(attempt * 10 * 60_000));
      expect(claimed?.id).toBe(runId);
      await requeueStaleRuns(later(attempt * 10 * 60_000 + RUN_STALE_MS + 1000));
    }
    expect(await runRow(runId)).toMatchObject({ status: "failed", attempts: MAX_RUN_ATTEMPTS });
    expect(await getVideoFor(dueno, video.id)).toMatchObject({ editStatus: "fallido", editError: INTERRUPTED });
  });

  it("varias personas a la vez: cada proceso monta como mucho MONTAJE_CONCURRENCIA a la vez, por orden", async () => {
    const ids: number[] = [];
    for (const user of [ana, beto, dueno]) {
      const video = await videoWithClip(user, {}, await makeProduct(user, { name: "P" }));
      ids.push((await startEdit(user, video.id)).runId);
    }
    await editLoopTick(deps());
    const running = (await getDb().select().from(schema.editRuns)).filter((run) => run.status !== "queued");
    expect(running.map((run) => run.id)).toEqual(ids.slice(0, MONTAJE_CONCURRENCY));
    await waitForActiveEdits();
    await editLoopTick(deps());
    await waitForActiveEdits();
    expect((await getDb().select().from(schema.editRuns)).map((run) => run.status)).toEqual(["done", "done", "done"]);
  });
});

describe("enlaces para el montaje", () => {
  it.each([false, null])("caso 12: un render ok con autocomprobación %s nunca acaba en hecho", async (check) => {
    const video = await videoWithClip(dueno);
    const { runId } = await startEdit(dueno, video.id);
    const badDir = path.join(sampleDir, `comprobacion-fallida-${runId}-${check}`);
    fs.mkdirSync(badDir);
    const script = FAKE_MONTADOR.replace("'ok': True, 'avisos': [], 'planos': 7", "'ok': False, 'avisos': [], 'planos': 7");
    fs.writeFileSync(path.join(badDir, "montar_auto.py"), check === null ? script.replace("'autocomprobacion': {", "'otro_informe': {") : script);
    expect(await runEdit((await claimRun(new Date()))!, deps({ montadorDir: badDir }))).toBe("failed");
    expect((await getVideoFor(dueno, video.id)).editStatus).toBe("fallido");
    expect((await runRow(runId)).status).toBe("failed");
    expect(await editRows(video.id)).toHaveLength(0);
  });

  it("la ficha definitiva conserva la edición al volver a montar y respeta un CTA manual", async () => {
    const video = await videoWithClip(dueno, { editReferenceUrl: REEL, editMainText: "Propuesta", autoEditTexts: { main: "Propuesta" } });
    const main = "Jeder EISLIEBHABER BRAUCHT das 😋🍨✨";
    const call = vi.fn().mockResolvedValueOnce({ data: { rotulos: [
      { desde_s: 0, es_cta: false, texto_original: main, franja_superior: .1, franja_inferior: .3 },
    ] } }).mockResolvedValueOnce({ data: { textos: [main] } });
    const options = deps({ runYtDlp: ytDlp(true), gateway: { call } as unknown as LlmGateway });
    const first = await startEdit(dueno, video.id);
    expect(await runEdit((await claimRun(new Date()))!, options)).toBe("done");
    expect(await specOf(first.runId)).toMatchObject({ texts: { main }, textOrigins: { main: "edicion", cta: "estandar" } });
    expect((await getVideoFor(dueno, video.id)).editMainText).toBe(main);
    await setEditTexts(dueno, video.id, { cta: "Mein CTA" });
    const second = await startEdit(dueno, video.id);
    expect(await runEdit((await claimRun(new Date()))!, options)).toBe("done");
    expect(await specOf(second.runId)).toMatchObject({ texts: { main, cta: "Mein CTA" }, textOrigins: { main: "edicion", cta: "manual" } });
    expect(call).toHaveBeenCalledTimes(2);
  });

  it("la referencia de edición se trae en la nube si se puede (una sola vez por enlace)", async () => {
    const video = await videoWithClip(dueno, { editReferenceUrl: REEL });
    await startEdit(dueno, video.id);
    expect(await runEdit((await claimRun(new Date()))!, deps({ runYtDlp: ytDlp(true) }))).toBe("done");
    const [media] = await getDb().select().from(schema.linkMedia);
    expect(media).toMatchObject({ url: REEL, status: "ready", objectKey: `enlaces/${media.id}.mp4`, mime: "video/mp4" });
    expect(await store.head(media.objectKey!)).toBe(mp4.length);
    // rea-video no está (pruebas): se monta con el patrón de siempre y se apunta; no se vuelve a intentar.
    expect(media.breakdownStatus).toBe("failed");
    expect((await editRows(video.id))[0].selfCheck).toMatchObject({ avisos: expect.arrayContaining([expect.stringContaining("rea-video")]) });
  });

  it("si la nube no puede, lo trae el Mac y el montaje espera; con el enlace ya en el almacén, monta", async () => {
    const { agentId } = await mac();
    const video = await videoWithClip(dueno, { editReferenceUrl: REEL });
    const { runId } = await startEdit(dueno, video.id);
    expect(await runEdit((await claimRun(new Date()))!, deps())).toBe("deferred");
    // Vuelve a la cola sin gastar el intento, para dentro de un minuto.
    expect(await runRow(runId)).toMatchObject({ status: "queued", attempts: 0 });
    expect(await claimRun(new Date())).toBeNull();
    // El Mac 1.4.0 se lleva la tarea y entrega el vídeo; uno anterior no la ve.
    expect(await claimTask(agentId, new Date())).toBeNull();
    const task = (await claimTask(agentId, new Date(), CAN)) as ClaimedTask & { kind: string };
    expect(task).toMatchObject({ kind: "enlace_medio", url: REEL });
    for (let index = 0; index * CHUNK_BYTES < mp4.length; index++) {
      await appendTaskChunk(agentId, task.taskId, task.uploadId, index, mp4.subarray(index * CHUNK_BYTES, (index + 1) * CHUNK_BYTES));
    }
    await finishTask(agentId, task.taskId, { ok: true, uploadId: task.uploadId, totalBytes: mp4.length });
    expect((await getDb().select().from(schema.linkMedia))[0]).toMatchObject({ status: "ready" });
    await getDb().update(schema.editRuns).set({ availableAt: new Date() }).where(eq(schema.editRuns.id, runId));
    expect(await runEdit((await claimRun(new Date()))!, deps())).toBe("done");
  });

  it.each(["Mac desconectado", "modelo sin saldo", "modelo roto"])("edición inaccesible (%s): termina con nota", async motivo => {
    await mac(new Date(Date.now() - 10 * 60_000));
    const video = await videoWithClip(dueno, { editReferenceUrl: REEL });
    const { runId } = await startEdit(dueno, video.id);
    const gateway: LlmGateway = { call: async () => {
      if (motivo === "modelo sin saldo") throw new LlmCapReachedError("saldo", "Sin saldo");
      throw new Error("roto");
    } };
    expect(await runEdit((await claimRun(new Date()))!, deps({ runYtDlp: ytDlp(motivo !== "Mac desconectado"), gateway }))).toBe("done");
    expect((await runRow(runId)).notes).toContainEqual(expect.stringContaining("No se pudo leer la edición"));
  });

  it("si el Mac no responde no inventa una edición sin referencia (caso 14)", async () => {
    await mac(new Date(Date.now() - 10 * 60_000));
    const video = await videoWithClip(dueno, { referenceSource: "link", referenceUrl: REEL });
    await startEdit(dueno, video.id);
    expect(await runEdit((await claimRun(new Date()))!, deps())).toBe("failed");
    expect(await editRows(video.id)).toHaveLength(0);
    expect((await getVideoFor(dueno, video.id)).editStatus).toBe("fallido");
  });

  it("sin Claude (API sin saldo y sin Mac) el montaje espera en vez de montar peor; al estar el Mac listo, sigue", async () => {
    const noCredit: LlmGateway = { call: async () => { throw new LlmCapReachedError("saldo", "Sin saldo en la API de Claude."); } };
    const video = await videoWithClip(dueno, { referenceSource: "link", referenceUrl: REEL });
    const { runId } = await startEdit(dueno, video.id);
    expect(await runEdit((await claimRun(new Date()))!, deps({ runYtDlp: ytDlp(true), gateway: noCredit }))).toBe("deferred");
    expect(await runRow(runId)).toMatchObject({ status: "queued", attempts: 0, error: WAITING_CLAUDE });
    expect((await getVideoFor(dueno, video.id)).editStatus).toBe("en_marcha");
    expect(await claimRun(new Date())).toBeNull();
    // El Mac del dueño pasa a tener Claude Code: los que esperaban se adelantan a ahora.
    const { agentId } = await createAgentToken(dueno, "Mac");
    await agentHeartbeat(agentId, { version: "1.8.1", ytDlp: null, claude: null });
    expect(await claimRun(new Date())).toBeNull();
    expect(await agentHeartbeat(agentId, { version: "1.8.1", ytDlp: null, claude: "2.1.330" })).toEqual({ claudeReady: true });
    const again = (await claimRun(new Date()))!;
    expect(again.id).toBe(runId);
    expect(await wakeRunsWaitingForClaude()).toBe(0);
    // Un fallo de lectura tampoco autoriza un montaje genérico.
    const broken: LlmGateway = { call: async () => { throw new Error("roto"); } };
    expect(await runEdit(again, deps({ runYtDlp: ytDlp(true), gateway: broken }))).toBe("failed");
    expect(await editRows(video.id)).toHaveLength(0);
  });

  it("con el Mac apagado más de 3 horas sigue esperando: ni falla ni fabrica la edición (vídeo 395, lote 104)", async () => {
    const macOff: LlmGateway = { call: async () => { throw new LlmCapReachedError("persona", "Esperando al Mac del dueño: se reanuda cuando vuelva a estar conectado."); } };
    const video = await videoWithClip(dueno, { referenceSource: "link", referenceUrl: REEL });
    const { runId } = await startEdit(dueno, video.id, T0);
    const late = later(3 * 60 * 60_000 + 60_000);
    const run = (await claimRun(late))!;
    expect(run.id).toBe(runId);
    expect(await runEdit(run, deps({ runYtDlp: ytDlp(true), gateway: macOff, now: () => late }))).toBe("deferred");
    expect(await runRow(runId)).toMatchObject({ status: "queued", error: WAITING_CLAUDE });
    expect((await getVideoFor(dueno, video.id)).editStatus).toBe("en_marcha");
    expect(await editRows(video.id)).toHaveLength(0);
  });

  it("una vez: los montajes de lote fallidos o hechos sin leer la referencia se vuelven a montar", async () => {
    const batch = await createBatch(dueno, "Lote");
    const product = await makeProduct(dueno, { name: "EisWerk" });
    const fallido = await videoWithClip(dueno, { batchId: batch.id }, product);
    const sinReferencia = await videoWithClip(dueno, { batchId: batch.id }, product);
    const bien = await videoWithClip(dueno, { batchId: batch.id }, product);
    const suelto = await videoWithClip(dueno, {}, product);
    for (const v of [sinReferencia, bien]) {
      const { runId } = await startEdit(dueno, v.id);
      const notes = v.id === sinReferencia.id ? ["No se pudo leer la edición de la referencia: se monta con el patrón de siempre"] : ["otra cosa"];
      await getDb().update(schema.editRuns).set({ status: "done", notes }).where(eq(schema.editRuns.id, runId));
      await getDb().update(schema.videos).set({ editStatus: "hecho" }).where(eq(schema.videos.id, v.id));
    }
    await getDb().update(schema.videos).set({ editStatus: "fallido", editError: "x" }).where(eq(schema.videos.id, fallido.id));
    await getDb().update(schema.videos).set({ editStatus: "fallido", editError: "x" }).where(eq(schema.videos.id, suelto.id));
    expect(await relaunchEditsWithoutClaude()).toBe(2);
    expect(await relaunchEditsWithoutClaude()).toBe(0);
    const status = async (id: number) => (await getVideoFor(dueno, id)).editStatus;
    expect([await status(fallido.id), await status(sinReferencia.id), await status(bien.id), await status(suelto.id)]).toEqual(["en_marcha", "en_marcha", "hecho", "fallido"]);
  });

  it("«Audio original» de un enlace: se saca su audio para el montador", async () => {
    const video = await videoWithClip(dueno, { referenceSource: "link", referenceUrl: REEL });
    await startEdit(dueno, video.id);
    expect(await runEdit((await claimRun(new Date()))!, deps({ runYtDlp: ytDlp(true) }))).toBe("done");
    expect((await editRows(video.id))[0].selfCheck).toMatchObject({ ok: true });
  });
});

describe("el lote", () => {
  async function batchOf(n: number) {
    const batch = await createBatch(dueno, "Lote");
    const product = await makeProduct(dueno, { name: "EisWerk" });
    const list: Video[] = [];
    for (let i = 0; i < n; i++) list.push(await videoWithClip(dueno, { batchId: batch.id, ...(i === 1 ? { title: "falla" } : {}) }, product));
    await getDb().update(schema.batches).set({ status: "listo" }).where(eq(schema.batches.id, batch.id));
    return { batch, list };
  }
  const statusOf = async (batchId: number) => (await getDb().select().from(schema.batches).where(eq(schema.batches.id, batchId)))[0].status;

  it("al quedar listo, un montaje por vídeo (sin Mac); con un montaje fallido sigue pendiente", async () => {
    const { batch, list } = await batchOf(2);
    await startBatchEdits(batch.id, T0);
    await startBatchEdits(batch.id, T0);
    expect(await getDb().select().from(schema.editRuns)).toHaveLength(2);
    expect(await statusOf(batch.id)).toBe("listo");
    expect(await runEdit((await claimRun(new Date()))!, deps())).toBe("done");
    expect(await statusOf(batch.id)).toBe("listo");
    expect(await runEdit((await claimRun(new Date()))!, deps())).toBe("failed");
    expect(await statusOf(batch.id)).toBe("listo");
    const view = await batchView(dueno, batch.id);
    expect(view.rows.map((row) => row.edit.status)).toEqual(["hecho", "fallido"]);
    expect(view.rows.map((row) => row.id)).toEqual(list.map((video) => video.id));
  });

  it.each(["fuera", "rechazado", "peticion", "fallido", "terminado"] as const)("no olvida pendientes al cerrar el lote: %s", async (state) => {
    const { batch, list } = await batchOf(1);
    const video = list[0];
    await getDb().update(schema.videos).set({ editStatus: state === "fallido" ? "fallido" : "hecho",
      autoSkipped: state === "fuera", ownerRedo: state === "peticion" ? { kind: "clip", afterId: 0 } : null }).where(eq(schema.videos.id, video.id));
    if (state === "rechazado") await getDb().update(schema.generations).set({ rejectReason: "Corregir la cámara" }).where(eq(schema.generations.videoId, video.id));
    await settleBatch(batch.id);
    expect(await statusOf(batch.id)).toBe(state === "terminado" ? "montado" : "listo");
  });

  it("un vídeo cuyo clip no se puede descargar queda fallido con el motivo; los demás se montan", async () => {
    const { batch, list } = await batchOf(2);
    await getDb().update(schema.generationResults).set({ url: "https://otro-sitio.example/x.mp4" }).where(eq(schema.generationResults.jobId, (await getDb().select().from(schema.generationResults))[0].jobId));
    await startBatchEdits(batch.id, T0);
    expect((await getVideoFor(dueno, list[0].id)).editError).toBe("El vídeo aún no tiene clip.");
    expect((await getVideoFor(dueno, list[1].id)).editStatus).toBe("en_marcha");
  });
});

describe("respuestas del vídeo montado", () => {
  it("sin montaje, 404", async () => {
    const video = await videoWithClip(dueno);
    await expect(editVideoResponse(dueno, video.id, null)).rejects.toMatchObject({ status: 404 });
  });
});

describe("plan de la tarjeta en el montaje (lote 17, vídeos 143–145)", () => {
  const plan: CardPlan = { version: 1, orders: [], bodySource: "reference" };
  const analysis = (video: Video, result: Record<string, unknown>) =>
    getDb().insert(schema.videoAnalyses).values({ videoId: video.id, version: 1, status: "done", kind: video.kind, note: video.note, referenceMediaId: video.referenceMediaId, clipModel: video.clipModel, createdBy: dueno.id, result }).returning({ id: schema.videoAnalyses.id });
  const analyses = (videoId: number) => getDb().select().from(schema.videoAnalyses).where(eq(schema.videoAnalyses.videoId, videoId));

  it.each([444, 446, 523])("audio original de la réplica %i conserva la referencia", async id => {
    const video = await videoWithClip(dueno, { kind: "replicar", clipModel: "happy_wan_prime", audioMode: "original", segmentDurationMs: 10604 });
    const referenceDialogue = id === 523 ? [] : [{ speaker: "principal", language: "de", text: "Eins, zwei, drei – mal sehen, wie es geworden ist", startS: 0, endS: 4.66 }];
    await analysis(video, { cardPlan: { ...plan, referenceDialogue } });
    await getDb().insert(schema.videoReferenceAudio).values({ videoId: video.id, mime: "audio/mpeg", data: mp3, size: mp3.length, durationMs: 10604 });
    expect(await specOf((await startEdit(dueno, video.id)).runId)).toMatchObject({
      referenceAudio: { source: "web" }, nativeAudio: id !== 523, dialogueRequired: referenceDialogue, dubDialogue: false,
    });
  });

  it.each([true, false])("1071 conserva el montaje solo tras un fallo automático (%s)", async automaticReview => {
    const video = await videoWithClip(dueno);
    const first = await startEdit(dueno, video.id);
    expect(await runEdit((await claimRun(new Date()))!, deps())).toBe("done");
    const pendiente = { texto: "Ajustar duración", automaticReview, por: dueno.id, reportId: null, at: new Date().toISOString() };
    await getDb().update(schema.videos).set({ editOverride: { rotulos: null, cambios: [], pendiente } }).where(eq(schema.videos.id, video.id));
    const next = await startEdit(dueno, video.id);
    const run = (await claimRun(new Date()))!;
    const gateway = { call: async () => { throw new Error("El Mac no ha podido hacer esta llamada a Claude."); } } as unknown as LlmGateway;
    expect(await runEdit(run, deps({ gateway }))).toBe("failed");
    expect(await getVideoFor(dueno, video.id)).toMatchObject(automaticReview
      ? { editStatus: "hecho", editError: null, editRunId: first.runId, editOverride: { pendiente: null } }
      : { editStatus: "fallido", editOverride: { pendiente } });
    if (automaticReview) expect((await runRow(next.runId)).notes?.join(" ")).toContain("automátic");
  });

  it("un plan que no cambió (la ficha vuelve de jsonb con otro orden de claves) monta sin rehacer el desglose ni preguntar", async () => {
    const video = await videoWithClip(dueno);
    await analysis(video, { cardPlan: plan });
    const { runId } = await startEdit(dueno, video.id);
    expect(Object.keys((await specOf(runId)).cardPlan!)).toEqual(["orders", "version", "bodySource"]);
    expect(await runEdit((await claimRun(new Date()))!, deps())).toBe("done");
    expect(await runRow(runId)).toMatchObject({ status: "done", error: null });
    expect(await analyses(video.id)).toHaveLength(1);
    expect((await getVideoFor(dueno, video.id))).toMatchObject({ autoStop: null, editStatus: "hecho" });
    expect((await getDb().select().from(schema.generations).where(eq(schema.generations.videoId, video.id))).every((g) => g.rejectReason === null)).toBe(true);
  });

  it("un desglose anterior al plan: el plan se calcula una vez, se guarda en el desglose y se usa", async () => {
    const video = await videoWithClip(dueno);
    await analysis(video, {});
    const { runId } = await startEdit(dueno, video.id);
    expect((await specOf(runId)).cardPlan).toEqual(plan);
    expect((await analyses(video.id))[0].result).toMatchObject({ cardPlan: plan });
    expect(await runEdit((await claimRun(new Date()))!, deps())).toBe("done");
    expect(await analyses(video.id)).toHaveLength(1);
  });

  it("con texto en la tarjeta y sin plan guardado: una sola llamada aunque se pida varias veces", async () => {
    const video = await videoWithClip(dueno, { note: "La rueda verde, luego roja y luego amarilla" });
    await analysis(await getVideoFor(dueno, video.id), {});
    const written: CardPlan = { version: 1, bodySource: "reference", orders: [{ id: 1, text: "Verde, roja y amarilla", phases: ["clip"], verification: "Colores en orden" }] };
    const call = vi.fn(async () => ({ data: written }));
    const gateway = { call } as unknown as LlmGateway;
    const fresh = await getVideoFor(dueno, video.id);
    expect((await currentCardPlan(fresh, gateway))?.plan).toEqual(written);
    expect((await currentCardPlan(fresh, gateway))?.plan).toEqual(written);
    expect(call).toHaveBeenCalledTimes(1);
  });

  it("los vídeos parados por el falso cambio vuelven solos al lote y la falsa reparación no cuenta como ronda", async () => {
    const batch = await createBatch(dueno, "Lote 17");
    const product = await makeProduct(dueno, { name: "ReifenGlanz" });
    const stuck = await videoWithClip(dueno, { batchId: batch.id }, product);
    const changed = await videoWithClip(dueno, { batchId: batch.id }, product);
    await analysis(stuck, { cardPlan: plan });
    await analysis(changed, { cardPlan: { ...plan, bodySource: "generated" } });
    const stop = `${CARD_QUESTION_PREFIX}Se agotaron las rondas de desglose sin cumplir ${PLAN_CHANGED_REASON}. ¿Qué cambio concreto quieres para resolverlo?`;
    for (const video of [stuck, changed]) {
      // La ficha tal como vuelve de jsonb y la parada de producción.
      await getDb().insert(schema.editRuns).values({ videoId: video.id, status: "failed", spec: JSON.parse('{"cardPlan":{"orders":[],"version":1,"bodySource":"reference"}}'), requestedBy: dueno.id, error: stop });
      await getDb().update(schema.videos).set({ autoStop: stop, editStatus: "fallido", editError: stop }).where(eq(schema.videos.id, video.id));
      await getDb().update(schema.generations).set({ rejectReason: `${CARD_QUESTION_PREFIX}${PLAN_CHANGED_REASON}` }).where(eq(schema.generations.videoId, video.id));
    }
    await getDb().update(schema.batches).set({ status: "preguntas", confirmedAt: T0 }).where(eq(schema.batches.id, batch.id));

    expect(await releaseFalsePlanChangeStops()).toEqual([stuck.id]);
    expect(await getVideoFor(dueno, stuck.id)).toMatchObject({ autoStop: null, editStatus: null, editError: null });
    expect((await getDb().select().from(schema.generations).where(eq(schema.generations.videoId, stuck.id)))[0].rejectReason).toMatch(/^Corrección automática: /);
    // Un cambio real del plan no se toca: sigue con su pregunta y el lote espera.
    expect((await getVideoFor(dueno, changed.id)).autoStop).toBe(stop);
    expect((await getDb().select().from(schema.batches).where(eq(schema.batches.id, batch.id)))[0].status).toBe("preguntas");
    expect(await analyses(stuck.id)).toHaveLength(1);

    // Resuelto el otro, el lote confirmado vuelve a «Clips» para montar.
    await getDb().update(schema.videos).set({ autoStop: null }).where(eq(schema.videos.id, changed.id));
    await getDb().update(schema.videos).set({ autoStop: stop }).where(eq(schema.videos.id, stuck.id));
    expect(await releaseFalsePlanChangeStops()).toEqual([stuck.id]);
    expect((await getDb().select().from(schema.batches).where(eq(schema.batches.id, batch.id)))[0].status).toBe("clips");
  });
});


it("desde cero sin referencia: canción obligatoria y audio nativo sin referencia editorial", async () => {
  const desdeCero = await import("@/server/videos/desde-cero");
  // El autopiloto llega al montaje con las tomas hechas y su plan de empalme.
  const splice = vi.spyOn(desdeCero, "splicePlan").mockResolvedValue([{ index: 0, durationMs: 3000 }]);
  try {
    const video = await videoWithClip(dueno, { kind: "desde_cero", referenceStatus: "not_required", adaptation: "Producto sobre una mesa", avatarMode: "nadie", editReferenceUrl: REEL });
    await expect(startEdit(dueno, video.id)).rejects.toThrow("¿Qué canción?");
    const { song } = await uploadSong(dueno, mp3, { title: "Elegida" });
    await getDb().update(schema.videos).set({ songId: song.id, audioMode: "cancion" }).where(eq(schema.videos.id, video.id));
    const spec = await specOf((await startEdit(dueno, video.id)).runId);
    expect(spec).toMatchObject({ song: { id: song.id }, referenceAudio: null, editReferenceUrl: null, replicaReference: null, preserveClipAudio: true, dubDialogue: false });
    expect(spec.noSong).toBeUndefined();
  } finally { splice.mockRestore(); }
});

it("desde cero «Sin canción» (19/12/2026): monta sin preguntar, sin música y con el sonido de los clips", async () => {
  const desdeCero = await import("@/server/videos/desde-cero");
  const { setVideoSong } = await import("@/server/videos/videos");
  const splice = vi.spyOn(desdeCero, "splicePlan").mockResolvedValue([{ index: 0, durationMs: 3000 }]);
  try {
    const video = await videoWithClip(dueno, { kind: "desde_cero", referenceStatus: "not_required", adaptation: "Producto sobre una mesa", avatarMode: "nadie" });
    expect(await setVideoSong(dueno, video.id, "sin_cancion")).toMatchObject({ songId: null, audioMode: "sin_cancion" });
    const spec = await specOf((await startEdit(dueno, video.id)).runId);
    expect(spec).toMatchObject({ song: null, noSong: true, nativeAudio: true, referenceAudio: null });
    const replica = await videoWithClip(dueno, { kind: "replicar" });
    await expect(setVideoSong(dueno, replica.id, "sin_cancion")).rejects.toMatchObject({ status: 400 });
    // Al pasar a «Replicar» vuelve el audio original: el montaje no se queda esperando.
    const { updateVideoChoices } = await import("@/server/videos/videos");
    const adaptar = await videoWithClip(dueno, { kind: "adaptar_referencia" });
    await setVideoSong(dueno, adaptar.id, "sin_cancion");
    expect(await updateVideoChoices(dueno, adaptar.id, { kind: "replicar" })).toMatchObject({ audioMode: "original", songId: null });
  } finally { splice.mockRestore(); }
});
