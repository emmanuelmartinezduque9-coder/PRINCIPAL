import { batchDraftFor } from "@/server/videos/batch-draft";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { getPool } from "@/db/client";
import { stopWorker } from "@/jobs/boss";
import { startingAvatar } from "@/lib/default-avatar";
import { setAssignments } from "@/server/access";
import { login, resetLoginAttempts, type AuthUser } from "@/server/auth";
import { setPersonDisabled } from "@/server/people";
import { addProductPhoto } from "@/server/photos";
import { getVideoProduct, updateProduct, type Product } from "@/server/products";
import { seedRules } from "@/server/rules";
import { autoAnalyzePending, autoRequestAnalysis, ownerNotes } from "@/server/videos/analysis";
import {
  addVideoToBatch,
  batchView,
  createBatch,
  duplicateBatch,
  duplicateBatchVideo,
  removeBatchVideo,
  setBatchAutoAnalyze,
  setBatchProductClipModel,
  setBatchProductEditReference,
  setBatchProductNotes,
} from "@/server/videos/batches";
import { briefOf } from "@/server/videos/brief";
import { createVideo, effectiveEditReferenceUrl, getVideoFor, updateVideoChoices, videoView, type Video } from "@/server/videos/videos";
import { PATCH as patchBatchRoute } from "@/app/api/lotes/[id]/route";
import { PUT as notesRoute } from "@/app/api/lotes/[id]/productos/[productId]/route";
import { DELETE as removeRoute } from "@/app/api/lotes/[id]/videos/[videoId]/route";
import { POST as duplicateRoute } from "@/app/api/lotes/[id]/videos/[videoId]/duplicar/route";
import { PATCH as patchProductRoute } from "@/app/api/productos/[id]/route";
import { makeProduct, makeUser, TEST_PASSWORD, seedanceByDefault } from "./helpers/fixtures";
import { truncateAll } from "./helpers/global-setup";

const cookie = vi.hoisted(() => ({ value: undefined as string | undefined }));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (name === "pr_sesion" && cookie.value ? { name, value: cookie.value } : undefined),
  }),
}));

const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(60, 1)]);

let dueno: AuthUser;
let ana: AuthUser;
let luis: AuthUser;
let lampara: Product;
let botella: Product;
let avatar: number;

const as = async (user: AuthUser) => {
  cookie.value = (await login(user.email, TEST_PASSWORD))!.token;
};
const json = (body: unknown, method = "PUT") => new Request("http://localhost/x", { method, body: JSON.stringify(body) });

beforeEach(async () => {
  await truncateAll();
  resetLoginAttempts();
  delete process.env.PRINCIPAL_AUTH;
  cookie.value = undefined;
  await seedRules();
  dueno = await makeUser("dueno");
  ana = await makeUser("colaborador");
  luis = await makeUser("colaborador");
  lampara = await makeProduct(ana, { name: "Lámpara Luna" });
  botella = await makeProduct(ana, { name: "Botella" });
  avatar = (await addProductPhoto(ana, lampara.id, JPEG, "avatar")).id;
  await addProductPhoto(ana, lampara.id, JPEG, "articulo");
});

afterAll(async () => {
  await stopWorker();
});

/** Referencia lista como la dejaría la preparación (`media`), con dos fotogramas. */
async function readyReference(videoId: number, media = "media-1"): Promise<void> {
  const pool = getPool();
  await pool.query(
    "update videos set reference_status = 'ready', reference_media_id = $2, reference_duration_ms = 6000, segment_duration_ms = 6000, cuts_ms = '[2000]'::jsonb where id = $1",
    [videoId, media],
  );
  await pool.query("delete from video_frames where video_id = $1", [videoId]);
  for (const index of [0, 1]) {
    await pool.query("insert into video_frames (video_id, index, time_ms, mime, size, data) values ($1, $2, $3, 'image/jpeg', $4, $5)", [
      videoId,
      index,
      index * 500,
      JPEG.length,
      JPEG,
    ]);
  }
}

const analysesOf = async (videoId: number) =>
  (await getPool().query("select id, status, reference_media_id as media, product_notes as \"productNotes\" from video_analyses where video_id = $1 order by id", [videoId]))
    .rows;

async function batchVideo(batchId: number, over: Record<string, unknown> = {}): Promise<Video> {
  return addVideoToBatch(ana, batchId, { productId: lampara.id, avatarPhotoId: avatar, avatarMode: "elegido", ...over });
}


// Pruebas del flujo de Seedance (antes de poder elegir el modelo del clip).
seedanceByDefault();

describe("modelo del vídeo: por vídeo, nunca del grupo", () => {
  it("cambiar el modelo del grupo no toca los vídeos (orden de Emmanuel, 24/11/2026); cada vídeo lleva el suyo", async () => {
    const lote = await createBatch(ana, "Modelos");
    const porDefecto = await batchVideo(lote.id);
    const propio = await batchVideo(lote.id, { clipModel: "wan3_0_prime" });
    expect(porDefecto.clipModel).toBe("seedance_2_5"); // estas pruebas fijan Seedance por defecto (seedanceByDefault)
    await setBatchProductClipModel(ana, lote.id, lampara.id, "hf_mult_replace_object");
    const model = async (id: number) => (await getVideoFor(ana, id)).clipModel;
    expect([await model(porDefecto.id), await model(propio.id)]).toEqual(["seedance_2_5", "wan3_0_prime"]);
    await expect(batchVideo(lote.id, { clipModel: "hf_mult_motion_control_flash" })).rejects.toMatchObject({ status: 400 });
  });
});

describe("indicaciones por producto del lote", () => {
  it("se guardan por lote y producto, llegan al desglose y cambiarlas deja el desglose por repetir", async () => {
    const lote = await createBatch(ana, "A");
    const v = await batchVideo(lote.id, { note: "Gancho\nen 1 s" });
    expect(await setBatchProductNotes(ana, lote.id, lampara.id, "  Siempre de noche, luz cálida  ")).toBe("Siempre de noche, luz cálida");

    // Lo que se manda a Claude: las del producto, y después las del vídeo.
    const brief = briefOf({ ...(await getVideoFor(ana, v.id)), productNotes: "Siempre de noche, luz cálida", answers: null });
    expect(ownerNotes(brief)).toBe(
      [
        "<indicaciones_del_encargo>",
        "Para todos los vídeos de este producto en el lote:",
        "<indicaciones_del_producto>",
        "Siempre de noche, luz cálida",
        "</indicaciones_del_producto>",
        "Cambios específicos de este vídeo:",
        "<cambios_especificos>",
        "Gancho\nen 1 s",
        "</cambios_especificos>",
        "</indicaciones_del_encargo>",
      ].join("\n"),
    );

    // Un desglose hecho con esas indicaciones vale; al cambiarlas, ya no.
    await readyReference(v.id);
    await getPool().query(
      "insert into video_analyses (video_id, version, status, reference_media_id, note, product_notes, created_by) values ($1, 1, 'done', 'media-1', $2, $3, $4)",
      [v.id, "Gancho\nen 1 s", "Siempre de noche, luz cálida", ana.id],
    );
    expect((await videoView(ana, v.id)).analysis).toMatchObject({ stale: false });
    expect((await videoView(ana, v.id)).productNotes).toBe("Siempre de noche, luz cálida");
    expect((await batchView(ana, lote.id)).rows[0].analysis).toMatchObject({ stale: false });
    await setBatchProductNotes(ana, lote.id, lampara.id, "De día");
    expect((await videoView(ana, v.id)).analysis).toMatchObject({ stale: true, staleReason: "brief" });
    expect((await batchView(ana, lote.id)).rows[0].analysis).toMatchObject({ stale: true, staleReason: "brief" });
    // Quitarlas también cuenta.
    expect(await setBatchProductNotes(ana, lote.id, lampara.id, "   ")).toBeNull();
    expect((await batchView(ana, lote.id)).groups).toEqual([{ productId: lampara.id, name: "Lámpara Luna", coverPhotoId: expect.any(Number), notes: null, editReferenceUrl: null, clipModel: null, videos: 1 }]);
    expect((await videoView(ana, v.id)).analysis).toMatchObject({ stale: true });
  });

  it("solo quien creó el lote, con un producto que ve, y como mucho 4.000 caracteres", async () => {
    const lote = await createBatch(ana, "A");
    await expect(setBatchProductNotes(ana, lote.id, lampara.id, "x".repeat(4_001))).rejects.toMatchObject({
      status: 400,
      message: "Las indicaciones no pueden tener más de 4.000 caracteres.",
    });
    await expect(setBatchProductNotes(ana, lote.id, lampara.id, 5)).rejects.toMatchObject({ status: 400 });
    await expect(setBatchProductNotes(dueno, lote.id, lampara.id, "x")).rejects.toMatchObject({ status: 403 });
    await expect(setBatchProductNotes(luis, lote.id, lampara.id, "x")).rejects.toMatchObject({ status: 404 });
    const deLuis = await makeProduct(luis);
    await expect(setBatchProductNotes(ana, lote.id, deLuis.id, "x")).rejects.toMatchObject({ status: 404 });
    expect(await setBatchProductNotes(ana, lote.id, lampara.id, "x".repeat(4_000))).toHaveLength(4_000);

    await as(ana);
    const ctx = (productId: number) => ({ params: Promise.resolve({ id: String(lote.id), productId: String(productId) }) });
    const ok = await notesRoute(json({ notes: "Más luz" }), ctx(botella.id));
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ notes: "Más luz" });
    expect((await notesRoute(json({ notes: ["x"] }), ctx(botella.id))).status).toBe(400);
    await as(luis);
    expect((await notesRoute(json({ notes: "x" }), ctx(botella.id))).status).toBe(404);
  });

  it("«Cambios específicos»: varias líneas y hasta 6.000 caracteres", async () => {
    const lote = await createBatch(ana, "A");
    const v = await batchVideo(lote.id, { note: " Uno\r\nDos " });
    expect(v.note).toBe("Uno\nDos");
    expect(await updateVideoChoices(ana, v.id, { note: "x".repeat(6_000) })).toMatchObject({ note: "x".repeat(6_000) });
    await expect(updateVideoChoices(ana, v.id, { note: "x".repeat(6_001) })).rejects.toMatchObject({
      status: 400,
      message: "«Cambios específicos» no puede tener más de 6.000 caracteres.",
    });
  });
});

describe("«Edición de referencia» del grupo", () => {
  const GRUPO = "https://www.instagram.com/reel/GRUPO1/";
  const OTRA = "https://www.instagram.com/reel/GRUPO2/";
  const PROPIA = "https://www.tiktok.com/@marca/video/7301234567890";

  it("el país de la «Traducción» se guarda en el vídeo, manda sobre el del producto y viaja al duplicar (23/12/2026)", async () => {
    const lote = await createBatch(ana, "Francia");
    const francia = await batchVideo(lote.id, { dubDialogue: true, targetCountry: "FR" });
    const normal = await batchVideo(lote.id);
    const apagada = await batchVideo(lote.id, { dubDialogue: false, targetCountry: "IT" });
    expect([francia.targetCountry, normal.targetCountry, apagada.targetCountry]).toEqual(["FR", null, null]);
    expect(await getVideoProduct(ana, francia)).toMatchObject({ id: lampara.id, language: "fr", countries: ["FR"] });
    expect(await getVideoProduct(ana, normal)).toMatchObject({ language: lampara.language, countries: lampara.countries });
    const rows = (await batchView(ana, lote.id)).rows;
    expect(rows.find((row) => row.id === francia.id)!.translationLanguage).toBe("fr");
    expect(rows.find((row) => row.id === normal.id)!.translationLanguage).toBe(lampara.language);
    await expect(batchVideo(lote.id, { dubDialogue: true, targetCountry: "XX" })).rejects.toMatchObject({ status: 400 });
    const copia = await duplicateBatch(ana, lote.id, { name: "Copia", items: [{ videoId: francia.id, variantId: null }] });
    expect((await batchView(ana, copia.id)).rows[0].translationLanguage).toBe("fr");
    expect((await batchDraftFor(ana, lote.id)).groups[0].rows.map((row) => row.targetCountry)).toEqual(["FR", undefined, undefined]);
  });

  it("se guarda por lote y producto, pasa a los vídeos sin una propia y el tablero la enseña", async () => {
    const lote = await createBatch(ana, "A");
    const sinNada = await batchVideo(lote.id);
    const propia = await batchVideo(lote.id, { editReferenceUrl: PROPIA });
    const otroProducto = await addVideoToBatch(ana, lote.id, { productId: botella.id, avatarPhotoId: null, avatarMode: "nadie" });
    // Sin la del grupo, cada vídeo tiene la suya (o ninguna).
    expect(await effectiveEditReferenceUrl(await getVideoFor(ana, sinNada.id))).toBeNull();

    expect(await setBatchProductEditReference(ana, lote.id, lampara.id, GRUPO)).toBe(GRUPO);
    let view = await batchView(ana, lote.id);
    expect(view.groups.find((g) => g.productId === lampara.id)).toMatchObject({ editReferenceUrl: GRUPO, notes: null });
    expect(view.groups.find((g) => g.productId === botella.id)).toMatchObject({ editReferenceUrl: null });
    const urlOf = (id: number) => view.rows.find((row) => row.id === id)!.editReferenceUrl;
    expect([urlOf(sinNada.id), urlOf(propia.id), urlOf(otroProducto.id)]).toEqual([GRUPO, PROPIA, null]);

    // Cambiarla mueve los que la heredaban; la propia sigue.
    await setBatchProductEditReference(ana, lote.id, lampara.id, OTRA);
    view = await batchView(ana, lote.id);
    expect([urlOf(sinNada.id), urlOf(propia.id)]).toEqual([OTRA, PROPIA]);

    // Un vídeo sin enlace propio usa la del grupo («propia ?? grupo»).
    await getPool().query("update videos set edit_reference_url = null where id = $1", [sinNada.id]);
    expect(await effectiveEditReferenceUrl(await getVideoFor(ana, sinNada.id))).toBe(OTRA);
    expect(await effectiveEditReferenceUrl(await getVideoFor(ana, propia.id))).toBe(PROPIA);

    // Con indicaciones, quitar una no borra la otra.
    await setBatchProductNotes(ana, lote.id, lampara.id, "Luz cálida");
    expect(await setBatchProductEditReference(ana, lote.id, lampara.id, "")).toBeNull();
    view = await batchView(ana, lote.id);
    expect(view.groups.find((g) => g.productId === lampara.id)).toMatchObject({ editReferenceUrl: null, notes: "Luz cálida" });
    expect([urlOf(sinNada.id), urlOf(propia.id)]).toEqual([null, PROPIA]);
    await setBatchProductEditReference(ana, lote.id, lampara.id, GRUPO);
    expect(await setBatchProductNotes(ana, lote.id, lampara.id, null)).toBeNull();
    expect((await batchView(ana, lote.id)).groups.find((g) => g.productId === lampara.id)).toMatchObject({ editReferenceUrl: GRUPO, notes: null });
  });

  it("por la ruta, junto a las indicaciones; enlace no admitido 400 y solo quien creó el lote", async () => {
    const lote = await createBatch(ana, "A");
    await batchVideo(lote.id);
    const ctx = { params: Promise.resolve({ id: String(lote.id), productId: String(lampara.id) }) };
    await as(ana);
    const ok = await notesRoute(json({ notes: "Más luz", editReferenceUrl: GRUPO }), ctx);
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ notes: "Más luz", editReferenceUrl: GRUPO });
    expect((await notesRoute(json({ editReferenceUrl: "https://example.com/x" }), ctx)).status).toBe(400);
    expect((await notesRoute(json({}), ctx)).status).toBe(400);
    await expect(setBatchProductEditReference(dueno, lote.id, lampara.id, GRUPO)).rejects.toMatchObject({ status: 403 });
    await expect(setBatchProductEditReference(luis, lote.id, lampara.id, GRUPO)).rejects.toMatchObject({ status: 404 });
  });
});

describe("tablero agrupado por producto", () => {
  it("un grupo por producto en el orden de su primer vídeo, con portada, indicaciones y cuántos vídeos", async () => {
    const lote = await createBatch(ana, "A");
    await batchVideo(lote.id);
    await addVideoToBatch(ana, lote.id, { productId: botella.id, avatarPhotoId: null, avatarMode: "nadie" });
    await batchVideo(lote.id);
    await setBatchProductNotes(ana, lote.id, botella.id, "Sin texto");
    const view = await batchView(ana, lote.id);
    expect(view.batch.autoAnalyze).toBe(true);
    expect(view.groups.map((g) => [g.productId, g.name, g.notes, g.videos])).toEqual([
      [lampara.id, "Lámpara Luna", null, 2],
      [botella.id, "Botella", "Sin texto", 1],
    ]);
    expect(view.groups[0].coverPhotoId).not.toBeNull();
    expect(view.groups[1].coverPhotoId).toBeNull();
  });

  it("enseña los riesgos del último desglose hecho", async () => {
    const lote = await createBatch(ana, "A");
    const v = await batchVideo(lote.id);
    await readyReference(v.id);
    const risks = [
      { kind: "texto_en_pantalla", detail: "La referencia lleva un rótulo." },
      { kind: "funcion_inexistente", detail: "La lámpara no cambia de color." },
    ];
    await getPool().query(
      "insert into video_analyses (video_id, version, status, reference_media_id, result, created_by) values ($1, 1, 'done', 'media-1', $2, $3)",
      [v.id, JSON.stringify({ risks }), ana.id],
    );
    expect((await batchView(ana, lote.id)).rows[0].risks).toEqual(risks);
    // Con otro desglose en marcha, todavía no hay riesgos que enseñar.
    await getPool().query("insert into video_analyses (video_id, version, status, reference_media_id, created_by) values ($1, 2, 'queued', 'media-1', $2)", [
      v.id,
      ana.id,
    ]);
    expect((await batchView(ana, lote.id)).rows[0].risks).toEqual([]);
  });
});

describe("duplicar y quitar filas", () => {
  it("duplicar copia lo elegido y reutiliza la referencia lista con sus fotogramas; sin desglose válido, espera a que lo cambien", async () => {
    const lote = await createBatch(ana, "A");
    const v = await batchVideo(lote.id, { kind: "adaptacion_concepto", adaptation: "Idea", note: "Más luz" });
    await updateVideoChoices(ana, v.id, { clipResolution: "720p" });
    await readyReference(v.id);
    await getPool().query("insert into video_reference_audio (video_id, mime, size, duration_ms, data) values ($1, 'audio/mp4', 3, 6000, $2)", [v.id, Buffer.from("m4a")]);
    // Un desglose de otras indicaciones (replicar, sin nota): no vale y no se copia.
    await getPool().query("insert into video_analyses (video_id, version, status, reference_media_id, created_by) values ($1, 1, 'done', 'media-1', $2)", [
      v.id,
      ana.id,
    ]);

    const copy = await duplicateBatchVideo(ana, lote.id, v.id);
    // También el audio de la referencia («Audio original» del montaje).
    expect((await getPool().query("select data from video_reference_audio where video_id = $1", [copy.id])).rows[0].data.toString()).toBe("m4a");
    expect(copy).toMatchObject({
      batchId: lote.id,
      productId: lampara.id,
      title: "Vídeo 2",
      kind: "adaptacion_concepto",
      adaptation: "Idea",
      note: "Más luz",
      avatarMode: "elegido",
      avatarPhotoId: avatar,
      clipResolution: "720p",
      referenceStatus: "ready",
      referenceMediaId: "media-1",
      segmentDurationMs: 6000,
      cutsMs: [2000],
      imagePrompt: null,
      skipAutoAnalysis: true,
    });
    expect((await videoView(ana, copy.id)).frames).toEqual([
      { index: 0, timeMs: 0 },
      { index: 1, timeMs: 500 },
    ]);
    expect(await analysesOf(copy.id)).toEqual([]);
    // No se gasta en Claude por un duplicado que nadie ha tocado…
    expect(await autoRequestAnalysis(copy.id)).toBe(false);
    expect(await autoAnalyzePending()).toBe(0);
    expect(await analysesOf(copy.id)).toEqual([]);
    // …hasta que se cambia.
    await updateVideoChoices(ana, copy.id, { note: "Menos luz" });
    expect(await autoAnalyzePending()).toBe(1);
    expect(await analysesOf(copy.id)).toHaveLength(1);

    // Sin referencia lista, el duplicado empieza sin referencia.
    const sinReferencia = await batchVideo(lote.id);
    expect(await duplicateBatchVideo(ana, lote.id, sinReferencia.id)).toMatchObject({ referenceStatus: "none", referenceMediaId: null, skipAutoAnalysis: false });
  });

  it("duplicar con un desglose válido lo copia (resultado, prompts y uso de la imagen) sin gastar; al editar el duplicado deja de valer", async () => {
    const lote = await createBatch(ana, "A");
    await setBatchProductNotes(ana, lote.id, lampara.id, "Luz cálida");
    const v = await batchVideo(lote.id, { note: "Más luz", clipModel: "wan3_0_prime" });
    await readyReference(v.id);
    const result = { conceptLogic: "Idea", risks: [{ kind: "escala", detail: "Sin mano." }], imagePrompt: "Image 1 …", videoPrompt: "@Video1 …", frameUse: "contextual_reference" };
    await getPool().query(
      `insert into video_analyses (video_id, version, status, reference_media_id, note, product_notes, result, rule_versions, spend_entry_id, created_by, clip_model)
       values ($1, 1, 'done', 'media-1', 'Más luz', 'Luz cálida', $2, '{"video-seedance": 3}'::jsonb, 77, $3, 'wan3_0_prime')`,
      [v.id, JSON.stringify(result), ana.id],
    );
    await getPool().query("update videos set image_prompt = 'Image 1 …', video_prompt = '@Video1 …', frame_use = 'contextual_reference' where id = $1", [v.id]);

    const copy = await duplicateBatchVideo(ana, lote.id, v.id);
    expect(copy).toMatchObject({ imagePrompt: "Image 1 …", videoPrompt: "@Video1 …", frameUse: "contextual_reference", skipAutoAnalysis: false });
    const [copied] = (
      await getPool().query(
        'select version, status, result, note, product_notes as "productNotes", rule_versions as "ruleVersions", spend_entry_id as "spendEntryId" from video_analyses where video_id = $1',
        [copy.id],
      )
    ).rows;
    expect(copied).toEqual({ version: 1, status: "done", result, note: "Más luz", productNotes: "Luz cálida", ruleVersions: { "video-seedance": 3 }, spendEntryId: null });
    expect((await videoView(ana, copy.id)).analysis).toMatchObject({ status: "done", stale: false, costMicros: null });
    expect((await batchView(ana, lote.id)).rows.find((r) => r.id === copy.id)?.risks).toEqual(result.risks);
    // Ya tiene un desglose de esta referencia: el automático no pide otro.
    expect(await autoRequestAnalysis(copy.id)).toBe(false);
    expect(await analysesOf(copy.id)).toHaveLength(1);
    // Al editar el duplicado, su desglose deja de valer como el de cualquier vídeo.
    await updateVideoChoices(ana, copy.id, { note: "Otra cosa" });
    expect((await videoView(ana, copy.id)).analysis).toMatchObject({ stale: true, staleReason: "brief" });
    expect((await videoView(ana, v.id)).analysis).toMatchObject({ stale: false });
  });

  it("duplicar es todo o nada: si algo falla a mitad, no queda ningún vídeo", async () => {
    const lote = await createBatch(ana, "A");
    const v = await batchVideo(lote.id);
    await readyReference(v.id);
    const pool = getPool();
    await pool.query(`create function prueba_sin_fotogramas() returns trigger language plpgsql as $$
      begin raise exception 'corte simulado'; end $$`);
    await pool.query("create trigger prueba_sin_fotogramas before insert on video_frames for each row execute function prueba_sin_fotogramas()");
    try {
      await expect(duplicateBatchVideo(ana, lote.id, v.id)).rejects.toThrow();
    } finally {
      await pool.query("drop trigger if exists prueba_sin_fotogramas on video_frames");
      await pool.query("drop function if exists prueba_sin_fotogramas()");
    }
    expect((await batchView(ana, lote.id)).rows.map((r) => r.id)).toEqual([v.id]);
  });

  it("quitar borra el vídeo mientras no tenga ninguna generación", async () => {
    const lote = await createBatch(ana, "A");
    const v = await batchVideo(lote.id);
    const otro = await batchVideo(lote.id);
    await getPool().query(
      "insert into generations (video_id, kind, round, status, user_id, request, count, quoted_credits) values ($1, 'frame', 1, 'failed', $2, '{}', 2, 4)",
      [otro.id, ana.id],
    );
    expect((await batchView(ana, lote.id)).rows.map((r) => [r.id, r.removable])).toEqual([
      [v.id, true],
      [otro.id, false],
    ]);
    await expect(removeBatchVideo(ana, lote.id, otro.id)).rejects.toMatchObject({ status: 409 });
    // Con un desglose en cola o en marcha, tampoco: se está pagando.
    await readyReference(v.id);
    for (const status of ["queued", "running"]) {
      await getPool().query("delete from video_analyses where video_id = $1", [v.id]);
      await getPool().query("insert into video_analyses (video_id, version, status, reference_media_id, created_by) values ($1, 1, $2, 'media-1', $3)", [
        v.id,
        status,
        ana.id,
      ]);
      await expect(removeBatchVideo(ana, lote.id, v.id)).rejects.toMatchObject({
        status: 409,
        message: "Este vídeo se está desglosando: espera a que termine para quitarlo.",
      });
    }
    await getPool().query("update video_analyses set status = 'failed' where video_id = $1", [v.id]);
    await removeBatchVideo(ana, lote.id, v.id);
    await expect(getVideoFor(ana, v.id)).rejects.toMatchObject({ status: 404 });
    expect((await batchView(ana, lote.id)).rows.map((r) => r.id)).toEqual([otro.id]);
  });

  it("solo en el lote propio y con vídeos de ese lote; por las rutas", async () => {
    const lote = await createBatch(ana, "A");
    const otroLote = await createBatch(ana, "B");
    const v = await batchVideo(lote.id);
    const suelto = await createVideo(ana, lampara.id);
    await expect(duplicateBatchVideo(ana, otroLote.id, v.id)).rejects.toMatchObject({ status: 404 });
    await expect(removeBatchVideo(ana, lote.id, suelto.id)).rejects.toMatchObject({ status: 404 });
    await expect(removeBatchVideo(dueno, lote.id, v.id)).rejects.toMatchObject({ status: 403 });
    await expect(duplicateBatchVideo(luis, lote.id, v.id)).rejects.toMatchObject({ status: 404 });

    const ctx = (videoId: number | string) => ({ params: Promise.resolve({ id: String(lote.id), videoId: String(videoId) }) });
    await as(ana);
    const dup = await duplicateRoute(new Request("http://localhost/x", { method: "POST" }), ctx(v.id));
    expect(dup.status).toBe(201);
    const { video } = await dup.json();
    expect(video).toMatchObject({ batchId: lote.id, title: "Vídeo 3" });
    expect((await removeRoute(new Request("http://localhost/x", { method: "DELETE" }), ctx(video.id))).status).toBe(204);
    expect((await removeRoute(new Request("http://localhost/x", { method: "DELETE" }), ctx("1e3"))).status).toBe(404);
  });
});

describe("valores por producto: avatar habitual", () => {
  it("el vídeo nuevo empieza con el avatar habitual; sin él, con el primer avatar; sin avatares, sin elegir", async () => {
    const segundo = (await addProductPhoto(ana, lampara.id, JPEG, "avatar")).id;
    expect(await createVideo(ana, lampara.id)).toMatchObject({ avatarMode: "elegido", avatarPhotoId: avatar });
    await updateProduct(ana, lampara.id, { defaultAvatarPhotoId: segundo });
    expect(await createVideo(ana, lampara.id)).toMatchObject({ avatarMode: "elegido", avatarPhotoId: segundo });
    await updateProduct(ana, lampara.id, { defaultAvatarMode: "sin_sustitucion" });
    expect(await createVideo(ana, lampara.id)).toMatchObject({ avatarMode: "sin_sustitucion", avatarPhotoId: null });
    // Un vídeo suelto de un producto sin fotos de avatar no se queda en «nadie» sin preguntar.
    expect(await createVideo(ana, botella.id)).toMatchObject({ avatarMode: "elegido", avatarPhotoId: null });
    // Lo que se elige en el lote manda sobre el habitual.
    const lote = await createBatch(ana, "A");
    expect(await batchVideo(lote.id)).toMatchObject({ avatarMode: "elegido", avatarPhotoId: avatar });
  });

  it("startingAvatar: la foto habitual solo si sigue siendo un avatar del producto", () => {
    expect(startingAvatar({ defaultAvatarMode: "elegido", defaultAvatarPhotoId: 7 }, [3, 7])).toEqual({ avatarMode: "elegido", avatarPhotoId: 7 });
    expect(startingAvatar({ defaultAvatarMode: "elegido", defaultAvatarPhotoId: 9 }, [3, 7])).toEqual({ avatarMode: "elegido", avatarPhotoId: 3 });
    // Tarjeta del lote sin avatares: «nadie» (Lotes v1); vídeo suelto: sin elegir.
    // Sin fotos de avatar, la tarjeta del lote empieza en «Automático».
    expect(startingAvatar({ defaultAvatarMode: "elegido", defaultAvatarPhotoId: null }, [])).toEqual({ avatarMode: "automatico", avatarPhotoId: null });
    expect(startingAvatar({ defaultAvatarMode: "elegido", defaultAvatarPhotoId: null }, [], "elegir")).toEqual({ avatarMode: "elegido", avatarPhotoId: null });
    expect(startingAvatar({ defaultAvatarMode: "nadie", defaultAvatarPhotoId: null }, [3])).toEqual({ avatarMode: "nadie", avatarPhotoId: null });
  });

  it("se comprueba: modo de la lista y foto de avatar de ese producto; quien no ve el producto, 404", async () => {
    const articulo = (await addProductPhoto(ana, lampara.id, JPEG, "articulo")).id;
    const ajeno = (await addProductPhoto(ana, botella.id, JPEG, "avatar")).id;
    for (const changes of [
      { defaultAvatarMode: "alguien" },
      { defaultAvatarPhotoId: articulo },
      { defaultAvatarPhotoId: ajeno },
      { defaultAvatarPhotoId: "1" },
      { defaultAvatarMode: "nadie", defaultAvatarPhotoId: avatar },
    ]) {
      await expect(updateProduct(ana, lampara.id, changes)).rejects.toMatchObject({ status: 400 });
    }
    // Elegir otro modo quita la foto; elegir una foto vuelve a «elegido».
    expect(await updateProduct(ana, lampara.id, { defaultAvatarPhotoId: avatar })).toMatchObject({ defaultAvatarMode: "elegido", defaultAvatarPhotoId: avatar });
    expect(await updateProduct(ana, lampara.id, { defaultAvatarMode: "nadie" })).toMatchObject({ defaultAvatarMode: "nadie", defaultAvatarPhotoId: null });
    expect(await updateProduct(ana, lampara.id, { defaultAvatarPhotoId: avatar })).toMatchObject({ defaultAvatarMode: "elegido", defaultAvatarPhotoId: avatar });
    await expect(updateProduct(luis, lampara.id, { defaultAvatarMode: "nadie" })).rejects.toMatchObject({ status: 404 });

    await as(ana);
    const ctx = { params: Promise.resolve({ id: String(lampara.id) }) };
    const ok = await patchProductRoute(json({ defaultAvatarMode: "sin_sustitucion" }, "PATCH"), ctx);
    expect(ok.status).toBe(200);
    expect((await ok.json()).product).toMatchObject({ defaultAvatarMode: "sin_sustitucion", defaultAvatarPhotoId: null });
    expect((await patchProductRoute(json({ defaultAvatarMode: 3 }, "PATCH"), ctx)).status).toBe(400);
  });
});

describe("desglose automático al subir", () => {
  it("con el interruptor encendido pide un desglose por referencia, una sola vez, con las indicaciones del lote", async () => {
    const lote = await createBatch(ana, "A");
    await setBatchProductNotes(ana, lote.id, lampara.id, "Luz cálida");
    const v = await batchVideo(lote.id);
    // Sin referencia lista, nada.
    expect(await autoRequestAnalysis(v.id)).toBe(false);
    await readyReference(v.id);
    const [first, second] = await Promise.all([autoRequestAnalysis(v.id), autoRequestAnalysis(v.id)]);
    expect([first, second].sort()).toEqual([false, true]);
    expect(await autoRequestAnalysis(v.id)).toBe(false);
    expect(await analysesOf(v.id)).toEqual([{ id: expect.any(Number), status: "queued", media: "media-1", productNotes: "Luz cálida" }]);

    // Aunque falle, no se repite solo para la misma referencia.
    await getPool().query("update video_analyses set status = 'failed' where video_id = $1", [v.id]);
    expect(await autoRequestAnalysis(v.id)).toBe(false);
    expect(await autoAnalyzePending()).toBe(0);
    // Con otra referencia, sí.
    await readyReference(v.id, "media-2");
    expect(await autoAnalyzePending()).toBe(1);
    expect((await analysesOf(v.id)).map((a) => a.media)).toEqual(["media-1", "media-2"]);
  });

  it("un «Solo gancho» con la referencia preparada para otro tramo no se desglosa solo hasta que se vuelve a subir", async () => {
    const lote = await createBatch(ana, "Ganchos");
    // La referencia (6 s) se preparó entera; el vídeo es un gancho de 4 s: hay que volver a subirla.
    const v = await batchVideo(lote.id, { kind: "solo_gancho", hookSeconds: 4 });
    await readyReference(v.id);
    expect(await autoRequestAnalysis(v.id)).toBe(false);
    expect(await autoAnalyzePending()).toBe(0);
    expect(await analysesOf(v.id)).toEqual([]);
    // Subida de nuevo (tramo de 4 s): ahora sí.
    await getPool().query("update videos set segment_duration_ms = 4000 where id = $1", [v.id]);
    expect(await autoAnalyzePending()).toBe(1);
    expect(await analysesOf(v.id)).toHaveLength(1);
  });

  it("no pide nada con el interruptor apagado, fuera de un lote o si falta algo; el seguimiento lo pide cuando ya no falta", async () => {
    const apagado = await createBatch(ana, "A", { autoAnalyze: false });
    const v = await batchVideo(apagado.id);
    await readyReference(v.id);
    const suelto = await createVideo(ana, lampara.id);
    await readyReference(suelto.id);
    expect(await autoRequestAnalysis(v.id)).toBe(false);
    expect(await autoRequestAnalysis(suelto.id)).toBe(false);

    // Falta la foto del artículo: se pide cuando llega.
    const lote = await createBatch(ana, "B");
    const sinArticulo = await addVideoToBatch(ana, lote.id, { productId: botella.id, avatarPhotoId: null, avatarMode: "nadie" });
    await readyReference(sinArticulo.id);
    // Una adaptación sin texto tampoco.
    const sinTexto = await batchVideo(lote.id, { kind: "adaptacion_concepto" });
    await readyReference(sinTexto.id);
    expect(await autoAnalyzePending()).toBe(0);
    await addProductPhoto(ana, botella.id, JPEG, "articulo");
    await updateVideoChoices(ana, sinTexto.id, { adaptation: "Idea" });
    expect(await autoAnalyzePending()).toBe(2);
    expect(await analysesOf(v.id)).toEqual([]);
    expect(await analysesOf(suelto.id)).toEqual([]);

    // Al encenderlo, el seguimiento pide los que ya estaban listos.
    await setBatchAutoAnalyze(ana, apagado.id, true);
    expect(await autoAnalyzePending()).toBe(1);
    expect(await analysesOf(v.id)).toHaveLength(1);
  });

  it("el seguimiento no se atasca con 50 vídeos a los que siempre les falta algo", async () => {
    const lote = await createBatch(ana, "A");
    // 60 vídeos de un producto sin foto de artículo, más antiguos que el que sí se puede desglosar.
    await getPool().query(
      `insert into videos (product_id, created_by, title, batch_id, avatar_mode, reference_status, reference_media_id, updated_at)
       select $1, $2, 'Sin artículo ' || n, $3, 'nadie', 'ready', 'm-' || n, now() - interval '1 day' from generate_series(1, 60) n`,
      [botella.id, ana.id, lote.id],
    );
    const v = await batchVideo(lote.id);
    await readyReference(v.id);
    expect(await autoAnalyzePending()).toBe(1);
    expect(await analysesOf(v.id)).toHaveLength(1);
  });

  it("si quien creó el vídeo está desactivado o ya no ve el producto, no se pide", async () => {
    const lote = await createBatch(ana, "A");
    const v = await batchVideo(lote.id);
    await readyReference(v.id);
    await setPersonDisabled(dueno, ana.id, true);
    expect(await autoRequestAnalysis(v.id)).toBe(false);
    await setPersonDisabled(dueno, ana.id, false);
    await setAssignments(dueno, ana.id, []);
    expect(await autoRequestAnalysis(v.id)).toBe(false);
    expect(await analysesOf(v.id)).toEqual([]);
  });

  it("el interruptor: al crear y después, solo quien creó el lote", async () => {
    expect((await createBatch(ana, "A")).autoAnalyze).toBe(true);
    const lote = await createBatch(ana, "B", { autoAnalyze: false });
    expect(lote.autoAnalyze).toBe(false);
    await expect(createBatch(ana, "C", { autoAnalyze: "sí" })).rejects.toMatchObject({ status: 400 });
    await expect(setBatchAutoAnalyze(dueno, lote.id, true)).rejects.toMatchObject({ status: 403 });
    await expect(setBatchAutoAnalyze(ana, lote.id, 1)).rejects.toMatchObject({ status: 400 });
    await as(ana);
    const ctx = { params: Promise.resolve({ id: String(lote.id) }) };
    const ok = await patchBatchRoute(json({ autoAnalyze: true }, "PATCH"), ctx);
    expect(ok.status).toBe(200);
    expect((await ok.json()).batch).toMatchObject({ autoAnalyze: true });
  });
});

async function variante(productId: number): Promise<number> {
  const { rows } = await getPool().query("insert into product_variants (product_id, name, created_by) values ($1, 'Azul', $2) returning id", [productId, ana.id]);
  return rows[0].id;
}

describe("Duplicar lote", () => {
  it("crea un borrador del dueño con los ajustes y solo reutiliza el desglose de la misma variante", async () => {
    const settings = { autoAnalyze: false, frameCount: 2, dubDialogue: true };
    const lote = await createBatch(ana, "Original", settings);
    await setBatchProductNotes(ana, lote.id, lampara.id, "Luz cálida");
    await setBatchProductClipModel(ana, lote.id, lampara.id, "hf_mult_replace_object");
    const video = await batchVideo(lote.id);
    await batchVideo(lote.id);
    await readyReference(video.id);
    const pool = getPool();
    await pool.query(`insert into video_analyses (video_id, version, status, reference_media_id, product_notes, created_by)
      values ($1, 1, 'done', 'media-1', 'Luz cálida', $2)`, [video.id, ana.id]);
    await pool.query(`insert into generations (video_id, kind, round, status, user_id, request, count, quoted_credits)
      values ($1, 'frame', 1, 'failed', $2, '{}', 2, 4)`, [video.id, ana.id]);
    const azul = await variante(lampara.id);
    const copy = await duplicateBatch(dueno, lote.id, {
      name: " Copia ", items: [null, azul].map(variantId => ({ videoId: video.id, variantId })),
    });
    expect(copy).toMatchObject({ ...settings, name: "Copia", status: "borrador", createdBy: dueno.id });
    expect(copy.id).not.toBe(lote.id);
    expect((await pool.query("select notes, clip_model from batch_products where batch_id = $1", [copy.id])).rows)
      .toEqual([{ notes: "Luz cálida", clip_model: "hf_mult_replace_object" }]);
    const { rows } = await pool.query("select id, variant_id, skip_auto_analysis, reference_media_id from videos where batch_id = $1 order by id", [copy.id]);
    expect(rows).toHaveLength(2);
    expect(rows[0].variant_id).toBeNull();
    expect(rows[1]).toMatchObject({ variant_id: azul, skip_auto_analysis: false, reference_media_id: "media-1" });
    expect(await analysesOf(rows[0].id)).toHaveLength(1);
    expect(await analysesOf(rows[1].id)).toEqual([]);
    expect((await pool.query("select video_id from generations")).rows).toEqual([{ video_id: video.id }]);
  });

  it("rechaza lotes ajenos, vídeos externos y variantes de otro producto sin dejar copias parciales", async () => {
    const lote = await createBatch(ana, "Original");
    const video = await batchVideo(lote.id);
    const otro = await batchVideo((await createBatch(ana, "Otro")).id);
    const item = { videoId: video.id, variantId: null };
    await expect(duplicateBatch(luis, lote.id, { name: "Copia", items: [item] })).rejects.toMatchObject({ status: 404 });
    await expect(duplicateBatch(ana, lote.id, { name: "Copia", items: [{ ...item, videoId: otro.id }] })).rejects.toMatchObject({ status: 404 });
    const variantId = await variante(botella.id);
    await expect(duplicateBatch(ana, lote.id, { name: "Copia", items: [item, { ...item, variantId }] })).rejects.toMatchObject({ status: 400 });
    expect((await getPool().query("select id from batches where name = 'Copia'")).rows).toEqual([]);
  });
});

describe("Duplicar lote en Nuevo lote", () => {
  it("reconstruye grupos y tarjetas editables sin crear vídeos ni lotes", async () => {
    const lote = await createBatch(ana, "Prueba", { frameCount: 3, autoAnalyze: false, dubDialogue: true });
    await setBatchProductNotes(ana, lote.id, lampara.id, "Luz cálida");
    await setBatchProductClipModel(ana, lote.id, lampara.id, "hf_mult_replace_object");
    const environmentPhotoId = (await addProductPhoto(ana, lampara.id, JPEG, "entorno")).id;
    const video = await batchVideo(lote.id, { note: "Sin manos", kind: "solo_gancho", hookSeconds: 5,
      environmentPhotoId, frameCount: 2, clipResolution: "720p", editMainText: "Hola", editCtaText: "Más", dubDialogue: true });
    await readyReference(video.id);
    await getPool().query("update videos set reference_storage_key = 'original.mp4' where id = $1", [video.id]);
    await batchVideo(lote.id, { kind: "desde_cero", source: { type: "scratch" }, adaptation: "Una idea" });
    await batchVideo(lote.id, { productId: botella.id, avatarPhotoId: null, avatarMode: "nadie" });
    await expect(batchDraftFor(luis, lote.id)).rejects.toMatchObject({ status: 404 });
    const draft = await batchDraftFor(dueno, lote.id);
    expect(draft).toMatchObject({ batchId: null, name: "Prueba · copia", autoAnalyze: false, frameCount: 3, dubDialogue: true });
    expect(draft.groups).toHaveLength(2);
    expect(draft.groups[0]).toMatchObject({ productId: lampara.id, notes: "Luz cálida", clipModel: "hf_mult_replace_object" });
    const [first, second] = draft.groups[0].rows;
    expect(first).toMatchObject({ source: { type: "video", videoId: video.id, playable: true }, avatar, note: "Sin manos",
      kind: "solo_gancho", hookSeconds: 5, environmentPhotoId, frameCount: 2, clipResolution: "720p", editMainText: "Hola", editCtaText: "Más", dubDialogue: true });
    expect(second).toMatchObject({ source: { type: "scratch" }, adaptation: "Una idea" });
    expect(first.key).not.toBe(second.key);
    expect(draft.groups[1].rows[0]).toMatchObject({ source: { type: "missing" }, avatar: "nadie" });
    expect((await getPool().query("select id from batches")).rowCount).toBe(1);
    expect((await getPool().query("select id from videos")).rowCount).toBe(3);
  });

  it("reutiliza la referencia con otra variante sin heredar el desglose", async () => {
    const lote = await createBatch(ana, "Original");
    const video = await batchVideo(lote.id);
    await readyReference(video.id);
    await getPool().query(`insert into video_analyses (video_id, version, status, reference_media_id, created_by)
      values ($1, 1, 'done', 'media-1', $2)`, [video.id, ana.id]);
    const variantId = await variante(lampara.id);
    const copy = await createBatch(ana, "Copia");
    const target = await batchVideo(copy.id, { regenerateFrom: video.id, variantId, note: "Nuevo texto" });
    expect(target).toMatchObject({ referenceMediaId: "media-1", variantId, note: "Nuevo texto", referenceStatus: "ready" });
    expect((await getPool().query("select id from video_analyses where video_id = $1", [target.id])).rowCount).toBe(0);
  });
});
