import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PromptEditor } from "@/components/videos/prompt-editor";
import { PinterestRefs } from "@/components/videos/pinterest-refs";
import { spawnSync } from "node:child_process";
import { eq } from "drizzle-orm";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import "@/jobs/video-jobs";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createFakeHiggsfield, type FakeHiggsfield } from "@/connectors/higgsfield/fake";
import { getDb, getPool, schema } from "@/db/client";
import { stopWorker } from "@/jobs/boss";
import { createGateway } from "@/llm/gateway";
import { setObjectStoreForTests } from "@/lib/object-store";
import { agentHeartbeat, appendTaskChunk, claimTask, createAgentToken, finishTask } from "@/server/agent";
import type { AuthUser } from "@/server/auth";
import { addProductPhoto } from "@/server/photos";
import { candidatesOf, searchPins, type PinCandidate } from "@/server/pinterest-searches";
import type { Product } from "@/server/products";
import { seedRules } from "@/server/rules";
import { buildFrameRequest, rejectFrame } from "@/server/videos/frame";
import { finalizeGeneration, requestGeneration, submitGeneration, type GenDeps } from "@/server/videos/generations";
import { imageManifest } from "@/server/videos/manifest";
import { placePhotoQuestions, savePlacePhoto } from "@/server/videos/foto-sitio";
import {
  PINTEREST_PENDING,
  readyPinterestRefs,
  requirePinterestRefs,
  addApprovedToBank,
  basePromptShaOf,
  dropUnresolved,
  phoneShapedFirst,
  runPinterest,
  seedReferenceBank,
  storePinterestImage,
  sweepPinterest,
  withPinterestRoles,
  type PinterestDeps,
} from "@/server/videos/pinterest";
import { createVariant } from "@/server/variants";
import { createVideo, getVideoFor, manifestRefsFor, updateVideoChoices, videoView, type Video } from "@/server/videos/videos";
import { fakeMessages } from "./helpers/fake-llm";
import { makeProduct, makeUser, seedanceByDefault } from "./helpers/fixtures";
import { truncateAll } from "./helpers/global-setup";

/**
 * Regla fija del dueño (23/11/2026): la imagen inicial lleva SIEMPRE referencias de Pinterest,
 * también al regenerar; solo una referencia de entorno puesta a mano lo evita. Sin red: Pinterest,
 * las fotos y Claude van simulados; las imágenes son JPEG de verdad (ffmpeg).
 */

const PROMPT = "Image 1 sets the composition and the framing. The woman is the person from image 2. She holds the machine from image 3.";

let dir: string;
let jpeg: Buffer;
let fake: FakeHiggsfield;
let deps: GenDeps;
let ana: AuthUser;
let producto: Product;
let v: Video;
const ids = { avatar: 0, articulo: 0, entorno: 0 };
const bank: string[] = [];

function makeImage(name: string, color: string): Buffer {
  const file = path.join(dir, name);
  const made = spawnSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", `color=c=${color}:s=360x640`, "-frames:v", "1", file]);
  if (made.status !== 0) throw new Error(made.stderr.toString());
  return fs.readFileSync(file);
}

/** Una respuesta del buscador de Pinterest como la de su web, con pines, un vídeo y un anuncio. */
function pinterestResponse(n: number, prefix = "a"): unknown {
  const pin = (i: number) => ({
    type: "pin",
    id: `${prefix}${i}`,
    grid_title: `Salón ${i}`,
    images: {
      "236x": { url: `https://i.pinimg.com/236x/${prefix}${i}.jpg` },
      "474x": { url: `https://i.pinimg.com/474x/${prefix}${i}.jpg` },
      "736x": { url: `https://i.pinimg.com/736x/${prefix}${i}.jpg` },
      orig: { url: `https://i.pinimg.com/originals/${prefix}${i}.jpg`, width: 1080, height: 1440 },
    },
  });
  return {
    resource_response: {
      data: {
        results: [
          { type: "story", id: "x" },
          { ...pin(99), videos: { video_list: {} } },
          { ...pin(98), is_promoted: true },
          ...Array.from({ length: n }, (_, i) => pin(i + 1)),
        ],
      },
    },
  };
}

const SCENE = {
  place: "salón con decoración navideña",
  season: "Navidad",
  light: "lámparas cálidas de tarde y luces del árbol",
  style: "casa alemana normal y habitada",
  needs: "sofá y mesa baja con sitio para las manos",
  queries: ["Wohnzimmer Weihnachten Sofa Handyfoto", "christmas living room sofa real home"],
  namedPlace: null,
};

const COMPOSED = {
  productVisible: false,
  packagingVisible: false,
  effectVisible: false,
  effectPrompt: null,
  composition:
    "Use image 1 ONLY for the exact opening action and foreground arrangement: first-person view, two hands holding the round wrapped gift at 45 percent of frame width. Replace all original living room scenery with the exact living room in image {ROOM}. Do not copy the source shelves and mantel.",
  identity: "The hands and forearms are those of the woman in image {AVATAR} and only her, with fine creases and short natural nails.",
  product: "Do not show the ice cream maker at this opening; the gift stays wrapped and nothing is revealed.",
  environment:
    "Reference image {ROOM} is the EXACT requested background, not an inspiration. Preserve its fireplace with red stockings in the centre, lit tree on the LEFT and television above the fireplace. Camera is lying on the foreground bed looking into this same room. Never raise the camera just to fit the whole room.",
  lighting: "Match the actual warm practical light of the fireplace and the tree lights in reference image {ROOM}, with soft contact shadows on the paper.",
};

/** Claude simulado: primero la escena y las consultas, después la elección (candidatas 3 y 1). */
function gatewayFor(picks: Array<{ n: number; reason: string }> = [{ n: 3, reason: "Salón real de móvil con árbol." }, { n: 1, reason: "Sofá habitado y luz cálida." }]) {
  const { client, calls } = fakeMessages([
    { text: JSON.stringify(SCENE), usage: { inputTokens: 3000, outputTokens: 300 } },
    { text: JSON.stringify({ picks, rejected: "Las demás son de catálogo." }), usage: { inputTokens: 20000, outputTokens: 200 } },
    { text: JSON.stringify(COMPOSED), usage: { inputTokens: 20000, outputTokens: 900 } },
  ]);
  return { gateway: createGateway({ client }), calls };
}

function pinterestDeps(extra: Partial<PinterestDeps> = {}): PinterestDeps {
  const search: PinterestDeps["search"] = async (query) => ({
    status: "ready",
    via: "servidor",
    candidates: candidatesOf(pinterestResponse(4, query.startsWith("Wohn") ? "de" : "en")),
  });
  return { search, fetchImage: async () => jpeg, ...gatewayFor(), ...extra };
}

async function analysed(videoId: number): Promise<number> {
  const pool = getPool();
  await pool.query("update videos set reference_status = 'ready', reference_media_id = 'ref-1', image_prompt = $2 where id = $1", [videoId, PROMPT]);
  await pool.query("insert into video_frames (video_id, index, time_ms, mime, size, data) values ($1, 0, 0, 'image/jpeg', $2, $3)", [videoId, jpeg.length, jpeg]);
  const { rows } = await pool.query(
    "insert into video_analyses (video_id, version, status, reference_media_id, created_by, result) values ($1, 1, 'done', 'ref-1', $2, $3) returning id",
    [videoId, ana.id, JSON.stringify({ conceptLogic: "Regalo de Navidad en el salón", shots: [{ startS: 0, endS: 2, seen: "Manos con un regalo redondo en un salón navideño", action: "Abre el regalo", onScreenText: "" }] })],
  );
  return Number(rows[0].id);
}

async function runOfVideo(videoId: number) {
  const [run] = await getDb().select().from(schema.videoPinterestRefs).where(eq(schema.videoPinterestRefs.videoId, videoId));
  return run;
}

const pinterestMedias = (request: unknown) =>
  ((request as { medias: Array<{ value: string }> }).medias ?? []).filter((m) => m.value.length > 0);


// Pruebas del flujo de Seedance (antes de poder elegir el modelo del clip).
seedanceByDefault();
beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "prueba-pinterest-"));
  jpeg = makeImage("foto.jpg", "orange");
});

afterAll(async () => {
  fs.rmSync(dir, { recursive: true, force: true });
  setObjectStoreForTests(undefined);
  await stopWorker();
});

beforeEach(async () => {
  await truncateAll();
  await seedRules();
  // Sin almacén: las fotos van a la base de datos (en la nube van al almacén).
  setObjectStoreForTests(null);
  fake = createFakeHiggsfield();
  const fakeFetch = (async () => new Response(new Uint8Array(jpeg), { status: 200, headers: { "Content-Type": "image/jpeg" } })) as typeof fetch;
  deps = { higgsfield: fake.port, fetch: fakeFetch };
  ana = await makeUser("dueno");
  producto = await makeProduct(ana, { name: "EisWerk" });
  ids.articulo = (await addProductPhoto(ana, producto.id, jpeg, "articulo")).id;
  ids.avatar = (await addProductPhoto(ana, producto.id, Buffer.concat([jpeg, Buffer.from("avatar")]), "avatar")).id;
  ids.entorno = (await addProductPhoto(ana, producto.id, Buffer.concat([jpeg, Buffer.from("entorno")]), "entorno")).id;
  // Banco de aprobadas: tres fotos distintas (verde, azul y blanca).
  bank.length = 0;
  for (const [code, color, description] of [
    ["R01", "green", "POV sofá, manta, taza, perro, TV y árbol"],
    ["R24", "blue", "Cocina blanca con isla, ventana y decoración navideña"],
    ["R36", "white", "POV sofá con piernas, TV, chimenea y árbol"],
  ] as const) {
    const sha256 = await storePinterestImage(makeImage(`${code}.jpg`, color), { url: `banco:${code}`, pinId: code, width: null, height: null });
    await getDb().insert(schema.referenceBank).values({ sha256, code, description, accounts: ["EISWERK"], source: "aprobada_manual" });
    bank.push(sha256);
  }
  v = await createVideo(ana, producto.id);
  await updateVideoChoices(ana, v.id, { avatarPhotoId: ids.avatar });
  await analysed(v.id);
  v = await getVideoFor(ana, v.id);
});

describe("lo que devuelve Pinterest", () => {
  it("se queda solo con pines de foto (sin vídeos, anuncios ni historias) y sus direcciones de i.pinimg.com", () => {
    const pins = candidatesOf(pinterestResponse(3));
    expect(pins.map((p) => p.pinId)).toEqual(["a1", "a2", "a3"]);
    expect(pins[0]).toMatchObject({ imageUrl: "https://i.pinimg.com/originals/a1.jpg", thumbUrl: "https://i.pinimg.com/474x/a1.jpg", width: 1080 });
  });

  it("una página que no es del buscador cuenta como bloqueo", () => {
    expect(() => candidatesOf({ resource_response: { error: "Invalid Resource Request" } })).toThrow();
  });
});

describe("el papel de las fotos en el prompt", () => {
  it("van al final del manifiesto, con su número real, y el prompt dice para qué sirven", () => {
    const manifest = imageManifest({ ...v, environmentPhotoId: null }, { photos: [], variant: null, avatar: null, pinterest: ["a".repeat(64), "b".repeat(64)] });
    expect(manifest.map((m) => m.role)).toEqual(["composicion", "pinterest", "pinterest"]);
    const prompt = withPinterestRoles(PROMPT, manifest);
    // Una sola referencia principal de entorno por toma; la otra, solo textura (auditoría del 29/11/2026).
    expect(prompt).toContain("image 2 is a real everyday phone photo of this kind of place, chosen and approved by the owner as the main environment reference");
    expect(prompt).toContain("The place IS the place in image 2:");
    expect(prompt).toContain("image 3 is realism reference only for photographic texture");
    expect(prompt).not.toContain("image 2 and image 3");
    expect(prompt).toContain("Do not copy any person, face, text, logo, watermark");
  });

  it("con una referencia de entorno puesta a mano, no entra ninguna de Pinterest", async () => {
    await updateVideoChoices(ana, v.id, { environmentPhotoId: ids.entorno });
    v = await getVideoFor(ana, v.id);
    const refs = await manifestRefsFor(ana, v);
    const manifest = imageManifest(v, { ...refs, pinterest: ["a".repeat(64)] });
    expect(manifest.some((m) => m.role === "pinterest")).toBe(false);
    expect(manifest.at(-1)?.role).toBe("entorno");
  });
});

describe("la imagen inicial lleva siempre referencias de Pinterest", () => {
  it("sin referencia a mano: espera, busca en Pinterest con los filtros del dueño, elige sola con visión y las adjunta", async () => {
    // Antes de tenerlas, la imagen no se pide.
    await expect(buildFrameRequest(ana, v, deps)).rejects.toMatchObject({ status: 409, message: PINTEREST_PENDING });
    const run = await runOfVideo(v.id);
    expect(run.status).toBe("pending");

    const searched: string[] = [];
    const { gateway, calls } = gatewayFor();
    const base = pinterestDeps().search!;
    await runPinterest(run.id, pinterestDeps({ gateway, search: async (query, opts) => (searched.push(query), base(query, opts)) }));
    expect(searched).toEqual(SCENE.queries); // orden del dueño (24/11): se busca siempre en Pinterest
    const done = await runOfVideo(v.id);
    expect(done.status).toBe("ready");
    const refs = done.refs as Array<{ pinId: string; reason: string; sha256: string }>;
    // El gateway devuelve dos elecciones, pero solo se guarda la primera.
    expect(refs.map((r) => r.pinId)).toEqual(["de3"]);
    expect(refs[0].reason).toBe("Salón real de móvil con árbol.");
    // Claude miró con visión las 8 candidatas y el fotograma, con sus medidas; con los filtros del dueño.
    const content = calls[1].messages[0].content as Array<{ type: string; text?: string }>;
    expect(content.filter((b) => b.type === "image")).toHaveLength(9);
    expect(content.some((b) => b.text?.includes("1080×1440 px"))).toBe(true);
    expect(JSON.stringify(calls[0])).toContain("hechas con iPhone, verticales y orgánicas");
    expect(JSON.stringify(calls[1])).toContain("es cuadrada u horizontal");
    expect(await readyPinterestRefs(v.id)).toHaveLength(1);

    const { request } = await buildFrameRequest(ana, await getVideoFor(ana, v.id), deps);
    const image = request as { prompt: string; medias: Array<{ value: string }> };
    // Orden del método aprobado: composición, sala, avatar; el artículo no se ve en esta toma y no va.
    expect(image.medias).toHaveLength(3);
    const view = await videoView(ana, v.id);
    expect(view.imageManifest.map((m) => m.role)).toEqual(["composicion", "pinterest", "avatar"]);
    // El prompt reescrito con el método aprobado: sala 2, avatar 3.
    expect(image.prompt).toContain("Replace all original living room scenery with the exact living room in image 2.");
    expect(image.prompt).toContain("Reference image 2 is the EXACT requested background, not an inspiration.");
    expect(image.prompt).toContain("the woman in image 3 and only her");
    expect(image.prompt).toContain("When a room, space or environment reference is supplied, its observed lighting is the primary authority");
    expect(image.prompt).not.toContain("realism reference");
    expect(image.prompt).toContain("NEGATIVE: no source captions");
    expect(image.prompt).not.toContain("{ROOM}");
    // La escala real obligatoria añade un párrafo incluso cuando las medidas son desconocidas.
    expect(image.prompt).toContain("Real product dimensions: unknown (tamaño desconocido)");
    expect(image.prompt.split("\n\n")).toHaveLength(8);
    const uploaded = fake.calls.filter((c) => c.method === "uploadMedia").map((c) => (c.args as { filename: string }).filename);
    // Solo se sube la candidata elegida.
    expect(uploaded.filter((name) => name.startsWith("pinterest-"))).toHaveLength(1);
  });

  it("una búsqueda antigua con dos fotos solo adjunta la primera; conserva el realismo subido a mano", async () => {
    await requirePinterestRefs(v.id).catch(() => {});
    await runPinterest((await runOfVideo(v.id)).id, pinterestDeps());
    const run = await runOfVideo(v.id);
    const first = (run.refs as Array<{ sha256: string }>)[0];
    const oldSecond = { ...first, sha256: bank[0], sourceUrl: "https://pinterest.test/old-second" };
    await getDb().update(schema.videoPinterestRefs).set({ refs: [first, oldSecond] }).where(eq(schema.videoPinterestRefs.id, run.id));
    expect(await readyPinterestRefs(v.id)).toEqual([first.sha256]);
    const built = await buildFrameRequest(ana, await getVideoFor(ana, v.id), deps);
    expect((await videoView(ana, v.id)).imageManifest.filter((m) => m.role === "pinterest")).toHaveLength(1);
    expect(built.request.prompt).not.toContain("realism reference");

    await getDb().update(schema.videoPinterestRefs).set({ refs: [first, oldSecond, { ...oldSecond, sourceUrl: "subida-a-mano" }] }).where(eq(schema.videoPinterestRefs.id, run.id));
    expect(await readyPinterestRefs(v.id)).toEqual([first.sha256, bank[0]]);
    const manual = await buildFrameRequest(ana, await getVideoFor(ana, v.id), deps);
    expect((await videoView(ana, v.id)).imageManifest.filter((m) => m.role === "pinterest")).toHaveLength(2);
    // La subida a mano sí se adjunta (su párrafo lo escribe el prompt con sala cuando la búsqueda ya la trae).
    expect((manual.request as { medias: unknown[] }).medias.length).toBeGreaterThan((built.request as { medias: unknown[] }).medias.length);
  });

  it("lo que él aprueba alimenta el banco: su referencia puesta a mano pasa a las aprobadas", async () => {
    await updateVideoChoices(ana, v.id, { environmentPhotoId: ids.entorno });
    await addApprovedToBank(ana, v.id);
    await addApprovedToBank(ana, v.id);
    const added = await getDb().select().from(schema.referenceBank).where(eq(schema.referenceBank.code, `V${v.id}`));
    expect(added).toHaveLength(1);
    expect(added[0]).toMatchObject({ source: "aprobada_en_lote", accounts: ["EISWERK"] });
  });

  it("el banco se siembra con las aprobadas del sistema anterior, sin repetir", async () => {
    await getDb().delete(schema.referenceBank);
    const first = await seedReferenceBank();
    expect(first).toBe(44);
    expect(await seedReferenceBank()).toBe(0);
    const codes = (await getDb().select({ code: schema.referenceBank.code }).from(schema.referenceBank)).map((r) => r.code);
    // Fuera las que no son sitios (R03, R19, R42) y las que él rechazó (R07, R08).
    for (const out of ["R03", "R07", "R08", "R19", "R42"]) expect(codes).not.toContain(out);
  });

  it("con referencia a mano en el vídeo: no busca en Pinterest y genera con la suya", async () => {
    await updateVideoChoices(ana, v.id, { environmentPhotoId: ids.entorno });
    v = await getVideoFor(ana, v.id);
    const { request } = await buildFrameRequest(ana, v, deps);
    expect(pinterestMedias(request)).toHaveLength(4); // composición, avatar, artículo, entorno
    expect((request as { prompt: string }).prompt).not.toContain("Pinterest");
    expect(await getDb().select().from(schema.videoPinterestRefs)).toHaveLength(0);
  });

  it("al regenerar una imagen rechazada, también van las de Pinterest", async () => {
    await requirePinterestRefs(v.id).catch(() => {});
    await runPinterest((await runOfVideo(v.id)).id, pinterestDeps());
    v = await getVideoFor(ana, v.id);

    const first = await requestGeneration(ana, v.id, "frame", { expectedCredits: 999 }, deps);
    await submitGeneration(first.generationId, deps);
    for (const jobId of Object.keys(fake.state.jobs)) {
      fake.state.jobs[jobId] = { jobId, status: "done", failure: null, error: null, urls: [`https://cdn.test/${jobId}.png`] };
    }
    await finalizeGeneration(first.generationId, deps);
    await rejectFrame(ana, v.id, "Se ve falsa, poco realista");
    // El rechazo del dueño rehace la escena (con su motivo como corrección).
    expect(await getDb().select().from(schema.videoPinterestRefs).where(eq(schema.videoPinterestRefs.videoId, v.id))).toHaveLength(0);
    await requirePinterestRefs(v.id).catch(() => {});
    await runPinterest((await runOfVideo(v.id)).id, pinterestDeps());

    const second = await requestGeneration(ana, v.id, "frame", { expectedCredits: 999 }, deps);
    const [row] = await getDb().select().from(schema.generations).where(eq(schema.generations.id, second.generationId));
    const request = row.request as { prompt: string; medias: unknown[] };
    expect(row.round).toBe(2);
    expect(request.medias).toHaveLength(3);
    expect(request.prompt).toContain("EXACT requested background");
  });

  it("filtro del dueño: fuera las cuadradas, horizontales y de baja resolución; primero las verticales", () => {
    const c = (pinId: string, width: number | null, height: number | null) => ({ pinId, width, height });
    const kept = phoneShapedFirst([c("cuadrada", 1200, 1200), c("sin", null, null), c("horizontal", 1600, 1000), c("pequeña", 474, 711), c("vertical", 1080, 1920)]);
    expect(kept.map((k) => k.pinId)).toEqual(["vertical", "sin"]);
  });

  it("si Pinterest no da nada válido, el banco hace de respaldo y queda en el registro", async () => {
    await requirePinterestRefs(v.id).catch(() => {});
    const run = await runOfVideo(v.id);
    const { client, calls } = fakeMessages([
      { text: JSON.stringify(SCENE) },
      { text: JSON.stringify({ picks: [{ n: 3, reason: "Salón real de móvil con árbol." }], rejected: "" }) },
      { text: JSON.stringify(COMPOSED) },
    ]);
    // Todo lo que devuelve es horizontal: no pasa el filtro y no llega a la visión.
    const search: PinterestDeps["search"] = async (query) => ({
      status: "ready",
      via: "servidor",
      candidates: candidatesOf(pinterestResponse(4, "h")).map((cand) => ({ ...cand, width: 1600, height: 1000, pinId: `${cand.pinId}-${query.length}` })),
    });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await runPinterest(run.id, pinterestDeps({ gateway: createGateway({ client }), search }));
    expect(warn.mock.calls.flat().join(" ")).toContain("se usa el banco de respaldo");
    warn.mockRestore();
    const done = await runOfVideo(v.id);
    expect(done.status).toBe("ready");
    expect((done.refs as Array<{ pinId: string }>).map((r) => r.pinId)).toEqual(["R36"]);
    expect(JSON.stringify(calls[1])).toContain("usada en EISWERK");
  });

  it("si no elige ninguna (ni en Pinterest ni en el banco), lo vuelve a intentar antes de rendirse", async () => {
    await requirePinterestRefs(v.id).catch(() => {});
    const run = await runOfVideo(v.id);
    const { client } = fakeMessages([{ text: JSON.stringify(SCENE) }, { text: JSON.stringify({ picks: [], rejected: "No." }) }, { text: JSON.stringify({ picks: [], rejected: "No." }) }]);
    vi.spyOn(console, "warn").mockImplementationOnce(() => {});
    await runPinterest(run.id, pinterestDeps({ gateway: createGateway({ client }) }));
    const again = await runOfVideo(v.id);
    expect(again).toMatchObject({ status: "pending", attempts: 1, scene: null });
    expect(again.error).toContain("No se eligió ninguna referencia del banco");
  });
});

describe("el producto funcionando", () => {
  it("la foto «Funcionando» va con el artículo en la imagen (y la caja solo si se ve con el método aprobado)", async () => {
    const working = (await addProductPhoto(ana, producto.id, Buffer.concat([jpeg, Buffer.from("efecto")]), "funcionamiento")).id;
    const refs = await manifestRefsFor(ana, v);
    const normal = imageManifest(v, refs);
    expect(normal.find((m) => m.role === "funcionamiento")?.source).toEqual({ kind: "photo", photoId: working });
    const codex = imageManifest(v, { ...refs, pinterest: [bank[0], bank[1]], approvedMethod: true, packagingHidden: true });
    expect(codex.map((m) => m.role)).toEqual(["composicion", "articulo", "funcionamiento", "pinterest", "avatar", "pinterest"]);
  });
});

describe("el seguimiento", () => {
  it("pone en marcha la búsqueda de los vídeos desglosados que aún esperan imagen (no los de entorno a mano)", async () => {
    const other = await createVideo(ana, producto.id);
    await updateVideoChoices(ana, other.id, { avatarPhotoId: ids.avatar, environmentPhotoId: ids.entorno });
    await analysed(other.id);
    await sweepPinterest(new Date());
    const rows = await getDb().select().from(schema.videoPinterestRefs);
    expect(rows.map((r) => r.videoId)).toEqual([v.id]);
    expect(rows[0].status).toBe("pending");
  });
});

describe("si Pinterest no deja a la nube, busca el Mac del dueño", () => {
  const blocked = (async () => new Response("<html>login</html>", { status: 403 })) as typeof fetch;

  it("la consulta pasa al Mac (1.6.0), que entrega la respuesta y queda lista", async () => {
    const { agentId } = await createAgentToken(ana, "Mac de casa");
    await agentHeartbeat(agentId, { version: "1.6.0", ytDlp: "2026.11.01" });
    expect(await searchPins("Wohnzimmer Weihnachten Sofa", { fetch: blocked })).toEqual({ status: "waiting_mac" });

    // Un Mac anterior no se la lleva.
    expect(await claimTask(agentId, new Date(), { can: ["enlace_medio", "perfil"] })).toBeNull();
    const task = await claimTask(agentId, new Date(), { can: ["enlace_medio", "perfil", "pinterest"] });
    expect(task).toMatchObject({ kind: "pinterest" });
    expect((task as { url: string }).url).toMatch(/^https:\/\/www\.pinterest\.com\/resource\/BaseSearchResource\/get\//);
    const json = Buffer.from(JSON.stringify(pinterestResponse(5)));
    await appendTaskChunk(agentId, task!.taskId, task!.uploadId, 0, json);
    await finishTask(agentId, task!.taskId, { ok: true, uploadId: task!.uploadId, totalBytes: json.length });

    const state = await searchPins("Wohnzimmer Weihnachten Sofa", { fetch: blocked });
    expect(state.status).toBe("ready");
    expect((state as { candidates: PinCandidate[]; via: string }).via).toBe("mac");
    expect((state as { candidates: PinCandidate[] }).candidates).toHaveLength(5);
  });

  it("sin Mac del dueño, la búsqueda falla con el motivo", async () => {
    const state = await searchPins("Küche Weihnachten", { fetch: blocked });
    expect(state.status).toBe("failed");
  });
});

describe("una corrección automática no gasta regeneraciones", () => {
  it("un rechazo con «Corrección automática: …» no cuenta para el máximo de rondas", async () => {
    const { stageOf } = await import("@/server/videos/lote");
    const { SYSTEM_REJECT_PREFIX } = await import("@/server/videos/generations");
    const at = new Date();
    const round = (rejectReason: string | null) => ({ status: "done", rejectReason, finishedAt: at, intentAt: at, error: null });
    const owner = [round("No me gusta"), round("Tampoco"), round("Otra vez no")];
    expect(stageOf(owner, false, at)).toBe("correction");
    expect(stageOf([round("No me gusta"), round("Tampoco"), round(`${SYSTEM_REJECT_PREFIX}alas de mariposa`)], false, at)).toBe("need");
  });
});

describe("paso del efecto del producto (foto «Funcionando»)", () => {
  it("tras la imagen principal se pide sola la edición del efecto, y esa edición se le enseña al dueño sin repetirla sola", async () => {
    const { afterFrameDone, EFFECT_PROMPT_START } = await import("@/server/videos/efecto");
    const { vi } = await import("vitest");
    const working = (await addProductPhoto(ana, producto.id, Buffer.concat([jpeg, Buffer.from("efecto")]), "funcionamiento")).id;
    expect(working).toBeGreaterThan(0);
    // El prompt con sala dice que el efecto se ve y trae el prompt corto del paso.
    const effectPrompt = "Edit image 1. Change only the two glowing projections; draw the exact butterfly wings of image 2. Not feathers.";
    const composed = { ...COMPOSED, productVisible: true, effectVisible: true, effectPrompt };
    const { client } = fakeMessages([
      { text: JSON.stringify(SCENE) },
      { text: JSON.stringify({ picks: [{ n: 3, reason: "Sala." }, { n: 1, reason: "Realismo." }], rejected: "" }) },
      { text: JSON.stringify(composed) },
    ]);
    await requirePinterestRefs(v.id).catch(() => {});
    await runPinterest((await runOfVideo(v.id)).id, pinterestDeps({ gateway: createGateway({ client }) }));
    v = await getVideoFor(ana, v.id);

    vi.stubGlobal("fetch", (async () => new Response(new Uint8Array(jpeg), { status: 200 })) as typeof fetch);
    const finish = async () => {
      for (const jobId of Object.keys(fake.state.jobs)) {
        if (fake.state.jobs[jobId].status !== "done") {
          fake.state.jobs[jobId] = { jobId, status: "done", failure: null, error: null, urls: [`https://cdn.test/${jobId}.png`] };
        }
      }
    };

    // 1. La imagen principal: al terminar, pasa sola al paso del efecto (sin gastar una regeneración).
    const main = await requestGeneration(ana, v.id, "frame", { expectedCredits: 999 }, deps);
    await submitGeneration(main.generationId, deps);
    await finish();
    await finalizeGeneration(main.generationId, deps);
    await afterFrameDone(main.generationId);
    const [mainRow] = await getDb().select().from(schema.generations).where(eq(schema.generations.id, main.generationId));
    expect(mainRow.rejectReason).toBe("Corrección automática: paso del efecto (1)");

    // 2. La ronda siguiente es la edición: image 1 = la imagen principal, image 2 = la foto de funcionamiento.
    const effect1 = await requestGeneration(ana, v.id, "frame", { expectedCredits: 999 }, deps);
    const [e1] = await getDb().select().from(schema.generations).where(eq(schema.generations.id, effect1.generationId));
    const req1 = e1.request as { prompt: string; medias: Array<{ value: string }> };
    expect(req1.prompt.startsWith(EFFECT_PROMPT_START)).toBe(true);
    expect(req1.medias).toHaveLength(2);
    expect(e1.count).toBe(1);
    await submitGeneration(effect1.generationId, deps);
    await finish();
    await finalizeGeneration(effect1.generationId, deps);

    // 3. El resultado del paso del efecto se le enseña al dueño tal cual: sin comprobación ni repetición sola
    // (orden de Emmanuel, 29/11/2026: una imagen por intento y siempre la ve él).
    await afterFrameDone(effect1.generationId);
    const [e1After] = await getDb().select().from(schema.generations).where(eq(schema.generations.id, effect1.generationId));
    expect(e1After.rejectReason).toBeNull();
    expect(await getDb().select().from(schema.generations).where(eq(schema.generations.videoId, v.id))).toHaveLength(2);
    vi.unstubAllGlobals();
  });
});

describe("imágenes de referencia subidas a mano", () => {
  it("se suben, viajan con la tarjeta y el duplicado; un fondo a mano es la sala (sin banco) y al aprobar entra en el banco", async () => {
    const { uploadReference, listReferences } = await import("@/server/videos/referencias");
    const { addVideoToBatch, createBatch, duplicateBatchVideo } = await import("@/server/videos/batches");
    const { addApprovedToBank } = await import("@/server/videos/pinterest");

    const fondo = await uploadReference(makeImage("fondo-a-mano.jpg", "purple"));
    const ropa = await uploadReference(makeImage("ropa-a-mano.jpg", "yellow"));
    expect(fondo.sha256).toMatch(/^[0-9a-f]{64}$/);

    const batch = await createBatch(ana, "Lote con referencias");
    const created = await addVideoToBatch(ana, batch.id, {
      productId: producto.id,
      avatarPhotoId: ids.avatar,
      avatarMode: "elegido",
      references: [
        { sha256: fondo.sha256, role: "fondo" },
        { sha256: ropa.sha256, role: "ropa" },
      ],
    });
    expect(await listReferences(created.id)).toEqual([
      { sha256: fondo.sha256, role: "fondo" },
      { sha256: ropa.sha256, role: "ropa" },
    ]);
    // Una huella que no está subida no vale.
    await expect(
      addVideoToBatch(ana, batch.id, { productId: producto.id, avatarPhotoId: ids.avatar, avatarMode: "elegido", references: [{ sha256: "f".repeat(64), role: "fondo" }] }),
    ).rejects.toMatchObject({ status: 400 });

    // «Duplicar» las conserva.
    const copy = await duplicateBatchVideo(ana, batch.id, created.id);
    expect(await listReferences(copy.id)).toHaveLength(2);

    // Con un fondo a mano no se elige del banco: la sala es la suya y Claude escribe «user-selected».
    await analysed(created.id);
    await requirePinterestRefs(created.id).catch(() => {});
    const [run] = await getDb().select().from(schema.videoPinterestRefs).where(eq(schema.videoPinterestRefs.videoId, created.id));
    const { client, calls } = fakeMessages([
      { text: JSON.stringify(SCENE) },
      { text: JSON.stringify({ ...COMPOSED, environment: "Image {ROOM} is the user-selected room background only, not product identity. Preserve its sofa on the LEFT." }) },
    ]);
    const search = vi.fn(async () => { throw new Error("No debe buscar en Pinterest"); });
    await runPinterest(run.id, pinterestDeps({ gateway: createGateway({ client }), search }));
    expect(search).not.toHaveBeenCalled();
    const [done] = await getDb().select().from(schema.videoPinterestRefs).where(eq(schema.videoPinterestRefs.id, run.id));
    expect(done.status).toBe("ready");
    expect((done.refs as Array<{ sha256: string }>).map((r) => r.sha256)).toEqual([fondo.sha256]);
    expect(calls).toHaveLength(2); // escena y prompt: ninguna llamada para elegir del banco
    const texts = (calls[1].messages[0].content as Array<{ type: string; text?: string }>).filter((b) => b.type === "text").map((b) => b.text).join("\n");
    expect(texts).toContain("TODOS sus objetos uno a uno");
    expect(texts).toContain("Do not remove, replace, rearrange or tidy any object");
    expect(texts).toContain("image {MANUAL1} — la ropa que debe llevar la persona");

    // La imagen: la sala es su fondo y la ropa va adjunta con su papel.
    const video = await getVideoFor(ana, created.id);
    const manifest = imageManifest(video, await manifestRefsFor(ana, video));
    expect(manifest.filter((m) => m.role === "pinterest").map((m) => (m.source as { sha256: string }).sha256)).toEqual([fondo.sha256]);
    expect(manifest.find((m) => m.role === "referencia")?.source).toEqual({ kind: "manual", sha256: ropa.sha256, refRole: "ropa" });
    expect(manifest.find((m) => m.source.kind === "pinterest")?.ownerSelected).toBe(true);
    const built = await buildFrameRequest(ana, video, deps);
    expect(built.request.prompt).toContain("Do not remove, replace, rearrange or tidy any object from image");
    expect(built.request.prompt).toContain("ALL objects it contains");
    expect(built.request.prompt).toContain("characters included: the owner chose this room, so never neutralize, swap or remove them");
    expect(built.request.prompt).not.toContain("neutral content");
    const editor = renderToStaticMarkup(createElement(PromptEditor, { label: "Imagen", value: "", onChange: () => {}, issues: [], manifest, range: [0, 5000] }));
    expect(editor).toContain("Tu imagen de entorno (manda)");
    expect(editor).not.toContain("Referencia de Pinterest");
    const { pinterestView } = await import("@/server/videos/pinterest");
    const pins = await pinterestView(created.id);
    expect(renderToStaticMarkup(createElement(PinterestRefs, { pinterest: pins }))).toContain("Tu imagen de entorno · manda, no se busca en Pinterest");

    // Al aprobar, el fondo subido a mano entra en el banco de aprobadas.
    await addApprovedToBank(ana, created.id);
    const [banked] = await getDb().select().from(schema.referenceBank).where(eq(schema.referenceBank.sha256, fondo.sha256));
    expect(banked).toMatchObject({ source: "aprobada_en_lote", code: `V${created.id}` });
  });

  it("el borrador guarda las imágenes de la tarjeta y del grupo; la tarjeta sin las suyas usa las del grupo", async () => {
    const { serializeDraft, parseDraft, effectiveRefs, newGroup } = await import("@/components/batches/draft");
    const sha = "a".repeat(64);
    const group = { ...newGroup(7), refs: [{ sha256: sha, role: "fondo" as const }] };
    const restored = parseDraft(JSON.parse(JSON.stringify(serializeDraft({ name: "x", autoAnalyze: true, groups: [group], batchId: null }))));
    expect(restored?.groups[0].refs).toEqual([{ sha256: sha, role: "fondo" }]);
    expect(effectiveRefs(group, { refs: [] })).toEqual(group.refs);
    expect(effectiveRefs(group, { refs: [{ sha256: "b".repeat(64), role: "ropa" }] })).toEqual([{ sha256: "b".repeat(64), role: "ropa" }]);
  });
});

describe("sin saldo en la API de Claude", () => {
  it("un 400 por créditos no es «no válida»: queda en espera con aviso claro, sin gastar intentos, y una búsqueda atascada se relanza", async () => {
    const { isNoCredit, NO_CREDIT } = await import("@/llm/gateway");
    expect(isNoCredit(new Error('400 {"type":"error","error":{"type":"invalid_request_error","message":"Your credit balance is too low to access the Anthropic API."}}'), 400)).toBe(true);
    expect(isNoCredit(new Error("400 messages: field required"), 400)).toBe(false);

    await requirePinterestRefs(v.id).catch(() => {});
    const run = await runOfVideo(v.id);
    const { JobPausedError } = await import("@/jobs/steps");
    const broke = { call: async () => Promise.reject(new JobPausedError("saldo")) } as unknown as PinterestDeps["gateway"];
    await expect(runPinterest(run.id, pinterestDeps({ gateway: broke }))).rejects.toBeInstanceOf(JobPausedError);
    const waiting = await runOfVideo(v.id);
    expect(waiting).toMatchObject({ status: "pending", error: NO_CREDIT, attempts: 0 });
    await expect(requirePinterestRefs(v.id)).rejects.toMatchObject({ status: 409, message: NO_CREDIT });

    // Una búsqueda que se quedó «buscando» (pasos agotados) se relanza con un intento nuevo.
    await getDb().update(schema.videoPinterestRefs).set({ status: "searching", error: null, updatedAt: new Date(Date.now() - 60 * 60_000) }).where(eq(schema.videoPinterestRefs.id, run.id));
    await sweepPinterest(new Date());
    expect(await runOfVideo(v.id)).toMatchObject({ status: "pending", attempts: 1 });
  });
});

describe("tienda concreta pedida en la tarjeta", () => {
  it("si se nombra una tienda, no se usa el banco: se busca en Pinterest su interior y el prompt va con la redacción de tienda", async () => {
    await requirePinterestRefs(v.id).catch(() => {});
    const run = await runOfVideo(v.id);
    const scene = { ...SCENE, place: "droguería dm en Alemania", namedPlace: "dm Drogeriemarkt, Alemania", queries: ["dm Drogeriemarkt Filiale innen", "dm Deutschland Regal Innenansicht"] };
    const { client, calls } = fakeMessages([
      { text: JSON.stringify(scene) },
      { text: JSON.stringify({ picks: [{ n: 2, reason: "Interior real de dm con su cartelería." }], rejected: "Las demás no son dm." }) },
      { text: JSON.stringify(COMPOSED) },
    ]);
    const searched: string[] = [];
    const search: PinterestDeps["search"] = async (query) => {
      searched.push(query);
      return { status: "ready", via: "servidor", candidates: candidatesOf(pinterestResponse(3, query.includes("Filiale") ? "dm" : "de")) };
    };
    await runPinterest(run.id, pinterestDeps({ gateway: createGateway({ client }), search }));
    const done = await runOfVideo(v.id);
    expect(done.status).toBe("ready");
    expect(searched).toEqual(scene.queries);
    expect((done.refs as Array<{ pinId: string }>).map((r) => r.pinId)).toEqual(["dm2"]);
    const pickText = (calls[1].messages[0].content as Array<{ type: string; text?: string }>).map((b) => b.text ?? "").join("\n");
    expect(pickText).toContain("El dueño pide este sitio concreto: dm Drogeriemarkt, Alemania");
    const composeText = (calls[2].messages[0].content as Array<{ type: string; text?: string }>).map((b) => b.text ?? "").join("\n");
    expect(composeText).toContain("Store identity for every store shot: dm Drogeriemarkt, Alemania");
    expect(composeText).toContain("exposure authority");
  });

  it("la elección exige reconocer la cadena y el país; si ninguna cumple, busca otra vez con otras consultas", async () => {
    await requirePinterestRefs(v.id).catch(() => {});
    const run = await runOfVideo(v.id);
    const scene = {
      ...SCENE,
      place: "droguería dm en Alemania",
      namedPlace: "dm Drogeriemarkt, Alemania",
      requiredChain: "dm",
      queries: ["dm Deutschland Regal Innenansicht", "dm store interior"],
      retryQueries: ["dm Drogerie Filiale innen", "dm Filiale Berlin"],
    };
    const { client, calls } = fakeMessages([
      { text: JSON.stringify(scene) },
      { text: JSON.stringify({ picks: [], rejected: "No se reconoce dm en ninguna." }) },
      { text: JSON.stringify({ picks: [{ n: 1, reason: "Rótulo de dm y precios en euros." }], rejected: "" }) },
      { text: JSON.stringify(COMPOSED) },
    ]);
    const searched: string[] = [];
    const search: PinterestDeps["search"] = async (query) => {
      searched.push(query);
      return { status: "ready", via: "servidor", candidates: candidatesOf(pinterestResponse(2, `q${searched.length}-`)) };
    };
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await runPinterest(run.id, pinterestDeps({ gateway: createGateway({ client }), search }));
    expect(warn.mock.calls.flat().join(" ")).toContain("se busca otra vez");
    warn.mockRestore();
    expect(searched).toEqual([...scene.queries, ...scene.retryQueries]);
    const done = await runOfVideo(v.id);
    expect(done.status).toBe("ready");
    expect((done.refs as Array<{ pinId: string; query: string }>)[0]).toMatchObject({ pinId: "q3-1", query: "dm Drogerie Filiale innen" });
    const pickText = (calls[1].messages[0].content as Array<{ type: string; text?: string }>).map((b) => b.text ?? "").join("\n");
    expect(pickText).toContain("Cadena que tiene que reconocerse en la foto (rótulo, logo, colores o mobiliario propio): dm.");
    expect(pickText).toContain("País del anuncio:");
    expect(JSON.stringify(calls[1])).toContain("No te quedes con «lo más cercano»");
  });

  it("si tras las dos búsquedas no se reconoce la cadena, último intento: un interior real del país sin otra cadena", async () => {
    await requirePinterestRefs(v.id).catch(() => {});
    const run = await runOfVideo(v.id);
    const scene = { ...SCENE, place: "droguería dm en Alemania", namedPlace: "dm Drogeriemarkt, Alemania", requiredChain: "dm", queries: ["dm Regal innen", "dm store"], retryQueries: ["dm Filiale Berlin"] };
    const none = { text: JSON.stringify({ picks: [], rejected: "No se reconoce dm." }) };
    const { client, calls } = fakeMessages([
      { text: JSON.stringify(scene) },
      none,
      none,
      { text: JSON.stringify({ picks: [{ n: 2, reason: "Droguería alemana real, sin otra cadena." }], rejected: "" }) },
      { text: JSON.stringify(COMPOSED) },
    ]);
    let n = 0;
    const search: PinterestDeps["search"] = async () => ({ status: "ready", via: "servidor", candidates: candidatesOf(pinterestResponse(2, `s${++n}-`)) });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await runPinterest(run.id, pinterestDeps({ gateway: createGateway({ client }), search }));
    expect(warn.mock.calls.flat().join(" ")).toContain("último intento");
    warn.mockRestore();
    const done = await runOfVideo(v.id);
    expect(done.status).toBe("ready");
    expect((done.refs as Array<{ pinId: string }>)[0].pinId).toBe("s1-2");
    const lastText = (calls[3].messages[0].content as Array<{ type: string; text?: string }>).map((b) => b.text ?? "").join("\n");
    expect(lastText).toContain("Último intento");
    expect(lastText).not.toContain("El dueño pide este sitio concreto");
    expect((calls[3].messages[0].content as Array<{ type: string }>).filter((b) => b.type === "image")).toHaveLength(7);
  });
});

describe("no hay ninguna foto real del sitio pedido (lote 224, 02/01/2027)", () => {
  const scene = { ...SCENE, place: "tienda oficial de un club", namedPlace: "FC Bayern Store, Múnich", requiredChain: "FC Bayern Store", queries: ["tienda innen", "tienda store"] };
  const none = { text: JSON.stringify({ picks: [], rejected: "Son fachadas." }) };

  async function exhausted() {
    await requirePinterestRefs(v.id).catch(() => {});
    const run = await runOfVideo(v.id);
    await getPool().query("update video_pinterest_refs set attempts = 2 where id = $1", [run.id]);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await runPinterest(run.id, pinterestDeps({ gateway: createGateway({ client: fakeMessages([{ text: JSON.stringify(scene) }, none, none]).client }) }));
    warn.mockRestore();
    return run.id;
  }

  it("pregunta por la foto, no busca más por detrás y con la que sube sigue, también tras rechazar la imagen", async () => {
    const id = await exhausted();
    expect(await runOfVideo(v.id)).toMatchObject({ status: "failed", attempts: 3, scene: { needsOwnerPhoto: true, namedPlace: scene.namedPlace } });
    const [question, ...rest] = await placePhotoQuestions(v.id);
    expect(rest).toEqual([]);
    expect(question).toMatchObject({ key: "sys:entorno:0", text: expect.stringContaining("FC Bayern Store, Múnich") });
    await getPool().query("update video_pinterest_refs set updated_at = now() - interval '2 hours' where id = $1", [id]);
    await expect(requirePinterestRefs(v.id)).rejects.toMatchObject({ status: 409, message: expect.stringContaining("sube una foto del sitio") });
    expect((await runOfVideo(v.id)).status).toBe("failed");

    const sha256 = await storePinterestImage(makeImage("tienda.jpg", "red"), { url: "subida-a-mano", pinId: "", width: null, height: null });
    const otra = await makeUser("dueno");
    await expect(savePlacePhoto(otra, v.id, { key: question.key, sha256 })).rejects.toMatchObject({ status: 404 });
    await expect(savePlacePhoto(ana, v.id, { key: "sys:entorno:9", sha256 })).rejects.toMatchObject({ status: 409 });
    await expect(savePlacePhoto(ana, v.id, { key: question.key, sha256: "x" })).rejects.toMatchObject({ status: 400 });
    await savePlacePhoto(ana, v.id, { key: question.key, sha256 });
    expect(await placePhotoQuestions(v.id)).toEqual([]);

    const search = vi.fn(async () => { throw new Error("No se busca: ya hay foto suya"); });
    const own = fakeMessages([{ text: JSON.stringify(COMPOSED) }]);
    await runPinterest(id, pinterestDeps({ gateway: createGateway({ client: own.client }), search }));
    const done = await runOfVideo(v.id);
    expect(done).toMatchObject({ status: "ready", refs: [{ sha256, sourceUrl: "subida-a-mano" }] });
    expect(done.framePrompt).toContain("{ROOM}");
    expect(JSON.stringify(own.calls[0])).toContain("Tu imagen de entorno (manda)");
    expect(await readyPinterestRefs(v.id)).toEqual([sha256]);

    // Un rechazo borra la búsqueda: la foto suya se conserva y se vuelve a usar.
    await getPool().query("delete from video_pinterest_refs where video_id = $1", [v.id]);
    await requirePinterestRefs(v.id).catch(() => {});
    const again = fakeMessages([{ text: JSON.stringify(scene) }, { text: JSON.stringify(COMPOSED) }]);
    await runPinterest((await runOfVideo(v.id)).id, pinterestDeps({ gateway: createGateway({ client: again.client }), search }));
    expect(await readyPinterestRefs(v.id)).toEqual([sha256]);
    expect(search).not.toHaveBeenCalled();
  });

  it("un fallo de la red o de Claude no pide foto: se reintenta", async () => {
    await requirePinterestRefs(v.id).catch(() => {});
    await getPool().query("update video_pinterest_refs set status = 'failed', attempts = 3, error = 'La búsqueda falló' where video_id = $1", [v.id]);
    expect(await placePhotoQuestions(v.id)).toEqual([]);
  });
});

describe("referencias del clip de otro entorno, sin otra apertura", () => {
  async function extraPlace(ownerEnvironment: boolean): Promise<void> {
    await getPool().query("update videos set segment_duration_ms = 6000 where id = $1", [v.id]);
    const place = { action: "walk with the product", keepObjects: [], imagePrompt: "", videoPrompt: "Keep the source action." };
    await getPool().query("update video_analyses set result = $2 where video_id = $1", [v.id, JSON.stringify({
      shots: [{ startS: 0 }, { startS: 3 }],
      places: [{ ...place, startS: 0, endS: 3, place: "kitchen", ownerEnvironment: false }, { ...place, startS: 3, endS: 6, place: "living room", ownerEnvironment }],
    })]);
  }

  it("Pinterest termina ready con fotos y sin llamar al escritor del frame", async () => {
    await extraPlace(false);
    await requirePinterestRefs(v.id, 1).catch(() => {});
    const run = await runOfVideo(v.id);
    const { gateway, calls } = gatewayFor();
    await runPinterest(run.id, pinterestDeps({ gateway }));
    const done = await runOfVideo(v.id);
    expect(done).toMatchObject({ tramo: 1, status: "ready", framePrompt: null, basePromptSha: null });
    expect(done.refs).toHaveLength(1);
    expect(calls).toHaveLength(2); // Solo escena y elección: no hay prompt de otra imagen.
  });

  it("el fondo del dueño cubre su sitio, sin buscar ni escribir otra imagen", async () => {
    await extraPlace(true);
    await getDb().insert(schema.videoReferences).values({ videoId: v.id, sha256: bank[0], role: "fondo", position: 0 });
    await requirePinterestRefs(v.id, 1).catch(() => {});
    const run = await runOfVideo(v.id);
    const { client, calls } = fakeMessages([{ text: JSON.stringify(SCENE) }]);
    const search = vi.fn(async () => { throw new Error("El dueño ya eligió su entorno"); });
    await runPinterest(run.id, pinterestDeps({ gateway: createGateway({ client }), search }));
    const done = await runOfVideo(v.id);
    expect(done).toMatchObject({ tramo: 1, status: "ready", framePrompt: null });
    expect(done.refs).toMatchObject([{ sha256: bank[0], sourceUrl: "subida-a-mano" }]);
    expect(search).not.toHaveBeenCalled();
    expect(calls).toHaveLength(1);
  });
});

describe("vídeo 71 (lote 12): el prompt de la imagen describe la variante y nunca manda «image ?»", () => {
  const textOf = (call: unknown) =>
    ((call as { messages: Array<{ content: unknown }> }).messages[0].content as Array<{ type: string; text?: string }>).map((b) => b.text ?? "").join("\n");

  it("con variante, el escritor ve solo la foto de la variante; si describe otro color, se comprueba y se reescribe", async () => {
    await getPool().query("update products set audience = $2, niche = $3, angle = $4 where id = $1", [producto.id, "Ciclistas", "Ciclismo", "Visibilidad nocturna"]);
    const azul = (await addProductPhoto(ana, producto.id, makeImage("azul.jpg", "turquoise"), "articulo")).id;
    const variante = await createVariant(ana, producto.id, { name: "Variante azul", articlePhotoIds: [azul] });
    // La variante ya estaba elegida al desglosar (cambiarla después pide repetir el desglose).
    await getPool().query("update videos set variant_id = $2 where id = $1", [v.id, variante.id]);
    await getPool().query("update video_analyses set variant_id = $2 where video_id = $1", [v.id, variante.id]);
    await requirePinterestRefs(v.id).catch(() => {});
    const run = await runOfVideo(v.id);
    const pink = { ...COMPOSED, productVisible: true, product: "Image {ARTICLE} is the exact selected product: the rounded egg-shaped pink glossy body with a pink cap. Retain its geometry, markings, materials and realistic scale." };
    const blue = { ...pink, product: "Image {ARTICLE} is the exact selected product: the rounded egg-shaped turquoise blue glossy body with a white cap. Retain its geometry, markings, materials and realistic scale." };
    const { client, calls } = fakeMessages([
      { text: JSON.stringify(SCENE) },
      { text: JSON.stringify({ picks: [{ n: 1, reason: "Salón real de móvil." }], rejected: "" }) },
      { text: JSON.stringify(pink) },
      { text: JSON.stringify({ matches: false, problem: "dice pink y la foto de la variante es azul turquesa" }) },
      { text: JSON.stringify(blue) },
      { text: JSON.stringify({ matches: true, problem: null }) },
    ]);
    await runPinterest(run.id, pinterestDeps({ gateway: createGateway({ client }) }));
    const done = await runOfVideo(v.id);
    expect(done.status).toBe("ready");
    expect(calls).toHaveLength(6);
    // El escritor ve solo la foto de la variante (una de artículo, no la de siempre) y se le dice cuál es.
    const compose = textOf(calls[2]);
    for (const call of [calls[0], calls[2]]) {
      expect(textOf(call)).toContain("Público: Ciclistas");
      expect(textOf(call)).toContain("Nicho: Ciclismo");
      expect(textOf(call)).toContain("Ángulo: Visibilidad nocturna");
    }
    expect(compose).toContain("El vídeo usa la variante «Variante azul»");
    expect(compose).toContain("de la variante «Variante azul» (su color y su acabado son los que valen)");
    expect(compose).not.toContain("otra vista del artículo");
    expect(textOf(calls[3])).toContain("rounded egg-shaped pink glossy body");
    expect(textOf(calls[4])).toContain("describía mal el producto de la variante «Variante azul»: dice pink y la foto de la variante es azul turquesa");
    expect(done.framePrompt).toContain("turquoise blue glossy body");
    expect(done.framePrompt).not.toContain("pink");
    expect(done.basePromptSha).toBe(basePromptShaOf(PROMPT, variante.id));
    // El prompt guardado vale para esa variante y se manda con sus números reales.
    const { request } = await buildFrameRequest(ana, await getVideoFor(ana, v.id), deps);
    expect((request as { prompt: string }).prompt).toContain("turquoise blue glossy body");
  });

  it("una etiqueta sin foto quita su frase: nunca «image ?»", async () => {
    await requirePinterestRefs(v.id).catch(() => {});
    const run = await runOfVideo(v.id);
    const composed = {
      ...COMPOSED,
      productVisible: true,
      product: "Image {ARTICLE} is the exact selected product. Image {ARTICLE2} shows the same machine from another view. Retain its geometry, markings, materials and realistic scale.",
    };
    const { client } = fakeMessages([
      { text: JSON.stringify(SCENE) },
      { text: JSON.stringify({ picks: [{ n: 1, reason: "Salón real de móvil." }], rejected: "" }) },
      { text: JSON.stringify(composed) },
    ]);
    await runPinterest(run.id, pinterestDeps({ gateway: createGateway({ client }) }));
    expect((await runOfVideo(v.id)).status).toBe("ready");
    const { request } = await buildFrameRequest(ana, await getVideoFor(ana, v.id), deps);
    const prompt = (request as { prompt: string }).prompt;
    expect(prompt).not.toContain("image ?");
    expect(prompt).not.toContain("\u0000");
    expect(prompt).not.toContain("from another view");
    expect(prompt).toMatch(/Image \d+ is the exact selected product\. Retain its geometry/);
    // Y la función sola: quita solo la frase de la etiqueta sin foto.
    expect(dropUnresolved("A is fine. Image \u0000 shows X. B stays.\n\nC.")).toBe("A is fine. B stays.\n\nC.");
    // Revisión de Codex: comillas o paréntesis al cerrar, y abreviaturas como «e.g.».
    expect(dropUnresolved('Image \u0000 shows another view." Retain the exact geometry.')).toBe("Retain the exact geometry.");
    expect(dropUnresolved("Image \u0000 shows another view (e.g. the cap). Retain the exact geometry.")).toBe("Retain the exact geometry.");
  });
});

describe("tele encendida en el salón navideño (regla del dueño, 26/11/2026)", () => {
  it("la imagen inicial de un salón navideño con tele la pide encendida con una película de Navidad", async () => {
    await requirePinterestRefs(v.id).catch(() => {});
    const run = await runOfVideo(v.id);
    const christmas = { ...COMPOSED, environment: `${COMPOSED.environment} It is a Christmas living room.` };
    const { client, calls } = fakeMessages([
      { text: JSON.stringify(SCENE) },
      { text: JSON.stringify({ picks: [{ n: 1, reason: "Salón real de móvil." }], rejected: "" }) },
      { text: JSON.stringify(christmas) },
    ]);
    await runPinterest(run.id, pinterestDeps({ gateway: createGateway({ client }) }));
    expect(JSON.stringify(calls[2])).toContain("TELE EN UN SALÓN NAVIDEÑO");
    const { request } = await buildFrameRequest(ana, await getVideoFor(ana, v.id), deps);
    const prompt = (request as { prompt: string }).prompt;
    expect(prompt).toContain("The television in this Christmas living room is switched ON, never off or black");
    expect(prompt).toContain("Home Alone");
  });

  it("también si la tele solo se ve en la referencia o en la foto de la sala (el prompt no la nombra)", async () => {
    await requirePinterestRefs(v.id).catch(() => {});
    const run = await runOfVideo(v.id);
    const plain = { ...COMPOSED, environment: "Reference image {ROOM} is the EXACT requested background, not an inspiration. Preserve its sofa on the LEFT and the rug in the centre.", christmasTv: true };
    const { client } = fakeMessages([
      { text: JSON.stringify(SCENE) },
      { text: JSON.stringify({ picks: [{ n: 1, reason: "Salón real de móvil." }], rejected: "" }) },
      { text: JSON.stringify(plain) },
    ]);
    await runPinterest(run.id, pinterestDeps({ gateway: createGateway({ client }) }));
    const { request } = await buildFrameRequest(ana, await getVideoFor(ana, v.id), deps);
    expect((request as { prompt: string }).prompt).toContain("The television in this Christmas living room is switched ON");
  });
});
