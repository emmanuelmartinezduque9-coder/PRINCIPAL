import { replica335Analysis } from "./helpers/replica-335";
import * as ffmpeg329 from "@/server/media/ffmpeg";
import * as opening329 from "@/server/videos/correction-opening";
import { currentSpec } from "@/server/videos/edits";
import * as pinterest329 from "@/server/videos/pinterest";
import { replica329Analysis } from "./helpers/replica-329";
import { productPhysicsPrompt } from "@/server/videos/product-physics";
import { spawnSync } from "node:child_process";
import { NO_FLOATING_LOGOS } from "@/server/videos/localization";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { HiggsfieldAuthError, HiggsfieldNotConnectedError, HiggsfieldUnavailableError } from "@/connectors/higgsfield";
import { createFakeHiggsfield, SAMPLE_VIDEO_URL, type FakeHiggsfield } from "@/connectors/higgsfield/fake";
import { LocalStore, setObjectStoreForTests } from "@/lib/object-store";
import { getPool } from "@/db/client";
import { stopWorker } from "@/jobs/boss";
import "@/jobs/video-jobs";
import { createGateway } from "@/llm/gateway";
import { login, resetLoginAttempts, type AuthUser } from "@/server/auth";
import { addProductPhoto } from "@/server/photos";
import type { Product } from "@/server/products";
import { seedRules } from "@/server/rules";
import { releaseSpend, reserveSpend, settleInterruptedSpend, settleSpend, spendSummary } from "@/server/spend";
import { analysisStepKey, requestAnalysis, runAnalysis, type Analysis } from "@/server/videos/analysis";
import {
  buildClipRequest,
  CLIP_MODEL,
  CLIP_TOO_BIG,
  CLIP_TOO_SLOW,
  guardedClipStreamForTests,
  openClipStream,
  CLIP_RESOLUTIONS,
  clipDownload,
  clipDurationSeconds,
  DEFAULT_CLIP_RESOLUTION,
  NO_SOURCE_TEXT,
  seedanceSound,
  WAN_NEW_LOOK,
  wanPrompt,
} from "@/server/videos/clip";
import { videoCosts } from "@/server/videos/costs";
import {
  approveResult,
  finalizeGeneration,
  quoteGeneration,
  NO_CREDITS,
  registerRequestBuilder,
  rejectRound,
  requestGeneration,
  submitGeneration,
  type GenDeps,
} from "@/server/videos/generations";
import { createVideo, getVideoFor, latestDoneAnalysis, updateVideoChoices, videoView, type Video } from "@/server/videos/videos";
import { CLIP_MODEL_CHOICES, CLIP_MODEL_OPTIONS, DEFAULT_CLIP_MODEL_CHOICE, resolveClipModel, sourceProblem, wanDurationSeconds } from "@/lib/clip-models";
import { videoParams } from "@/connectors/higgsfield/adapter";
import type { HfVideoRequest } from "@/connectors/higgsfield";
import { POST as presupuestoRoute } from "@/app/api/videos/[videoId]/clip/presupuesto/route";
import { POST as generarRoute } from "@/app/api/videos/[videoId]/clip/generar/route";
import { POST as aprobarRoute } from "@/app/api/videos/[videoId]/clip/aprobar/route";
import { POST as rechazarRoute } from "@/app/api/videos/[videoId]/clip/rechazar/route";
import { GET as descargarRoute } from "@/app/api/videos/[videoId]/clip/descargar/route";
import { PUT as putVideo } from "@/app/api/videos/[videoId]/route";
import { fakeMessages } from "./helpers/fake-llm";
import { makeProduct, makeUser, TEST_PASSWORD } from "./helpers/fixtures";
import { truncateAll } from "./helpers/global-setup";

// La referencia guardada se mira para tapar sus rótulos antes de subirla (`referencia-sin-rotulos.ts`): aquí sin rótulos.
vi.mock("@/llm/gateway", async (original) => {
  const real = await original<typeof import("@/llm/gateway")>();
  return { ...real, getGateway: () => ({ call: (request: { stepKey: string }) => request.stepKey.endsWith(":rotulos-referencia") ? Promise.resolve({ data: { rotulos: [] } }) : real.getGateway().call(request as never) }) };
});


const cookie = vi.hoisted(() => ({ value: undefined as string | undefined }));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (name === "pr_sesion" && cookie.value ? { name, value: cookie.value } : undefined),
  }),
}));

/**
 * Clip con Higgsfield simulado. La imagen inicial se genera con un constructor de prueba (la de
 * verdad es de la Tarea 9) para tener una imagen aprobada de verdad. Las descargas de resultados
 * van por un `fetch` falso que devuelve un JPEG o un MP4 hechos con ffmpeg.
 */

/** Como en las capturas reales: los resultados se sirven desde CloudFront. */
const CDN = "https://d8j0ntlcm91z4.cloudfront.net";

const PROMPT =
  "@Video1 gives only the camera movement, the rhythm and the action. @Image1 is the first frame. " +
  "The woman is @Image2. The bottle is @Image3.";

let dir: string;
let red: Buffer;
let green: Buffer;
let mp4: Buffer;
let fake: FakeHiggsfield;
let deps: GenDeps;

let dueno: AuthUser;
let ana: AuthUser;
let luis: AuthUser;
let producto: Product;
let v: Video;

function ffmpeg(args: string[]): void {
  const made = spawnSync("ffmpeg", ["-v", "error", "-y", ...args]);
  if (made.status !== 0) throw new Error(made.stderr.toString());
}

beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "prueba-clip-"));
  const file = (name: string) => path.join(dir, name);
  ffmpeg(["-f", "lavfi", "-i", "color=c=red:s=720x1280", "-frames:v", "1", file("rojo.jpg")]);
  ffmpeg(["-f", "lavfi", "-i", "color=c=green:s=720x1280", "-frames:v", "1", file("verde.jpg")]);
  ffmpeg(["-f", "lavfi", "-i", "color=c=blue:s=360x640:r=30:d=1", "-c:v", "libx264", "-pix_fmt", "yuv420p", file("clip.mp4")]);
  red = fs.readFileSync(file("rojo.jpg"));
  green = fs.readFileSync(file("verde.jpg"));
  mp4 = fs.readFileSync(file("clip.mp4"));

  registerRequestBuilder("frame", async () => ({
    request: { model: "nano_banana_pro", prompt: "Image 1 is the composition.", aspectRatio: "9:16", resolution: "2k", medias: [] },
    count: 2,
  }));
});

afterAll(async () => {
  fs.rmSync(dir, { recursive: true, force: true });
  delete process.env.PRINCIPAL_HIGGSFIELD_FAKE;
  await stopWorker();
});

beforeEach(async () => {
  registerRequestBuilder("clip", buildClipRequest);
  await truncateAll();
  resetLoginAttempts();
  delete process.env.PRINCIPAL_AUTH;
  delete process.env.PRINCIPAL_HIGGSFIELD_FAKE;
  cookie.value = undefined;
  fake = createFakeHiggsfield();
  const fakeFetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    const bytes = url.endsWith(".mp4") || url.startsWith("data:video/") ? mp4 : red;
    return new Response(new Uint8Array(bytes), { status: 200 });
  }) as typeof fetch;
  deps = { higgsfield: fake.port, fetch: fakeFetch };
  dueno = await makeUser("dueno");
  ana = await makeUser("colaborador");
  luis = await makeUser("colaborador");
  producto = await makeProduct(ana, { name: "BrilloMax Ñandú" });
  // Estas pruebas son de Seedance; las de Genjutsu y Wan van en «modelo del clip».
  v = await createVideo(ana, producto.id, { clipModel: "seedance_2_5" });
});

// ───────────────────────── Ayudas ─────────────────────────

const uploads = () => fake.calls.filter((c) => c.method === "uploadMedia");
const fresh = () => getVideoFor(ana, v.id);

/** Avatar (rojo) y artículo (verde), referencia lista de `seconds` s subida como `ref-media`. */
async function readyReference(seconds = 6): Promise<void> {
  await addProductPhoto(ana, producto.id, green, "articulo");
  const avatar = await addProductPhoto(ana, producto.id, red, "avatar");
  await updateVideoChoices(ana, v.id, { avatarPhotoId: avatar.id });
  await getPool().query(
    "update videos set reference_status = 'ready', reference_media_id = 'ref-media', reference_duration_ms = $2, segment_duration_ms = $2 where id = $1",
    [v.id, seconds * 1000],
  );
  for (let index = 0; index < 4; index++) {
    await getPool().query("insert into video_frames (video_id, index, time_ms, mime, size, data) values ($1, $2, $3, 'image/jpeg', $4, $5)", [
      v.id,
      index,
      index * 1500,
      red.length,
      red,
    ]);
  }
}

/** Lo que dejaría un desglose hecho: su fila y el prompt del clip en el vídeo. */
async function analysed(prompt = PROMPT, frameUse = "start_image"): Promise<void> {
  await getPool().query(
    "insert into video_analyses (video_id, version, status, reference_media_id, created_by) values ($1, 1, 'done', 'ref-media', $2)",
    [v.id, ana.id],
  );
  await getPool().query("update videos set video_prompt = $2, frame_use = $3 where id = $1", [v.id, prompt, frameUse]);
}

/** Termina en el simulado los trabajos de una generación con esas direcciones y la finaliza (lo que haría `video.finalizar`). */
async function finish(generationId: number, urls: (i: number) => string): Promise<void> {
  const { rows } = await getPool().query("select job_ids as \"jobIds\" from generations where id = $1", [generationId]);
  (rows[0].jobIds as string[]).forEach((jobId, i) => {
    fake.state.jobs[jobId] = { jobId, status: "done", failure: null, error: null, urls: [urls(i)] };
  });
  await finalizeGeneration(generationId, deps);
}

/** Imagen inicial de 4 créditos, terminada y con la primera candidata aprobada; devuelve su `jobId`. */
async function approvedFrame(): Promise<string> {
  const { generationId } = await requestGeneration(ana, v.id, "frame", { expectedCredits: 4 }, deps);
  await submitGeneration(generationId, deps);
  await finish(generationId, (i) => `https://cdn.test/imagen-${i}.png`);
  const result = (await videoView(ana, v.id)).frame.current!.results[0];
  await approveResult(ana, v.id, "frame", result.id);
  const { rows } = await getPool().query("select job_id as \"jobId\" from generation_results where id = $1", [result.id]);
  return rows[0].jobId;
}

/** Todo listo para pedir el clip: referencia, desglose y la imagen aprobada. */
async function readyForClip(): Promise<string> {
  await readyReference();
  await analysed();
  return approvedFrame();
}

/** Pide y envía un clip con el precio que diga el presupuesto; devuelve la generación. */
async function sendClip(): Promise<number> {
  const { credits } = await quoteGeneration(ana, v.id, "clip", deps);
  const { generationId } = await requestGeneration(ana, v.id, "clip", { expectedCredits: credits }, deps);
  await submitGeneration(generationId, deps);
  return generationId;
}

const as = async (user: AuthUser) => {
  cookie.value = (await login(user.email, TEST_PASSWORD))!.token;
};
const params = (id: number | string) => ({ params: Promise.resolve({ videoId: String(id) }) });
const post = (body: unknown) =>
  new Request("http://localhost/x", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

// ───────────────────────── Modelo del clip (Codex) ─────────────────────────

/** El vídeo con ese modelo y un desglose escrito para él (como lo dejaría el desglose). */

/** El prompt sin las dos frases fijas del clip único (vídeo entero y variante en todo el vídeo, 26/11/2026). */
const core = (prompt: string) => prompt.replace(/^The source video is the WHOLE reference[^\n]*\n\n/, "").replace(/\n\nThroughout the WHOLE video[\s\S]*$/, "");
async function withModel(choice: string, resolved: string, prompt: string): Promise<void> {
  await getPool().query("update videos set clip_model = $2 where id = $1", [v.id, choice]);
  await getPool().query("update video_analyses set clip_model = $2 where video_id = $1", [v.id, resolved]);
  await getPool().query("update videos set video_prompt = $2, frame_use = 'contextual_reference' where id = $1", [v.id, prompt]);
}

const GENJUTSU_PROMPT =
  "Use the source video as the authority for every action, cut and timing. Use image [1] as the human-approved clean opening frame. " +
  "Replace the woman with the person in image [2]. The bottle is the exact product in image [3]. No text overlays, no captions.";

describe("modelo del clip: las opciones de Codex", () => {
  it("la réplica usa medidas y fijación del destino en cada toma aunque el original se monte en otro sitio", async () => {
    await readyForClip();
    await withModel("hf_mult_motion_control", "hf_mult_motion_control", GENJUTSU_PROMPT);
    const facts = { lengthCm: 2.5, widthCm: 1.2, heightCm: 1.2, comparisonObject: "the size of a valve cap", mountingPoint: "the valve stem next to the rim", source: "product sheet" };
    await getPool().query("update products set physical_facts = $2 where id = $1", [producto.id, facts]);
    await getPool().query("update video_analyses set result = $2 where video_id = $1", [v.id, { installationShots: [{ startS: 2, endS: 4, referenceMountingPoint: "wheel hub" }] }]);
    const { request } = await buildClipRequest(ana, await fresh(), deps);
    expect(request.prompt).toContain("length 2.5 cm, width 1.2 cm, height 1.2 cm");
    expect(request.prompt).toContain("the size of a valve cap");
    expect(request.prompt).toContain("From 2s to 4s, install the target product at: the valve stem next to the rim");
    expect(request.prompt).toContain("every appearance after every cut");
    await getPool().query("update videos set video_prompt = video_prompt || ' Mount the product on the wheel hub.' where id = $1", [v.id]);
    await expect(buildClipRequest(ana, await fresh(), deps)).rejects.toMatchObject({ code: "prompt", message: expect.stringContaining("conserva el montaje de la referencia") });
  });

  it("por defecto Genjutsu Motion Transfer (regla fija); con un tramo de menos de 3 s, Seedance; sin elección (antes), Seedance", () => {
    expect(DEFAULT_CLIP_MODEL_CHOICE).toBe("hf_mult_motion_control");
    expect(resolveClipModel("hf_mult_motion_control", 2_500)).toBe("seedance_2_5");
    expect([...CLIP_MODEL_OPTIONS]).toEqual(["hf_mult_motion_control", "hf_mult_replace_object", "wan3_0_prime", "happy_wan_prime", "seedance_2_5"]);
    expect(resolveClipModel("auto", 6_000)).toBe("hf_mult_motion_control");
    expect(resolveClipModel("auto", 2_500)).toBe("seedance_2_5");
    expect(resolveClipModel("auto", null)).toBe("hf_mult_motion_control");
    expect(resolveClipModel(null, 6_000)).toBe("seedance_2_5");
    expect(resolveClipModel("hf_mult_replace_object", 2_000)).toBe("hf_mult_replace_object");
    // Solo las que usó Emmanuel en sus últimos lotes de Codex.
    expect([...CLIP_MODEL_CHOICES]).toEqual(["auto", "hf_mult_motion_control", "hf_mult_replace_object", "wan3_0_prime", "happy_wan_prime", "seedance_2_5"]);
    expect(wanDurationSeconds(12_397)).toBe(13);
    expect(wanDurationSeconds(13_000)).toBe(13);
    // Lote 83, vídeo 361: 16 s fallaba siempre en Higgsfield; se piden 15.
    expect(wanDurationSeconds(15_675)).toBe(15);
    // Happy Wan Prime (10/12/2026): mismas entradas que Wan, hasta 45 s.
    expect(wanDurationSeconds(15_675, "happy_wan_prime")).toBe(16);
    expect(wanDurationSeconds(50_000, "happy_wan_prime")).toBe(45);
    expect(CLIP_MODEL_OPTIONS).toContain("happy_wan_prime");
    expect(sourceProblem("hf_mult_replace_object", 3_500)).toMatch(/Object Swap necesita una referencia de 4 a 30 s/);
    expect(sourceProblem("hf_mult_motion_control", 3_000)).toBeNull();
  });

  it("Motion Transfer: el vídeo fuente entero y las imágenes (la aprobada la primera), sin duración ni audio que fijar", async () => {
    const approvedJobId = await readyForClip();
    await withModel("auto", "hf_mult_motion_control", GENJUTSU_PROMPT);
    const { request } = await buildClipRequest(ana, await fresh(), deps);
    expect(core(request.prompt)).toBe(GENJUTSU_PROMPT);
    expect(request.prompt).toContain("The source video is the WHOLE reference");
    expect(request).toEqual({
      model: "hf_mult_motion_control",
      prompt: request.prompt,
      resolution: "480p",
      medias: [
        { role: "video_references", value: "ref-media" },
        { role: "image_references", value: approvedJobId },
        { role: "image_references", value: "media-1" },
        { role: "image_references", value: "media-2" },
      ],
    });
    // Lo que llega a Higgsfield: los mismos parámetros que enviaba Codex (sin `mode`, `duration` ni audio).
    expect(videoParams(request as HfVideoRequest)).toEqual({
      model: "hf_mult_motion_control",
      prompt: request.prompt,
      resolution: "480p",
      use_unlim: false,
      medias: request.medias,
    });
  });

  it("Object Swap: además, la sala del banco como entorno nuevo, con la frase de Codex al final del prompt", async () => {
    const approvedJobId = await readyForClip();
    await withModel("hf_mult_replace_object", "hf_mult_replace_object", GENJUTSU_PROMPT);
    const room = await addProductPhoto(ana, producto.id, red, "entorno");
    await updateVideoChoices(ana, v.id, { environmentPhotoId: room.id, clipModel: "hf_mult_replace_object" });
    const { request } = await buildClipRequest(ana, await fresh(), deps);
    expect(request.model).toBe("hf_mult_replace_object");
    expect(request.medias[1]).toEqual({ role: "image_references", value: approvedJobId });
    expect(request.medias).toHaveLength(5);
    expect(core(request.prompt)).toBe(
      GENJUTSU_PROMPT.replace(
        " No text overlays, no captions.",
        " Replace every original location with the real environment in image [4]. Preserve the SOURCE camera angle, subject scale and action, adapting this environment rather than copying its photographic framing. No text overlays, no captions.",
      ),
    );
  });

  it("Wan 3.0 Prime: duración entera del tramo hacia arriba, aspect_ratio auto, con audio y sin thinking", async () => {
    await readyForClip();
    await getPool().query("update videos set segment_duration_ms = 12397, reference_duration_ms = 12397 where id = $1", [v.id]);
    await withModel("wan3_0_prime", "wan3_0_prime", GENJUTSU_PROMPT);
    const { request } = await buildClipRequest(ana, await fresh(), deps);
    expect(request).toMatchObject({ model: "wan3_0_prime", resolution: "480p", duration: 13, aspectRatio: "auto", generateAudio: true, enableThinking: false });
    expect((request as HfVideoRequest).prompt.startsWith(WAN_NEW_LOOK)).toBe(true);
    expect(wanPrompt("OWNER CORRECTION — HIGHEST PRIORITY: x\n\nbody").startsWith("OWNER CORRECTION")).toBe(true);
    expect(wanPrompt("OWNER CORRECTION — HIGHEST PRIORITY: x\n\nbody")).toContain(WAN_NEW_LOOK);
    expect(videoParams(request as HfVideoRequest)).toMatchObject({ model: "wan3_0_prime", duration: 13, aspect_ratio: "auto", generate_audio: true, enable_thinking: false, use_unlim: false });
  });

  // Orden de Emmanuel (11/12/2026): con el prompt largo de Wan, Happy Wan copiaba los fondos de la referencia. El método
  // que funcionó a mano (TaschenKniff, job 6f173ea2): «generate» sin start_image, vídeo entero + frame, producto, caja y
  // una foto por entorno de varios clips, y el prompt corto toma por toma con los cortes medidos.
  it("Happy Wan Prime en réplica: prompt corto toma por toma, frame-producto-caja-entorno, 720p, 9:16", async () => {
    const approvedJobId = await readyForClip();
    await addProductPhoto(ana, producto.id, red, "embalaje");
    const room = await addProductPhoto(ana, producto.id, green, "entorno");
    await getPool().query("update videos set segment_duration_ms = 12397, reference_duration_ms = 12397, cuts_ms = $2, environment_photo_id = $3 where id = $1", [v.id, JSON.stringify([2000, 4000, 8000]), room.id]);
    await withModel("happy_wan_prime", "happy_wan_prime", GENJUTSU_PROMPT);
    await getPool().query("update video_analyses set result = $2 where video_id = $1", [v.id, {
      shots: [
        { startS: 0, endS: 2.1, seen: "tienda", action: "paga con tarjeta", onScreenText: "", clip: "her hand taps the card on the terminal" },
        { startS: 2.1, endS: 3.9, seen: "tienda", action: "coge la caja", onScreenText: "", clip: "she takes the box of Image 3 across the counter" },
        { startS: 4, endS: 8, seen: "coche", action: "abre la caja", onScreenText: "", clip: "she opens the box" },
        { startS: 8, endS: 12.4, seen: "coche", action: "levanta el bolso", onScreenText: "", clip: "she lifts the bag towards the camera" },
      ],
      places: [
        { startS: 0, endS: 4, place: "boutique", action: "pagar", keepObjects: ["counter"], ownerEnvironment: false, imagePrompt: "", videoPrompt: "" },
        { startS: 4, endS: 12.4, place: "car interior", action: "abrir", keepObjects: ["seat"], ownerEnvironment: true, imagePrompt: "", videoPrompt: "" },
      ],
      productLook: "a brown monogram shoulder bag",
    }]);
    const { request } = await buildClipRequest(ana, await fresh(), deps);
    const wan = request as HfVideoRequest & { duration: number; aspectRatio: string };
    expect(wan).toMatchObject({ model: "happy_wan_prime", resolution: "720p", duration: 13, aspectRatio: "9:16", generateAudio: true });
    // Vídeo fuente entero; después frame, producto, caja y la foto del entorno del coche; nunca start_image.
    expect(wan.medias.map((m) => m.role)).toEqual(["video_references", "image_references", "image_references", "image_references", "image_references"]);
    expect(wan.medias[0]).toEqual({ role: "video_references", value: "ref-media" });
    expect(wan.medias[1]).toEqual({ role: "image_references", value: approvedJobId });
    expect(wan.prompt.startsWith("Replicate Video 1 shot by shot: same four shots, same cuts (2 s, 4 s, 8 s), same camera angles, framing and pacing. Change only what is listed; take nothing else from Video 1's places, people or products. Every place and every person is different from Video 1")).toBe(true);
    expect(wan.prompt).toContain("Product: Image 2 is the exact product, a brown monogram shoulder bag:");
    expect(wan.prompt).toContain("Image 3 is its exact box.");
    expect(wan.prompt).toContain("Image 4 is the new car interior");
    expect(wan.prompt).toContain("Shot 1 (0-2 s): starts exactly on Image 1, in the boutique of Image 1: her hand taps the card on the terminal.");
    expect(wan.prompt).toContain("Shot 2 (2-4 s): same boutique of Image 1: she takes the box of Image 3 across the counter.");
    expect(wan.prompt).toContain("Shot 3 (4-8 s): the car interior of Image 4: she opens the box; every box is the one of Image 3.");
    expect(wan.prompt).toContain("Shot 4 (8-12.4 s): same car interior of Image 4 (also in close-ups: its surfaces, bedding and textiles come from Image 4): she lifts the bag towards the camera; the product is the one of Image 2.");
    expect(wan.prompt).toContain("chosen by the owner: the background must visibly be that image");
    // Nada del prompt largo de Wan ni de las etiquetas de Genjutsu.
    expect(wan.prompt).not.toContain(WAN_NEW_LOOK);
    expect(wan.prompt).not.toMatch(/image \[\d\]/);
    expect(videoParams(wan)).toMatchObject({ model: "happy_wan_prime", mode: "generate", resolution: "720p", duration: 13, aspect_ratio: "9:16", generate_audio: true });
    expect(videoParams(wan)).not.toHaveProperty("start_image");
  });

  it("Wan 3.0 Prime normal no cambia: sigue con su prompt largo y aspect_ratio auto", async () => {
    await readyForClip();
    await getPool().query("update videos set segment_duration_ms = 12397, reference_duration_ms = 12397 where id = $1", [v.id]);
    await withModel("wan3_0_prime", "wan3_0_prime", GENJUTSU_PROMPT);
    const { request } = await buildClipRequest(ana, await fresh(), deps);
    expect((request as HfVideoRequest).prompt.startsWith(WAN_NEW_LOOK)).toBe(true);
    expect((request as HfVideoRequest).prompt).not.toContain("shot by shot");
  });

  it("un modelo elegido que no admite el tramo no se cambia solo: se pregunta antes de gastar", async () => {
    await readyForClip();
    await getPool().query("update videos set segment_duration_ms = 3000, reference_duration_ms = 3000 where id = $1", [v.id]);
    await withModel("hf_mult_replace_object", "hf_mult_replace_object", GENJUTSU_PROMPT);
    await expect(buildClipRequest(ana, await fresh(), deps)).rejects.toMatchObject({ status: 409, message: expect.stringMatching(/Object Swap necesita/) });
  });

  it("con Genjutsu, un prompt que cita al estilo de Seedance (@Image2) se pasa a image [N] y vale", async () => {
    await readyForClip();
    await withModel("auto", "hf_mult_motion_control", PROMPT);
    const { request } = await buildClipRequest(ana, await fresh(), deps);
    expect(request.prompt).toContain("the source video gives only the camera movement");
    expect(request.prompt).toContain("The woman is image [2]. The bottle is image [3].");
    expect(request.prompt).not.toContain("@");
  });

  it("cada imagen adjunta va citada y explicada: si el desglose se deja una (la caja), la aplicación añade su frase de Codex y no para nada", async () => {
    await readyForClip();
    await addProductPhoto(ana, producto.id, red, "embalaje");
    const sinCaja =
      "Use the source video as the authority for every action, cut and timing. Use image [1] as the human-approved clean opening frame. " +
      "Replace the woman with the person in image [2]. The bottle is the exact product in image [3]. No text overlays, no captions.";
    await withModel("auto", "hf_mult_motion_control", sinCaja);
    const { request } = await buildClipRequest(ana, await fresh(), deps);
    expect(request.medias).toHaveLength(5);
    expect(core(request.prompt)).toBe(
      sinCaja.replace(
        " No text overlays, no captions.",
        " Replace every visible instance of the closed retail packaging with image [4], preserving realistic size relative to the hands and surroundings. Every box that appears, including while it is being opened, is the exact printed retail box of image [4]: its printed design is visible on all outer walls and flaps; never a plain unprinted carton. No text overlays, no captions.",
      ),
    );
    // La vista del vídeo tampoco lo enseña como error.
    expect((await videoView(ana, v.id)).videoIssues.filter((issue) => issue.level === "error")).toEqual([]);
  });

  it("cambiar el modelo deja el desglose por repetir (el prompt del clip se escribe para el modelo)", async () => {
    await readyForClip();
    await withModel("auto", "hf_mult_motion_control", GENJUTSU_PROMPT);
    expect((await latestDoneAnalysis(await fresh()))?.staleReason).toBeNull();
    await updateVideoChoices(ana, v.id, { clipModel: "wan3_0_prime" });
    expect((await latestDoneAnalysis(await fresh()))?.staleReason).toBe("brief");
    await expect(updateVideoChoices(ana, v.id, { clipModel: "hf_mult_motion_control_flash" })).rejects.toMatchObject({ status: 400 });
  });
});

// ───────────────────────── Petición ─────────────────────────

describe("petición del clip", () => {
  it("la duración es la del tramo redondeada a segundos, entre 4 y 30", () => {
    expect([2_400, 9_600, 14_400, 30_000, 45_000].map(clipDurationSeconds)).toEqual([4, 10, 14, 30, 30]);
    expect(CLIP_MODEL).toBe("seedance_2_5");
    expect(CLIP_RESOLUTIONS).toEqual(["480p", "720p", "1080p"]);
    expect(DEFAULT_CLIP_RESOLUTION).toBe("480p");
  });

  it("la petición es Seedance 2.5 omni_reference a 480p, CON su audio, con la referencia, la imagen aprobada y las fotos", async () => {
    const approvedJobId = await readyForClip();
    const video = await fresh();
    const { request, count } = await buildClipRequest(ana, video, deps);
    expect(count).toBe(1);
    // Las fotos se suben en el orden del manifiesto: avatar (media-1) y artículo (media-2).
    expect(request).toEqual({
      model: "seedance_2_5",
      mode: "omni_reference",
      // Regla fija (vídeo 111, 29/11/2026): las marcas localizadas solo como objetos físicos, nunca un logo flotante.
      // Orden de Emmanuel (30/11/2026): Seedance siempre con su audio y el sonido de la escena pedido en el prompt.
      prompt: `${video.videoPrompt}${productPhysicsPrompt(null, "clip")}\n\n${NO_FLOATING_LOGOS}\n\n${NO_SOURCE_TEXT}\n\n${seedanceSound("de")}`,
      aspectRatio: "9:16",
      duration: 6,
      resolution: "480p",
      generateAudio: true,
      bitrateMode: "high",
      medias: [
        { role: "video_references", value: "ref-media" },
        { role: "start_image", value: approvedJobId },
        { role: "image_references", value: "media-1" },
        { role: "image_references", value: "media-2" },
      ],
    });
    expect(uploads().map((c) => (c.args as { filename: string }).filename)).toEqual([
      expect.stringMatching(/^foto-\d+\.jpg$/),
      expect.stringMatching(/^foto-\d+\.jpg$/),
    ]);
    // Se sube con el Higgsfield de quien creó el vídeo y solo una vez aunque se vuelva a construir.
    await buildClipRequest(ana, video, deps);
    expect(uploads()).toHaveLength(2);
    expect(uploads().every((c) => c.userId === ana.id)).toBe(true);
  });

  it("con «Solo gancho» el clip dura lo que el gancho; uno de 2 o 3 s se pide de 4 (el mínimo de Seedance)", async () => {
    await readyForClip();
    // Como lo dejan la preparación y el desglose de un «Solo gancho»: tramo y desglose del gancho.
    const asHook = async (seconds: number) => {
      await getPool().query("update videos set kind = 'solo_gancho', hook_seconds = $2, segment_duration_ms = $2 * 1000 where id = $1", [v.id, seconds]);
      await getPool().query("update video_analyses set kind = 'solo_gancho', hook_seconds = $2 where video_id = $1", [v.id, seconds]);
      return (await buildClipRequest(ana, await fresh(), deps)).request as { duration: number };
    };
    expect((await asHook(5)).duration).toBe(5);
    expect((await asHook(2)).duration).toBe(4);
    expect((await asHook(3)).duration).toBe(4);
    // Y el presupuesto es el de esos segundos (el simulado cobra 3 créditos por segundo a 480p).
    expect(await quoteGeneration(ana, v.id, "clip", deps)).toMatchObject({ credits: 0 });
    // Con la referencia preparada para otro gancho no se pide nada.
    await getPool().query("update videos set hook_seconds = 5 where id = $1", [v.id]);
    await expect(buildClipRequest(ana, await fresh(), deps)).rejects.toMatchObject({ status: 409, message: "El gancho ha cambiado: vuelve a subir el vídeo de referencia." });
  });

  it("como referencia de la escena, la imagen aprobada va la primera de image_references y no hay start_image", async () => {
    await readyReference();
    await analysed(PROMPT.replace("is the first frame", "is the scene"), "contextual_reference");
    const approvedJobId = await approvedFrame();
    const { request } = await buildClipRequest(ana, await fresh(), deps);
    const medias = (request as { medias: Array<{ role: string; value: string }> }).medias;
    expect(medias[1]).toEqual({ role: "image_references", value: approvedJobId });
    expect(medias.some((m) => m.role === "start_image")).toBe(false);
    expect(medias.map((m) => m.role)).toEqual(["video_references", "image_references", "image_references", "image_references"]);
  });

  it("sin imagen aprobada no hay clip", async () => {
    await readyReference();
    await analysed();
    await expect(quoteGeneration(ana, v.id, "clip", deps)).rejects.toMatchObject({ status: 409, message: "Aprueba primero la imagen inicial." });
    // Rechazar la imagen aprobada la quita: tampoco hay clip.
    await approvedFrame();
    await rejectRound(ana, v.id, "frame", "La luz no se parece");
    await expect(quoteGeneration(ana, v.id, "clip", deps)).rejects.toMatchObject({ status: 409, message: "Aprueba primero la imagen inicial." });
    expect(fake.calls.some((c) => c.method === "quoteVideo")).toBe(false);
  });

  it("si la referencia cambió desde el desglose, no se pide precio", async () => {
    await readyForClip();
    await getPool().query("update videos set reference_media_id = 'otra-ref' where id = $1", [v.id]);
    await expect(quoteGeneration(ana, v.id, "clip", deps)).rejects.toMatchObject({
      status: 409,
      message: "La referencia cambió; vuelve a pedir el desglose.",
    });
    expect(uploads()).toHaveLength(0);
  });

  it("si los cambios específicos o el tipo cambiaron desde el desglose, tampoco", async () => {
    await readyForClip();
    for (const change of ["update videos set note = 'Más luz' where id = $1", "update videos set kind = 'adaptacion_concepto' where id = $1"]) {
      await getPool().query(change, [v.id]);
      await expect(quoteGeneration(ana, v.id, "clip", deps)).rejects.toMatchObject({
        status: 409,
        message: "Las indicaciones del vídeo cambiaron; repite el desglose.",
      });
      await getPool().query("update videos set note = null, kind = 'replicar' where id = $1", [v.id]);
    }
    expect(fake.calls.some((c) => c.method === "quoteVideo")).toBe(false);
  });

  it("un prompt de clip con errores no deja pedir precio ni sube nada", async () => {
    await readyForClip();
    await getPool().query("update videos set video_prompt = $2 where id = $1", [v.id, PROMPT.replace(" The bottle is @Image3.", "")]);
    await expect(quoteGeneration(ana, v.id, "clip", deps)).rejects.toMatchObject({ status: 400, message: "Falta decir para qué sirve @Image3." });
    expect(uploads()).toHaveLength(0);
    expect(fake.calls.some((c) => c.method === "quoteVideo")).toBe(false);
  });

  it("la resolución elegida va en la petición; una que no existe se rechaza", async () => {
    await readyForClip();
    expect((await fresh()).clipResolution).toBe("480p");
    await updateVideoChoices(ana, v.id, { clipResolution: "720p" });
    const { request } = await buildClipRequest(ana, await fresh(), deps);
    expect(request).toMatchObject({ resolution: "720p", duration: 6 });
    expect(await quoteGeneration(ana, v.id, "clip", deps)).toMatchObject({ credits: 0 });

    await expect(updateVideoChoices(ana, v.id, { clipResolution: "8k" })).rejects.toMatchObject({ status: 400, message: "Resolución no disponible." });
    await expect(updateVideoChoices(luis, v.id, { clipResolution: "1080p" })).rejects.toMatchObject({ status: 404 });

    await as(ana);
    const bad = await putVideo(new Request("http://localhost/x", { method: "PUT", body: JSON.stringify({ clipResolution: "8k" }) }), params(v.id));
    expect(bad.status).toBe(400);
    expect(await bad.json()).toEqual({ error: "Resolución no disponible." });
    const ok = await putVideo(new Request("http://localhost/x", { method: "PUT", body: JSON.stringify({ clipResolution: "1080p" }) }), params(v.id));
    expect(ok.status).toBe(200);
    expect((await ok.json()).video.clipResolution).toBe("1080p");
  });

  it("saldo insuficiente rechazado al enviar el clip: lo dice y conserva la imagen aprobada", async () => {
    fake.state.credits = 14;
    await readyForClip(); // la imagen gasta 4: quedan 10
    const approved = (await fresh()).approvedFrameResultId;
    expect(approved).not.toBeNull();
    const { generationId } = await requestGeneration(ana, v.id, "clip", {}, deps);
    await submitGeneration(generationId, deps);
    expect((await getPool().query("select status, error from generations where id = $1", [generationId])).rows[0]).toMatchObject({ status: "not_sent", error: NO_CREDITS });
    expect((await fresh()).approvedFrameResultId).toBe(approved);
    const { rows } = await getPool().query("select count(*)::int as n from generations where kind = 'clip'");
    expect(rows[0].n).toBe(1);
    expect(fake.calls.filter((c) => c.method === "submitVideo")).toHaveLength(1);
    expect(fake.calls.some((c) => c.method === "balance" || c.method === "quoteVideo")).toBe(false);
  });
});

describe("Higgsfield falla al subir las fotos del clip", () => {
  const CONNECT = "higgsfield_connect";
  const clips = async () => (await getPool().query("select count(*)::int as n from generations where kind = 'clip'")).rows[0].n;

  it("con la conexión caducada o sin conectar, 409 con el código para ir a Ajustes; nada presupuestado ni apuntado", async () => {
    await readyForClip();
    fake.failNext("uploadMedia", new HiggsfieldAuthError());
    await expect(quoteGeneration(ana, v.id, "clip", deps)).rejects.toMatchObject({
      status: 409,
      code: CONNECT,
      message: "Tu conexión con Higgsfield ha caducado. Vuelve a conectarla en Ajustes.",
    });
    fake.failNext("uploadMedia", new HiggsfieldNotConnectedError());
    await expect(requestGeneration(ana, v.id, "clip", { expectedCredits: 18 }, deps)).rejects.toMatchObject({
      status: 409,
      code: CONNECT,
      message: "Conecta tu Higgsfield en Ajustes.",
    });
    expect(uploads()).toHaveLength(2);
    expect(fake.calls.some((c) => c.method === "quoteVideo")).toBe(false);
    expect(await clips()).toBe(0);
  });

  it("con Higgsfield caído al subir, 503 con su mensaje", async () => {
    await readyForClip();
    fake.failNext("uploadMedia", new HiggsfieldUnavailableError());
    await expect(quoteGeneration(ana, v.id, "clip", deps)).rejects.toMatchObject({
      status: 503,
      message: "Higgsfield no responde. Inténtalo dentro de unos minutos.",
    });
    expect(fake.calls.some((c) => c.method === "quoteVideo")).toBe(false);
  });

  it("por la API, sin Higgsfield conectado la primera subida da 409 con el código, nunca 500", async () => {
    await readyForClip();
    // Sin `deps` ni modo simulado: el conector real ve que no hay conexión antes de salir a la red.
    await as(ana);
    for (const route of [presupuestoRoute, generarRoute]) {
      const response = await route(post({ expectedCredits: 18 }), params(v.id));
      expect(response.status).toBe(409);
      expect(await response.json()).toEqual({ error: "Conecta tu Higgsfield en Ajustes.", code: CONNECT });
    }
    expect(await clips()).toBe(0);
  });
});

describe("cambios en otra pestaña mientras se construye la petición", () => {
  /** El constructor, pero antes de registrar el clip ejecuta `meanwhile` (lo que haría otra pestaña). */
  function quotingWith(meanwhile: () => Promise<unknown>): GenDeps {
    registerRequestBuilder("clip", async (...args) => {
      const built = await buildClipRequest(...args);
      await meanwhile();
      registerRequestBuilder("clip", buildClipRequest);
      return built;
    });
    return deps;
  }
  const clipRows = async () => (await getPool().query("select count(*)::int as n from generations where kind = 'clip'")).rows[0].n;

  it("si la imagen se rechaza entre construir la petición y apuntarla, 409 y no se apunta nada", async () => {
    await readyForClip();
    const racing = quotingWith(() => rejectRound(ana, v.id, "frame", "Mejor otra luz"));
    await expect(requestGeneration(ana, v.id, "clip", { expectedCredits: 18 }, racing)).rejects.toMatchObject({
      status: 409,
      message: "El vídeo ha cambiado mientras se preparaba el envío. Vuelve a intentarlo.",
    });
    expect(await clipRows()).toBe(0);
    expect((await fresh()).approvedFrameResultId).toBeNull();
    expect(fake.calls.some((c) => c.method === "submitVideo")).toBe(false);
  });

  it("lo mismo si cambian la referencia, el prompt, la resolución o los cambios específicos; sin cambios se apunta", async () => {
    await readyForClip();
    const changes = [
      "update videos set reference_media_id = 'otra-ref' where id = $1",
      "update videos set video_prompt = video_prompt || ' Slow.' where id = $1",
      "update videos set clip_resolution = '720p' where id = $1",
      "update videos set note = 'Más luz' where id = $1",
    ];
    const original = await fresh();
    for (const change of changes) {
      const racing = quotingWith(async () => void (await getPool().query(change, [v.id])));
      await expect(requestGeneration(ana, v.id, "clip", { expectedCredits: 30 }, racing)).rejects.toMatchObject({ status: 409 });
      await getPool().query("update videos set reference_media_id = $2, video_prompt = $3, clip_resolution = '480p', note = null where id = $1", [
        v.id,
        original.referenceMediaId,
        original.videoPrompt,
      ]);
    }
    expect(await clipRows()).toBe(0);
    await requestGeneration(ana, v.id, "clip", { expectedCredits: 18 }, quotingWith(async () => {}));
    expect(await clipRows()).toBe(1);
  });
});

// ───────────────────────── Coste ─────────────────────────

const REPLY: Analysis = {
  conceptLogic: "Alguien descubre que el producto resuelve en un gesto lo que antes costaba un rato.",
  shots: [{ startS: 0, endS: 6, seen: "Mujer con una botella", action: "Levanta la botella", onScreenText: "" }],
  adaptation: [
    {
      original: "Spray",
      equivalent: "Botella del producto",
      physicalAction: "Pulverizar",
      visibleResult: "La mancha desaparece",
      kept: "El gesto",
      changed: "El producto",
      why: "La demostración es la misma",
    },
  ],
  risks: [],
  frameUse: "start_image",
  imagePrompt: "Image 1 supplies the composition.",
  videoPrompt: PROMPT,
};
const reply = () => ({ text: JSON.stringify(REPLY), usage: { inputTokens: 40_000, outputTokens: 3_000 } });

describe("coste por vídeo", () => {
  beforeEach(async () => {
  registerRequestBuilder("clip", buildClipRequest);
    await seedRules();
  });

  it("el coste del vídeo suma los créditos de lo enviado y el coste de Claude de sus desgloses", async () => {
    await readyReference();
    const { analysisId } = await requestAnalysis(ana, v.id);
    await runAnalysis(analysisId, { gateway: createGateway({ client: fakeMessages([reply()]).client }) });
    const analysisCost = (await videoView(ana, v.id)).analysis!.costMicros!;
    expect(analysisCost).toBeGreaterThan(0);

    await approvedFrame();
    const clipId = await sendClip();
    await finish(clipId, () => `${CDN}/clip.mp4`);

    expect(await videoCosts(ana, v.id)).toEqual({ higgsfieldCredits: 4 + 18, claudeMicros: analysisCost });
    expect((await videoView(ana, v.id)).costs).toEqual({ higgsfieldCredits: 22, claudeMicros: analysisCost });
    // Lo ve también quien ve el producto; quien no, 404.
    expect(await videoCosts(dueno, v.id)).toEqual({ higgsfieldCredits: 22, claudeMicros: analysisCost });
    await expect(videoCosts(luis, v.id)).rejects.toMatchObject({ status: 404, message: "Vídeo no encontrado." });
  });

  it("un desglose fallido y su repetición cuentan los dos cargos", async () => {
    await readyReference();
    const first = await requestAnalysis(ana, v.id);
    // Claude responde sin el formato pedido: el desglose falla, pero se cobró.
    await expect(
      runAnalysis(first.analysisId, { gateway: createGateway({ client: fakeMessages([{ text: "no es json", usage: { inputTokens: 40_000, outputTokens: 500 } }]).client }) }),
    ).rejects.toThrow();
    const failedCost = (await spendSummary(ana)).spentMicros;
    expect(failedCost).toBeGreaterThan(0);

    const second = await requestAnalysis(ana, v.id);
    await runAnalysis(second.analysisId, { gateway: createGateway({ client: fakeMessages([reply()]).client }) });
    const total = (await spendSummary(ana)).spentMicros;
    expect(total).toBeGreaterThan(failedCost);
    expect((await videoCosts(ana, v.id)).claudeMicros).toBe(total);
  });

  it("un desglose cortado a mitad y reintentado cuenta los dos intentos, aunque el desglose solo guarde el último cargo", async () => {
    await readyReference();
    const { analysisId } = await requestAnalysis(ana, v.id);
    // El primer intento reservó y el proceso se cayó: la reserva queda como gastada, con la misma clave.
    const key = analysisStepKey(producto.id, analysisId);
    const { entryId } = await reserveSpend({ userId: ana.id, productId: producto.id, provider: "claude", stepKey: key, estimateMicros: 70_000 });
    expect(await settleInterruptedSpend([key])).toBe(1);
    await runAnalysis(analysisId, { gateway: createGateway({ client: fakeMessages([reply()]).client }) });

    const { rows } = await getPool().query("select spend_entry_id as \"spendEntryId\" from video_analyses where id = $1", [analysisId]);
    expect(rows[0].spendEntryId).not.toBe(entryId);
    const total = (await spendSummary(ana)).spentMicros;
    expect(total).toBeGreaterThan(70_000);
    expect((await videoCosts(ana, v.id)).claudeMicros).toBe(total);
    expect((await videoView(ana, v.id)).analysis!.costMicros).toBe(total);
  });

  it("lo liberado no cuenta y los cargos de otro vídeo tampoco", async () => {
    await readyReference();
    const { analysisId } = await requestAnalysis(ana, v.id);
    await runAnalysis(analysisId, { gateway: createGateway({ client: fakeMessages([reply()]).client }) });
    const own = (await videoCosts(ana, v.id)).claudeMicros;
    const key = analysisStepKey(producto.id, analysisId);
    const released = await reserveSpend({ userId: ana.id, productId: producto.id, provider: "claude", stepKey: key, estimateMicros: 5_000 });
    await releaseSpend(released.entryId);
    const other = await reserveSpend({ userId: ana.id, productId: producto.id, provider: "claude", stepKey: analysisStepKey(producto.id, analysisId + 1000), estimateMicros: 9_000 });
    await settleSpend(other.entryId, { costMicros: 9_000 });
    expect((await videoCosts(ana, v.id)).claudeMicros).toBe(own);
  });
});

// ───────────────────────── Descarga ─────────────────────────

describe("descarga del clip", () => {
  it("la descarga solo sirve la dirección guardada del clip, a quien ve el vídeo", async () => {
    await readyForClip();
    await expect(clipDownload(ana, v.id)).rejects.toMatchObject({ status: 404, message: "Todavía no hay clip." });

    const clipId = await sendClip();
    await finish(clipId, () => `${CDN}/clip-1.mp4`);
    const expected = { url: `${CDN}/clip-1.mp4`, jobId: expect.any(String), filename: `brillomax-nandu-video-${v.id}.mp4` };
    expect(await clipDownload(ana, v.id)).toEqual(expected);
    expect(await clipDownload(dueno, v.id)).toEqual(expected);
    await expect(clipDownload(luis, v.id)).rejects.toMatchObject({ status: 404, message: "Vídeo no encontrado." });
    await expect(clipDownload(ana, 999_999)).rejects.toMatchObject({ status: 404, message: "Vídeo no encontrado." });
  });

  it("sirve el clip aprobado antes que el último terminado; nunca una dirección que no sea https", async () => {
    await readyForClip();
    const first = await sendClip();
    await finish(first, () => `${CDN}/primero.mp4`);
    const firstResult = (await videoView(ana, v.id)).clip.current!.results[0].id;
    await rejectRound(ana, v.id, "clip", "Se mueve demasiado");
    const second = await sendClip();
    await finish(second, () => `${CDN}/segundo.mp4`);
    expect((await clipDownload(ana, v.id)).url).toBe(`${CDN}/segundo.mp4`);
    // Un clip aprobado que no es el último (por la API no se puede aprobar uno rechazado; aquí se fuerza).
    await getPool().query("update videos set approved_clip_result_id = $2 where id = $1", [v.id, firstResult]);
    expect((await clipDownload(ana, v.id)).url).toBe(`${CDN}/primero.mp4`);

    await getPool().query("update generation_results set url = 'http://d8j0ntlcm91z4.cloudfront.net/inseguro.mp4' where id = $1", [firstResult]);
    expect((await clipDownload(ana, v.id)).url).toBe(`${CDN}/segundo.mp4`);
    await getPool().query("update generation_results set url = 'data:video/mp4;base64,AAAA'");
    await expect(clipDownload(ana, v.id)).rejects.toMatchObject({ status: 404, message: "Todavía no hay clip." });
    // Solo la red de distribución de Higgsfield: ni otro https ni un disfraz del nombre.
    for (const url of [
      "https://cdn.test/clip.mp4",
      "https://cloudfront.net.evil.test/clip.mp4",
      "https://evilcloudfront.net/clip.mp4",
      "https://user:pw@d8j0ntlcm91z4.cloudfront.net/clip.mp4",
      "https://d8j0ntlcm91z4.cloudfront.net:8443/clip.mp4",
    ]) {
      await getPool().query("update generation_results set url = $1", [url]);
      await expect(clipDownload(ana, v.id)).rejects.toMatchObject({ status: 404, message: "Todavía no hay clip." });
    }
    await getPool().query("update generation_results set url = 'https://d2ol7oe51mr4n9.cloudfront.net/x.mp4'");
    expect((await clipDownload(ana, v.id)).url).toBe("https://d2ol7oe51mr4n9.cloudfront.net/x.mp4");
  });

  it("GET …/clip/descargar pide a CloudFront sin seguir redirecciones, con nosniff y sin pasar de 500 MB", async () => {
    await readyForClip();
    const clipId = await sendClip();
    await finish(clipId, () => `${CDN}/clip.mp4`);
    await as(ana);
    const seen: Array<{ url: string; init?: RequestInit }> = [];
    let next: () => Response = () => new Response(new Uint8Array(mp4), { headers: { "Content-Length": String(mp4.length) } });
    const spy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      seen.push({ url: String(input), init });
      return next();
    });
    try {
      const ok = await descargarRoute(new Request("http://localhost/x"), params(v.id));
      expect(ok.status).toBe(200);
      expect(seen[0].url).toBe(`${CDN}/clip.mp4`);
      expect(seen[0].init?.redirect).toBe("error");
      expect(seen[0].init?.signal).toBeInstanceOf(AbortSignal);
      expect(ok.headers.get("x-content-type-options")).toBe("nosniff");
      expect(ok.headers.get("content-length")).toBe(String(mp4.length));
      expect(Buffer.from(await ok.arrayBuffer())).toEqual(mp4);

      next = () => new Response("x", { headers: { "Content-Length": String(500 * 1024 * 1024 + 1) } });
      const big = await descargarRoute(new Request("http://localhost/x"), params(v.id));
      expect(big.status).toBe(502);
      expect(await big.json()).toEqual({ error: "El clip es demasiado grande para descargarlo." });

      next = () => {
        throw new TypeError("fetch failed: redirect mode is set to error");
      };
      const redirected = await descargarRoute(new Request("http://localhost/x"), params(v.id));
      expect(redirected.status).toBe(502);
      next = () => new Response("no", { status: 403 });
      expect((await descargarRoute(new Request("http://localhost/x"), params(v.id))).status).toBe(502);
    } finally {
      spy.mockRestore();
    }
  });

  /** Un cuerpo que se va dando a trozos de `size` bytes; anota si Higgsfield vio cancelada la descarga. */
  function slowBody(chunks: number, size: number, gapMs: number) {
    const state = { cancelled: false, sent: 0 };
    const body = new ReadableStream<Uint8Array>({
      async pull(controller) {
        if (state.sent === chunks) return controller.close();
        if (state.sent > 0) await new Promise((resolve) => setTimeout(resolve, gapMs));
        state.sent += 1;
        controller.enqueue(new Uint8Array(size));
      },
      cancel() {
        state.cancelled = true;
      },
    });
    return { body, state };
  }
  const read = (stream: ReadableStream<Uint8Array>) => new Response(stream).arrayBuffer();

  it("sin Content-Length, la descarga se corta al pasar del tope y se cancela la de Higgsfield", async () => {
    const { body, state } = slowBody(10, 1_000, 0);
    const opened = await openClipStream(`${CDN}/sin-largo.mp4`, { fetch: async () => new Response(body), maxBytes: 4_500 });
    expect(opened.length).toBeNull();
    await expect(read(opened.body)).rejects.toThrow(CLIP_TOO_BIG);
    expect(state.sent).toBeLessThan(10);
    expect(state.cancelled).toBe(true);
    // Dentro del tope pasa entero.
    const small = slowBody(4, 1_000, 0);
    const whole = await openClipStream(`${CDN}/corto.mp4`, { fetch: async () => new Response(small.body), maxBytes: 4_500 });
    expect((await read(whole.body)).byteLength).toBe(4_000);
  });

  it("el tope de la descarga entera corta el flujo a mitad aunque Higgsfield siga mandando", async () => {
    // Un trozo cada 100 ms, 50 trozos: 5 s; el tope es de 300 ms.
    const { body, state } = slowBody(50, 10, 100);
    const opened = await openClipStream(`${CDN}/lento.mp4`, { fetch: async () => new Response(body), deadlineMs: 300 });
    const started = Date.now();
    await expect(read(opened.body)).rejects.toThrow(CLIP_TOO_SLOW);
    expect(Date.now() - started).toBeLessThan(2_000);
    expect(state.cancelled).toBe(true);
  });

  it("si quien descarga corta, se quita el aviso del tope y se cancela la descarga de Higgsfield", async () => {
    const deadline = new AbortController();
    const removed = vi.spyOn(deadline.signal, "removeEventListener");
    const { body, state } = slowBody(50, 10, 20);
    const reader = body.pipeThrough(guardedClipStreamForTests(1_000_000, deadline.signal)).getReader();
    await reader.read();
    await reader.cancel();
    expect(removed).toHaveBeenCalledWith("abort", expect.any(Function));
    // La cancelación llega a la fuente por la tubería, un poco después.
    for (let i = 0; i < 50 && !state.cancelled; i++) await new Promise((resolve) => setTimeout(resolve, 10));
    expect(state.cancelled).toBe(true);
  });

  it("con Content-Encoding no se reenvía el tamaño (no es el del archivo)", async () => {
    const opened = await openClipStream(`${CDN}/gz.mp4`, {
      fetch: async () => new Response(new Uint8Array(mp4), { headers: { "Content-Length": "10", "Content-Encoding": "gzip" } }),
    });
    expect(opened.length).toBeNull();
    const plain = await openClipStream(`${CDN}/plano.mp4`, {
      fetch: async () => new Response(new Uint8Array(mp4), { headers: { "Content-Length": String(mp4.length) } }),
    });
    expect(plain.length).toBe(String(mp4.length));
    await Promise.all([opened.body.cancel(), plain.body.cancel()]);
    await expect(openClipStream("https://cdn.test/otro.mp4")).rejects.toMatchObject({ status: 404 });
  });

  it("GET …/clip/descargar reenvía el archivo como adjunto (modo local simulado, dirección data:)", async () => {
    await readyForClip();
    const clipId = await sendClip();
    await finish(clipId, () => SAMPLE_VIDEO_URL);
    await as(ana);
    // Fuera del modo simulado, una dirección `data:` no se sirve.
    expect((await descargarRoute(new Request("http://localhost/x"), params(v.id))).status).toBe(404);

    process.env.PRINCIPAL_HIGGSFIELD_FAKE = "1";
    const response = await descargarRoute(new Request("http://localhost/x"), params(v.id));
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("video/mp4");
    expect(response.headers.get("content-disposition")).toBe(
      `attachment; filename="brillomax-nandu-video-${v.id}.mp4"; filename*=UTF-8''brillomax-nandu-video-${v.id}.mp4`,
    );
    const body = Buffer.from(await response.arrayBuffer());
    expect(body).toEqual(Buffer.from(SAMPLE_VIDEO_URL.split(",")[1], "base64"));

    await as(luis);
    expect((await descargarRoute(new Request("http://localhost/x"), params(v.id))).status).toBe(404);
  });
});

// ───────────────────────── Rutas ─────────────────────────

describe("rutas del clip", () => {
  it("presupuesto, generar, aprobar y rechazar con el constructor del clip", async () => {
    await readyForClip();
    await as(luis);
    expect((await presupuestoRoute(new Request("http://localhost/x", { method: "POST" }), params(v.id))).status).toBe(404);

    await as(ana);
    // Sin `deps`: el simulado del modo local.
    process.env.PRINCIPAL_HIGGSFIELD_FAKE = "1";
    const quote = await presupuestoRoute(new Request("http://localhost/x", { method: "POST" }), params(v.id));
    expect(quote.status).toBe(200);
    expect(await quote.json()).toMatchObject({ credits: 0, enough: true, round: 1 });

    // La orden del dueño elimina la confirmación de precio: basta un cuerpo vacío.
    const generated = await generarRoute(post({}), params(v.id));
    expect(generated.status).toBe(202);
    const { generationId } = await generated.json();
    const { rows } = await getPool().query("select kind, status, request from generations where id = $1", [generationId]);
    expect(rows[0]).toMatchObject({ kind: "clip", status: "intent", request: { model: "seedance_2_5", mode: "omni_reference", generateAudio: true } });

    expect((await aprobarRoute(post({ resultId: 123456 }), params(v.id))).status).toBe(404);
    expect((await rechazarRoute(post({ reason: "Se mueve demasiado" }), params(v.id))).status).toBe(409);
  });
});


describe("réplica parcial antes de Genjutsu", () => {
  it("sube únicamente el prefijo solicitado y mantiene un solo clip y el snapshot original", async () => {
    await readyForClip();
    await withModel("hf_mult_motion_control", "hf_mult_motion_control", GENJUTSU_PROMPT);
    const store = new LocalStore(path.join(dir, "replica-store"), Buffer.alloc(32, 1));
    setObjectStoreForTests(store);
    try {
      const original = path.join(dir, "reference-six.mp4");
      ffmpeg(["-f", "lavfi", "-i", "color=c=blue:s=360x640:r=24:d=6", "-c:v", "libx264", "-pix_fmt", "yuv420p", original]);
      await store.putFile("references/partial.mp4", original, { contentType: "video/mp4" });
      await getPool().query("update videos set reference_storage_key = 'references/partial.mp4' where id = $1", [v.id]);
      await getPool().query("update video_analyses set result = $2::jsonb where video_id = $1", [v.id, JSON.stringify({ replicarHastaS: 4 })]);
      const upload = vi.spyOn(fake.port, "uploadMedia");
      const built = await buildClipRequest(ana, await fresh(), deps);
      expect(built.count).toBe(1);
      expect(built.snapshot?.segmentDurationMs).toBe(6000);
      expect(built.request.model).toBe("hf_mult_motion_control");
      expect(built.request.medias[0].value).not.toBe("ref-media");
      const file = upload.mock.calls.map((call) => call[1]).find((file) => file.filename.includes("hasta-4000"))!;
      expect(file).toBeDefined();
      const cropped = path.join(dir, "uploaded-prefix.mp4");
      fs.writeFileSync(cropped, file.bytes);
      const probe = spawnSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "default=nw=1:nk=1", cropped]);
      expect(Number(probe.stdout.toString())).toBeCloseTo(4, 1);
      expect(built.request.prompt).toContain("0 to 4s");
      // La preparación original sigue siendo válida; no se modifica por el alcance de generación.
      expect((await fresh()).segmentDurationMs).toBe(6000);
      await getPool().query("update video_analyses set result = '{}'::jsonb where video_id = $1", [v.id]);
      const full = await buildClipRequest(ana, await fresh(), deps);
      expect(full.request.medias[0].value).toBe("ref-media");
      expect(full.count).toBe(1);
    } finally {
      setObjectStoreForTests(undefined);
    }
  });
});

describe("el sonido de la escena en Seedance (orden de Emmanuel, 30/11/2026)", () => {
  it("pide el sonido de lo que pasa, las voces en el idioma del anuncio y nada de música", () => {
    expect(seedanceSound("de")).toContain("Any spoken words are in German.");
    expect(seedanceSound("fr")).toContain("Any spoken words are in French.");
    expect(seedanceSound("de")).toContain("No background music");
    expect(seedanceSound("??")).toContain("Sound:");
  });
});


describe("caso 329: envío de las tres generaciones", () => {
  it("envía tres piezas sin solaparse y las incluye en el spec en orden", async () => {
    const approvedOpening = await readyForClip();
    await withModel("hf_mult_motion_control", "hf_mult_motion_control", GENJUTSU_PROMPT);
    const store = new LocalStore(path.join(dir, "replica-329-store"), Buffer.alloc(32, 1));
    setObjectStoreForTests(store);
    // La búsqueda de Pinterest se prueba por separado; aquí aislamos el envío a Higgsfield.
    const requirePins = vi.spyOn(pinterest329, "requirePinterestRefs").mockResolvedValue();
    const pins = vi.spyOn(pinterest329, "readyPinterestRefs").mockResolvedValue([]);
    const opening = vi.spyOn(opening329, "correctionOpening").mockResolvedValue("body-start-adapted");
    const crops = vi.spyOn(ffmpeg329, "spliceVideoRanges");
    const upload = vi.spyOn(fake.port, "uploadMedia");
    try {
      const original = path.join(dir, "reference-329.mp4");
      ffmpeg(["-f", "lavfi", "-i", "color=c=blue:s=360x640:r=24:d=15.75", "-c:v", "libx264", "-pix_fmt", "yuv420p", original]);
      await store.putFile("references/329.mp4", original, { contentType: "video/mp4" });
      await getPool().query("update videos set kind='replicar', reference_duration_ms=15750, segment_duration_ms=15750, cuts_ms='[6042,6583,7125,8625,12583]'::jsonb, reference_storage_key='references/329.mp4' where id=$1", [v.id]);
      await getPool().query("update video_analyses set result=$2::jsonb where video_id=$1", [v.id, JSON.stringify(replica329Analysis())]);
      const ids: number[] = [];
      for (const kind of ["clip", "clip:1", "clip:2"] as const) {
        const { generationId } = await requestGeneration(ana, v.id, kind, {}, deps);
        ids.push(generationId);
        await submitGeneration(generationId, deps);
        await finish(generationId, () => `${CDN}/case-329-${kind.replace(":", "-")}.mp4`);
      }
      const requests = fake.calls.filter(c => c.method === "submitVideo").map(c => (c.args as { request: HfVideoRequest }).request);
      expect(requests.map(r => r.model)).toEqual(["hf_mult_motion_control", "seedance_2_5", "seedance_2_5"]);
      const { rows } = await getPool().query("select kind, request from generations where id=any($1::int[]) order by id", [ids]);
      expect(rows.map(r => r.kind)).toEqual(["clip", "clip:1", "clip:2"]);
      expect(rows.every(row => !row.request.correctionSplice)).toBe(true);
      expect(crops.mock.calls.map(call => call[2])).toEqual([[{ startMs: 6042, endMs: 12583 }], [{ startMs: 0, endMs: 6042 }]]);
      expect(requests[2].medias).toContainEqual({ role: "start_image", value: approvedOpening });
      expect(requests[1].prompt).toContain("Segment tail, 0–3.167");
      expect(requests[1].prompt).not.toContain("Segment body");
      expect(opening).toHaveBeenCalledWith(expect.anything(), expect.anything(), { startMs: 6042, endMs: 12583 }, expect.stringContaining("variante"), expect.anything(), deps, { referenceFrame: true });
      // Vídeo 6 de BecherWacht: con la duración recortada al tramo, la imagen auxiliar daba «El gancho ha cambiado».
      expect(opening.mock.calls[0][1]).toMatchObject({ segmentDurationMs: 15750 });
      expect(requests[0].medias.some(m => m.value === "body-start-adapted")).toBe(true);
      expect(requests[0].prompt).toContain("replicated body 6.042–12.583");
      const cropped = upload.mock.calls.map(call => call[1]).find(file => file.filename.includes("hasta-6541"))!;
      expect(cropped).toBeDefined();
      const file = path.join(dir, "body-329.mp4"); fs.writeFileSync(file, cropped.bytes);
      const probe = spawnSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "default=nw=1:nk=1", file]);
      expect(Number(probe.stdout.toString())).toBeCloseTo(6.541, 1);
      const spec = await currentSpec(v.id);
      const completed = await getPool().query("select generation_id, job_id from generation_results where generation_id=any($1::int[])", [ids]);
      const jobFor = (id: number) => completed.rows.find(row => row.generation_id === id).job_id;
      expect(spec.clips.map(c => c.jobId)).toEqual([jobFor(ids[2]), jobFor(ids[0]), jobFor(ids[1])]);
      expect(spec.clips.map(c => c.trim)).toEqual([{ fromS: 0, toS: 6.042 }, { fromS: 0, toS: 6.541 }, { fromS: 0, toS: 3.167 }]);
      expect(spec.hookMs).toBe(6042);
      const extra = await getPool().query("insert into generations (video_id,user_id,kind,round,status,count,quoted_credits,request) values ($1,$2,'clip:3',1,'done',1,0,'{}') returning id", [v.id, ana.id]);
      await getPool().query('insert into generation_results (generation_id,"index",job_id,url,ok) values ($1,0,$2,$3,true)', [extra.rows[0].id, "unused-329", `${CDN}/unused-329.mp4`]);
      await expect(currentSpec(v.id)).rejects.toThrow("fuera del montaje: clip:3");
      expect(requests[2].medias.some(m => m.role === "image_references")).toBe(true);
    } finally {
      requirePins.mockRestore(); pins.mockRestore(); opening.mockRestore(); crops.mockRestore();
      setObjectStoreForTests(undefined);
    }
  });
});


describe("caso 335: concepto del gancho sin cierre generado", () => {
  it("usa la escena y sus etiquetas, corta la referencia y monta solo apertura y réplica", async () => {
    const approvedOpening = await readyForClip();
    await withModel("hf_mult_motion_control", "hf_mult_motion_control", GENJUTSU_PROMPT);
    const store = new LocalStore(path.join(dir, "replica-335-store"), Buffer.alloc(32, 1));
    setObjectStoreForTests(store);
    const opening = vi.spyOn(opening329, "correctionOpening").mockResolvedValue("body-start-335");
    const crops = vi.spyOn(ffmpeg329, "spliceVideoRanges");
    try {
      const original = path.join(dir, "reference-335.mp4");
      ffmpeg(["-f", "lavfi", "-i", "color=c=blue:s=360x640:r=24:d=12.75", "-c:v", "libx264", "-pix_fmt", "yuv420p", original]);
      await store.putFile("references/335.mp4", original, { contentType: "video/mp4" });
      await getPool().query("update videos set kind='replicar', reference_duration_ms=12750, segment_duration_ms=12750, cuts_ms='[3467,5450,6800,8500,10500]'::jsonb, reference_storage_key='references/335.mp4' where id=$1", [v.id]);
      await getPool().query("update video_analyses set result=$2::jsonb where video_id=$1", [v.id, JSON.stringify(replica335Analysis())]);
      await expect(requestGeneration(ana, v.id, "clip:1", {}, deps)).rejects.toThrow();
      for (const kind of ["clip", "clip:2"] as const) {
        const { generationId } = await requestGeneration(ana, v.id, kind, {}, deps);
        await submitGeneration(generationId, deps);
        await finish(generationId, () => `${CDN}/case-335-${kind.replace(":", "-")}.mp4`);
      }
      const requests = fake.calls.filter(c => c.method === "submitVideo").map(c => (c.args as { request: HfVideoRequest }).request);
      const hook = requests[1];
      expect(hook.prompt).toContain('in a Starbucks in Berlin');
      expect(hook.prompt).toContain('Eins, Zwei, Drei');
      expect(hook.prompt).toMatch(/@Image\d+ in a Starbucks/);
      expect(hook.prompt).toMatch(/covers @Image\d+ with a green towel/);
      expect(hook.prompt).not.toMatch(/\{(?:PERSON|ARTICLE)/);
      expect(hook.prompt).not.toContain(GENJUTSU_PROMPT);
      expect(hook.medias).toContainEqual({ role: "start_image", value: approvedOpening });
      expect(crops.mock.calls.map(call => call[2])).toEqual([[{ startMs: 5450, endMs: 12750 }], [{ startMs: 0, endMs: 3467 }]]);
      // Una generación errónea anterior de clip:1 tampoco entra en el montaje vigente.
      const obsolete = await getPool().query("insert into generations (video_id,user_id,kind,round,status,count,quoted_credits,request) values ($1,$2,'clip:1',1,'done',1,0,'{}') returning id", [v.id, ana.id]);
      await getPool().query('insert into generation_results (generation_id,"index",job_id,url,ok) values ($1,0,$2,$3,true)', [obsolete.rows[0].id, "obsolete-335", `${CDN}/obsolete-335.mp4`]);
      const spec = await currentSpec(v.id);
      expect(spec.clips.map(c => c.trim)).toEqual([{ fromS: 0, toS: 5.45 }, { fromS: 0, toS: 7.3 }]);
      expect(spec.clips).toHaveLength(2);
    } finally {
      opening.mockRestore(); crops.mockRestore(); setObjectStoreForTests(undefined);
    }
  });
});
