import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { and, eq, ne } from "drizzle-orm";
import { getDb, getPool, schema } from "@/db/client";
import { resolveVideoClipModel } from "@/lib/clip-models";
import { stopWorker } from "@/jobs/boss";
import { addProductPhoto } from "@/server/photos";
import { createVariant } from "@/server/variants";
import { createVideo, getVideoFor, type Video } from "@/server/videos/videos";
import { addVideoToBatch, createBatch, setBatchProductClipModel } from "@/server/videos/batches";
import { adaptationSource, adaptationSha256, createAdaptationVideo, getAdaptationSnapshot, listAdaptationVideos, operacionDeAdaptacion, resolveAdaptationProductPhotos } from "@/server/videos/adaptacion-cuentas";
import { makeProduct, makeUser } from "./helpers/fixtures";
import { truncateAll } from "./helpers/global-setup";
import { createFakeHiggsfield } from "./helpers/fake-higgsfield";
import { fakeMessages } from "./helpers/fake-llm";

const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(60, 1)]);

beforeEach(truncateAll);
afterAll(stopWorker);

async function fixture() {
  const user = await makeUser("dueno");
  const origin = await makeProduct(user, { name: "Origen", summary: "Almohada para viajar" });
  const target = await makeProduct(user, { name: "Destino", summary: "Cepillo para peinar toda la melena", language: "it", countries: ["IT"] });
  const article = await addProductPhoto(user, target.id, JPEG, "articulo");
  const packaging = await addProductPhoto(user, target.id, JPEG, "embalaje");
  const fake = createFakeHiggsfield();
  const llm = fakeMessages([]);
  return { user, origin, target, article, packaging, fake, llm };
}

async function approvedSource(user: Awaited<ReturnType<typeof makeUser>>, productId: number, scene: string, extra = false): Promise<Video> {
  const video = await createVideo(user, productId, { avatarMode: "nadie", clipModel: "seedance_2_5" });
  const db = getDb();
  const [analysis] = await db.insert(schema.videoAnalyses).values({ videoId: video.id, createdBy: user.id, version: 1, status: "done", referenceMediaId: `media-${video.id}`, result: { mecanica: { atencion: "1,2,3" }, places: [{ startS: 0, endS: 6, place: scene, action: "Destapar" }] } }).returning();
  void analysis;
  const result = async (kind: string, prompt: string, round = 1) => {
    const [gen] = await db.insert(schema.generations).values({ videoId: video.id, userId: user.id, kind, round, status: "done", request: { model: "seedance_2_5", prompt, duration: 6, resolution: "480p" }, count: 1, quotedCredits: 0 }).returning();
    const [r] = await db.insert(schema.generationResults).values({ generationId: gen.id, index: 0, jobId: `job-${gen.id}`, ok: true, url: `https://example.com/${gen.id}.mp4` }).returning();
    return r.id;
  };
  const frame = await result("frame", `Escena inicial ${scene}, producto completamente cubierto`);
  const clip = await result("clip", `1,2,3 en ${scene}: frase completa y revelado`);
  const second = extra ? await result("clip:1", `Demostración real en ${scene}`) : null;
  // Una alternativa no elegida: no debe convertirse en un tramo más.
  await result("clip", "ALTERNATIVA NO ELEGIDA", 2);
  const [updated] = await db.update(schema.videos).set({ referenceStatus: "ready", referenceMediaId: `media-${video.id}`, referenceStorageKey: `referencias/${video.id}.mp4`, segmentDurationMs: 6000, approvedFrameResultId: frame, approvedClipResultId: clip, tramoApprovals: second ? { "clip:1": second, "clip:2": clip } : {} }).where(eq(schema.videos.id, video.id)).returning();
  return updated;
}

describe("adaptar entre cuentas: procedencia aprobada sin gasto", () => {
  it("1: resuelve tres tramos en orden, incluida reutilización, sin alternativas", async () => {
    const f = await fixture();
    const video = await approvedSource(f.user, f.origin.id, "salón con tres chicas", true);
    const source = await adaptationSource(f.user, video.id);
    expect(source.tramos.map((t) => t.kind)).toEqual(["clip", "clip:1", "clip:2"]);
    expect(source.tramos[2].resultId).toBe(source.tramos[0].resultId);
    expect(source.tramos[2].reused).toBe(true);
    expect(source.tramos.map((t) => t.prompt).join(" ")).not.toContain("ALTERNATIVA");
    expect(f.fake.calls).toEqual([]);
    expect(f.llm.calls).toEqual([]);
  });

  it("un vídeo de lote sin aprobación usa los clips del último montaje terminado", async () => {
    const f = await fixture();
    const video = await approvedSource(f.user, f.origin.id, "lote", true);
    const original = await adaptationSource(f.user, video.id);
    const db = getDb();
    await db.update(schema.videos).set({ approvedClipResultId: null, tramoApprovals: {}, editStatus: "hecho" }).where(eq(schema.videos.id, video.id));
    const spec = { clips: original.tramos.slice(0, 2).map((t, index) => ({ role: index === 0 ? "hook" : "body", jobId: t.clip.jobId })) };
    await db.insert(schema.editRuns).values({ videoId: video.id, requestedBy: f.user.id, status: "done", spec });
    await db.insert(schema.editRuns).values({ videoId: video.id, requestedBy: f.user.id, status: "failed", spec: { clips: [] } });
    const source = await adaptationSource(f.user, video.id);
    expect(source.tramos.map((t) => t.resultId)).toEqual(original.tramos.slice(0, 2).map((t) => t.resultId));
    expect(source.tramos[0].prompt).not.toContain("ALTERNATIVA");
    expect((await listAdaptationVideos(f.user)).map((v) => v.id)).toContain(video.id);
  });

  it("un resultado aprobado de Topaz remonta al prompt, modelo y parámetros originales", async () => {
    const f = await fixture();
    const video = await approvedSource(f.user, f.origin.id, "Topaz");
    const original = (await adaptationSource(f.user, video.id)).tramos[0];
    const db = getDb();
    const [gen] = await db.insert(schema.generations).values({ videoId: video.id, userId: f.user.id, kind: "upscale", round: 1, status: "done", request: { model: "topaz", medias: [{ value: original.clip.jobId }] }, count: 1, quotedCredits: 0 }).returning();
    const [result] = await db.insert(schema.generationResults).values({ generationId: gen.id, index: 0, jobId: "topaz-job", ok: true }).returning();
    await db.update(schema.videos).set({ approvedClipResultId: result.id }).where(eq(schema.videos.id, video.id));
    const source = await adaptationSource(f.user, video.id);
    expect(source.tramos[0]).toMatchObject({ prompt: original.prompt, model: original.model, params: original.params, clip: original.clip, topaz: { id: result.id } });
  });

  it("nunca usa un clip rechazado, ni aprobado ni presente en el montaje", async () => {
    const f = await fixture();
    const video = await approvedSource(f.user, f.origin.id, "rechazado");
    const db = getDb();
    const original = (await adaptationSource(f.user, video.id)).tramos[0];
    await db.update(schema.generations).set({ rejectReason: "No usar" }).where(and(eq(schema.generations.videoId, video.id), ne(schema.generations.kind, "frame")));
    await db.insert(schema.editRuns).values({ videoId: video.id, requestedBy: f.user.id, status: "done", spec: { clips: [{ role: "clip", jobId: original.clip.jobId }] } });
    await db.update(schema.videos).set({ editStatus: "hecho" }).where(eq(schema.videos.id, video.id));
    await expect(adaptationSource(f.user, video.id)).rejects.toMatchObject({ status: 409 });
    expect(await listAdaptationVideos(f.user)).toEqual([]);
    await db.update(schema.generations).set({ rejectReason: null }).where(eq(schema.generations.id, original.generationId));
    expect((await adaptationSource(f.user, video.id)).tramos[0].resultId).toBe(original.resultId);
  });

  it("2: dos orígenes con el mismo gancho conservan sus escenas y prompts exactos", async () => {
    const f = await fixture();
    const a = await approvedSource(f.user, f.origin.id, "salón con tres chicas");
    const b = await approvedSource(f.user, f.origin.id, "tienda con cuatro empleados");
    const sa = await adaptationSource(f.user, a.id);
    const sb = await adaptationSource(f.user, b.id);
    expect(sa.tramos[0].prompt).toBe("1,2,3 en salón con tres chicas: frase completa y revelado");
    expect(sb.tramos[0].prompt).toBe("1,2,3 en tienda con cuatro empleados: frase completa y revelado");
    expect(sa.tramos[0].promptSha256).not.toBe(sb.tramos[0].promptSha256);
  });

  it("3: fija artículo y embalaje rosa por sus fotos, sin recolorear otra variante", async () => {
    const f = await fixture();
    const pinkArticle = await addProductPhoto(f.user, f.target.id, JPEG, "articulo");
    const pinkBox = await addProductPhoto(f.user, f.target.id, JPEG, "embalaje");
    const pink = await createVariant(f.user, f.target.id, { name: "Rosa", articlePhotoIds: [pinkArticle.id], packagingPhotoId: pinkBox.id });
    const photos = await resolveAdaptationProductPhotos(f.user, f.target.id, pink.id);
    expect(photos.articlePhotoIds).toEqual([pinkArticle.id]);
    expect(photos.packagingPhotoId).toBe(pinkBox.id);
    expect(photos.photos.map((p) => p.id)).not.toContain(f.article.id);
    expect(operacionDeAdaptacion({ productId: f.target.id, variantId: null }, { productId: f.target.id, variantId: pink.id })).toBe("otra_variante");
  });

  it("7 y 15: crea destino con controles nuevos, procedencia inmutable y origen intacto", async () => {
    const f = await fixture();
    const video = await approvedSource(f.user, f.origin.id, "salón", true);
    const before = await getVideoFor(f.user, video.id);
    const batch = await createBatch(f.user, "Adaptaciones");
    const adapted = await createAdaptationVideo(f.user, batch.id, { sourceVideoId: video.id, productId: f.target.id, avatarMode: "nadie", avatarPhotoId: null, clipModel: "wan3_0_prime", note: "Peinar toda la melena en italiano", bodyClipIds: [], songId: null });
    expect(adapted).toMatchObject({ productId: f.target.id, kind: "adaptacion_concepto", clipModel: "wan3_0_prime", note: "Peinar toda la melena en italiano", bodyClipIds: [], songId: null, approvedFrameResultId: null, approvedClipResultId: null });
    expect(adapted.adaptedFrom).toMatchObject({ sourceVideoId: video.id, sourceProductId: f.origin.id, operation: "otro_producto" });
    expect((await getAdaptationSnapshot(adapted.id))?.tramos).toHaveLength(3);
    expect(await getVideoFor(f.user, video.id)).toEqual(before);
    expect((await getDb().select().from(schema.videoAnalyses).where(eq(schema.videoAnalyses.videoId, adapted.id)))).toHaveLength(0);
    await expect(getPool().query("update video_adaptation_sources set snapshot = '{}' where video_id = $1", [adapted.id])).rejects.toThrow(/inmutable/);
    await expect(getPool().query("update videos set adapted_from = null where id = $1", [adapted.id])).rejects.toThrow(/inmutable/);
    expect(f.fake.calls).toEqual([]);
    expect(f.llm.calls).toEqual([]);
  });

  it("modelo expreso del grupo prevalece sobre el valor implícito; tarjeta propia prevalece sobre grupo", async () => {
    const f = await fixture();
    const video = await approvedSource(f.user, f.origin.id, "salón");
    const before = await getVideoFor(f.user, video.id);
    const batch = await createBatch(f.user, "Modelo expreso");
    const automatic = await createAdaptationVideo(f.user, batch.id, { sourceVideoId: video.id, productId: f.target.id, avatarMode: "nadie", avatarPhotoId: null });
    expect(automatic.clipModel).toBeNull();
    await setBatchProductClipModel(f.user, batch.id, f.target.id, "wan3_0_prime");
    expect((await getVideoFor(f.user, automatic.id)).clipModel).toBe("wan3_0_prime");
    const own = await createAdaptationVideo(f.user, batch.id, { sourceVideoId: video.id, productId: f.target.id, avatarMode: "nadie", avatarPhotoId: null, clipModel: "seedance_2_5" });
    expect(own.clipModel).toBe("seedance_2_5");
    const inherited = await createAdaptationVideo(f.user, batch.id, { sourceVideoId: video.id, productId: f.target.id, avatarMode: "nadie", avatarPhotoId: null });
    expect(inherited.clipModel).toBe("wan3_0_prime");
    expect(await getVideoFor(f.user, video.id)).toEqual(before);
    expect(f.fake.calls).toEqual([]);
  });

  it("congela la selección y rechaza un origen aprobado que cambió desde el selector", async () => {
    const f = await fixture();
    const video = await approvedSource(f.user, f.origin.id, "salón", true);
    const selected = await adaptationSource(f.user, video.id);
    expect((await adaptationSource(f.user, video.id)).snapshotSha256).toBe(selected.snapshotSha256);
    const batch = await createBatch(f.user, "Selección");
    await expect(addVideoToBatch(f.user, batch.id, { adaptFrom: video.id, adaptationTramos: ["clip:1"], clipModel: "hf_mult_motion_control", productId: f.target.id, avatarMode: "nadie", avatarPhotoId: null })).rejects.toMatchObject({ status: 409, message: expect.stringContaining("Muse Video 2.0") });
    const adapted = await addVideoToBatch(f.user, batch.id, { adaptFrom: video.id, adaptationTramos: ["clip:1"], adaptationSnapshotSha256: selected.snapshotSha256, productId: f.target.id, avatarMode: "nadie", avatarPhotoId: null });
    expect((await getAdaptationSnapshot(adapted.id))?.tramos.map((t) => t.kind)).toEqual(["clip:1"]);
    expect(adapted.clipModel).toBeNull();
    expect(resolveVideoClipModel(adapted)).toBe("muse_video_2_0");
    expect((await adaptationSource(f.user, video.id)).snapshotSha256).toBe(selected.snapshotSha256);
    await getDb().update(schema.videos).set({ note: "Nueva corrección" }).where(eq(schema.videos.id, video.id));
    await expect(addVideoToBatch(f.user, batch.id, { adaptFrom: video.id, adaptationSnapshotSha256: selected.snapshotSha256, productId: f.target.id, avatarMode: "nadie", avatarPhotoId: null })).rejects.toMatchObject({ status: 409 });
  });

  it("solo la tarjeta pide idea_nueva; otros cambios se deciden por ids, no por nombre", () => {
    expect(operacionDeAdaptacion({ productId: 1, variantId: 2 }, { productId: 1, variantId: 2 })).toBe("misma_cuenta_otro_mercado");
    expect(operacionDeAdaptacion({ productId: 1 }, { productId: 2 })).toBe("otro_producto");
    expect(operacionDeAdaptacion({ productId: 1 }, { productId: 2, operation: "idea_nueva" })).toBe("idea_nueva");
    expect(adaptationSha256({ b: 2, a: 1 })).toBe(adaptationSha256({ a: 1, b: 2 }));
  });
});

// Casos 10 y 11 ejercen el ejecutor compartido, también usado por adaptaciones:
// tests/generations.test.ts: «si el seguimiento da el envío por perdido mientras está en marcha…»
// añade sweep + segundo submit y exige los mismos jobs con una sola llamada.
// tests/flujo-automatico.test.ts: «el clip pedido a mano continúa con Topaz y montaje…»
// añade que las generaciones de frame permanecen intactas.
// Casos 12 y 14 además se ejercen en tests/montaje.test.ts con el montador Python simulado:
// render ok/autocomprobación negativa o ausente => failed, sin edit; Mac sin referencia => failed.

describe("adaptaciones: edición sin éxitos ficticios", () => {
  it("14: una composición inaccesible falla sin reemplazarla por una escena genérica", async () => {
    const f = await fixture();
    const source = await approvedSource(f.user, f.origin.id, "cocina original");
    const batch = await createBatch(f.user, "Referencia inaccesible");
    const target = await createAdaptationVideo(f.user, batch.id, { sourceVideoId: source.id, productId: f.target.id, avatarPhotoId: null, avatarMode: "nadie" });
    const { readAdaptationComposition } = await import("@/server/videos/adaptation-context");
    let fetched = 0;
    const unavailable: typeof fetch = async () => { fetched++; return new Response(null, { status: 404 }); };
    await expect(readAdaptationComposition(target, unavailable)).rejects.toMatchObject({ status: 409, message: expect.stringContaining("no se sustituye") });
    expect(fetched).toBe(1);
    expect(f.fake.calls).toEqual([]);
  });

  it("7: conservar canción recupera su id, aunque haya otra más reciente; elección explícita manda", async () => {
    const f = await fixture();
    const source = await approvedSource(f.user, f.origin.id, "salón");
    const song = async (title: string) => (await getDb().insert(schema.songs).values({ title, durationMs: 10000, sha256: title, mime: "audio/mpeg", size: 4, data: Buffer.from("fake"), createdBy: f.user.id }).returning())[0];
    const original = await song("Canción exacta del origen");
    const recent = await song("Canción nueva de la biblioteca");
    await getDb().update(schema.videos).set({ songId: original.id, audioMode: "cancion" }).where(eq(schema.videos.id, source.id));
    const batch = await createBatch(f.user, "Música");
    const base = { sourceVideoId: source.id, productId: f.target.id, avatarPhotoId: null, avatarMode: "nadie", preserveSourceSong: true } as const;
    expect((await createAdaptationVideo(f.user, batch.id, { ...base, songId: null })).songId).toBe(original.id);
    expect((await createAdaptationVideo(f.user, batch.id, { ...base, songId: recent.id })).songId).toBe(recent.id);
  });

  it("12: el informe negativo o ausente bloquea guardar una versión terminada", async () => {
    const { requireSuccessfulEditCheck } = await import("@/server/videos/edits");
    for (const check of [null, undefined, {}, { ok: false }, { ok: "true" }]) {
      expect(() => requireSuccessfulEditCheck(check)).toThrow("no se puede dar por hecho");
    }
    expect(() => requireSuccessfulEditCheck({ ok: true, avisos: [] })).not.toThrow();
  });

  it("13: quitar un clip se rechaza antes de guardar «aplicado», incluso junto a otra orden", async () => {
    const { assertSupportedEditChange } = await import("@/server/videos/cambio-montaje");
    expect(() => assertSupportedEditChange("quita el segundo clip y conserva todo lo demás")).toThrow("No se ha aplicado");
    expect(() => assertSupportedEditChange("elimina el clip 2 y cambia el texto por Berlin")).toThrow("No se ha aplicado");
    expect(() => assertSupportedEditChange("El primer rótulo debe decir Berlin")).not.toThrow();
  });

  it("7: el idioma y los rótulos salen del destino; marca origen bloqueada también en edición", async () => {
    const { checkAdaptedEditTexts, editTextsFor } = await import("@/server/videos/edits");
    const source = { name: "EisWerk", instagramAccount: "eiswerk_de", facebookAccount: null };
    const target = { name: "HaarZauber", instagramAccount: "haarzauber_it", facebookAccount: null };
    expect(() => checkAdaptedEditTexts(["Kommentiere EisWerk!"], source, target)).toThrow("del origen");
    expect(() => checkAdaptedEditTexts(["@eiswerk_de"], source, target)).toThrow("del origen");
    const texts = editTextsFor({ editMainText: null, editCtaText: null, note: null }, { name: target.name, language: "it" }, null);
    expect(texts.cta).toContain("Commenta");
    expect(texts.cta).toContain(target.name);
    expect(() => checkAdaptedEditTexts([texts.main, texts.cta, "Scopri Lidl"], source, target)).not.toThrow();
    expect(() => checkAdaptedEditTexts(["EisWerk"], source, source)).not.toThrow();
  });
});


describe("adaptación: cuerpos de destino", () => {
  it("7: automático usa cuerpos del destino y la elección manual manda", async () => {
    const f = await fixture();
    const video = await approvedSource(f.user, f.origin.id, "salón");
    const body = async (productId: number, name: string) => {
      const [clip] = await getDb().insert(schema.libraryClips).values({ userId: f.user.id, jobId: `body-${name}`, videoUrl: `https://example.com/${name}.mp4`, createdAtHf: new Date() }).returning();
      const [item] = await getDb().insert(schema.productBodies).values({ productId, libraryClipId: clip.id, label: name, createdBy: f.user.id }).returning();
      return item.id;
    };
    const originBody = await body(f.origin.id, "origen");
    const targetBody = await body(f.target.id, "destino");
    const manualBody = await body(f.target.id, "manual");
    await getDb().update(schema.videos).set({ bodyClipIds: [originBody] }).where(eq(schema.videos.id, video.id));
    const batch = await createBatch(f.user, "Cuerpos");
    const automatic = await createAdaptationVideo(f.user, batch.id, { sourceVideoId: video.id, productId: f.target.id, avatarPhotoId: null, avatarMode: "nadie", bodyClipIds: [] });
    expect(automatic.bodyClipIds).toEqual([targetBody, manualBody]);
    expect(automatic.bodyClipIds).not.toContain(originBody);
    const manual = await createAdaptationVideo(f.user, batch.id, { sourceVideoId: video.id, productId: f.target.id, avatarPhotoId: null, avatarMode: "nadie", bodyClipIds: [manualBody] });
    expect(manual.bodyClipIds).toEqual([manualBody]);
    await expect(createAdaptationVideo(f.user, batch.id, { sourceVideoId: video.id, productId: f.target.id, avatarPhotoId: null, avatarMode: "nadie", bodyClipIds: [originBody] })).rejects.toMatchObject({ status: 400 });
  });
});


describe("selección de planos del montaje (Postgres)", () => {
  it("congela rangos en la inserción, usa la referencia recortada y no crea generaciones al seleccionar", async () => {
    const f = await fixture();
    const source = await approvedSource(f.user, f.origin.id, "tres planos en un solo clip");
    const media = await import("@/server/media/ffmpeg");
    const references = await import("@/server/videos/adaptation-reference");
    const cuts = vi.spyOn(media, "detectCuts").mockResolvedValue([2000, 4000]);
    try {
      const [edit] = await getDb().insert(schema.edits).values({ videoId: source.id, version: 1, size: 5, data: Buffer.from("video"), durationMs: 6000 }).returning();
      const before = await getDb().select().from(schema.generations);
      const full = await references.adaptationShotSource(f.user, source.id);
      expect(full.tramos).toHaveLength(1);
      expect(full.shots).toHaveLength(3);
      expect(full.sourceEdit?.id).toBe(edit.id);
      const selected = await references.adaptationShotSource(f.user, source.id, ["shot:2", "shot:0"]);
      expect(selected.shots?.map((shot) => shot.startMs)).toEqual([0, 4000]);
      expect(selected.snapshotSha256).not.toBe(full.snapshotSha256);
      expect(await getDb().select().from(schema.generations)).toEqual(before);
      expect(f.fake.calls).toEqual([]);
      await expect(references.adaptationShotSource(f.user, source.id, [])).rejects.toMatchObject({ status: 400 });
      const prepare = vi.spyOn(references, "prepareAdaptationReference").mockResolvedValue({
        durationMs: 4000, cutsMs: [2000], width: 64, height: 64,
        frames: [{ timeMs: 0, jpeg: JPEG }], audio: Buffer.from("audio"),
        mediaId: "selected-media", storageKey: "adaptaciones/test/selected.mp4",
      });
      const batch = await createBatch(f.user, "Planos", { autoAnalyze: false });
      const target = await addVideoToBatch(f.user, batch.id, { productId: f.target.id, avatarMode: "nadie", avatarPhotoId: null,
        adaptFrom: source.id, adaptationShots: ["shot:2", "shot:0"], adaptationSnapshotSha256: full.snapshotSha256 });
      expect(prepare).toHaveBeenCalledOnce();
      expect(target).toMatchObject({ segmentDurationMs: 4000, cutsMs: [2000], referenceMediaId: "selected-media", referenceStorageKey: "adaptaciones/test/selected.mp4", bodyClipIds: [] });
      expect(target.adaptedFrom?.shots).toEqual(selected.shots);
      const saved = await getAdaptationSnapshot(target.id);
      expect(saved?.shots).toEqual(selected.shots);
      expect(saved?.sourceEdit?.id).toBe(edit.id);
      const [audio] = await getDb().select().from(schema.videoReferenceAudio).where(eq(schema.videoReferenceAudio.videoId, target.id));
      expect(audio.durationMs).toBe(4000);
      expect(audio.data).toEqual(Buffer.from("audio"));
      await expect(getDb().update(schema.videoAdaptationSources).set({ snapshot: { ...saved!, shots: full.shots } }).where(eq(schema.videoAdaptationSources.videoId, target.id))).rejects.toThrow();
      // Otra versión invalida la selección abierta, antes de preparar o crear otro destino.
      await getDb().insert(schema.edits).values({ videoId: source.id, version: 2, size: 5, data: Buffer.from("video"), durationMs: 6000 });
      await expect(addVideoToBatch(f.user, batch.id, { productId: f.target.id, avatarMode: "nadie", avatarPhotoId: null,
        adaptFrom: source.id, adaptationShots: ["shot:0"], adaptationSnapshotSha256: full.snapshotSha256 })).rejects.toMatchObject({ status: 409 });
      expect(prepare).toHaveBeenCalledOnce();
    } finally {
      cuts.mockRestore();
      vi.restoreAllMocks();
    }
  });
});
