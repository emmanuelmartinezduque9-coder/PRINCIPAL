import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import { describe, afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { getDb, schema } from "@/db/client";
import { LocalStore, setObjectStoreForTests } from "@/lib/object-store";
import * as gateway from "@/llm/gateway";
import { LOCAL_USER } from "@/server/auth";
import { ensureLinkMedia } from "@/server/link-media";
import { entregas } from "@/server/panel/descargas";
import { listar, pedir, type Ficha } from "@/server/pilares";
import { existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { montar, rotulos, sustituirPista } from "@/server/pilares/montar";
import { runProgramOutput } from "@/server/media/programs";
import { readMigrationFiles } from "drizzle-orm/migrator";
import { procesar } from "@/server/pilares/worker";
import * as lote from "@/server/videos/lote";
import * as nube from "@/server/videos/montaje-nube";
import { makeProduct, makeUser } from "./helpers/fixtures";
import { truncateAll } from "./helpers/global-setup";
import { makeSampleVideo } from "./helpers/sample-video";

const { videos, edits, editRuns, pilares, songs, panelVideos, linkMedia } = schema;
let dir: string, file: string;
const pedido = { elemento: "app-1", version: 3, tipo: "texto", texto: "  So?! 🥹\nÄÖ ß  " };
beforeAll(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), "pilares-"));
  file = await makeSampleVideo(dir);
  const store = new LocalStore(path.join(dir, "objetos"), Buffer.alloc(32, 1));
  setObjectStoreForTests(store);
  await store.putFile("video.mp4", file, { contentType: "video/mp4" });
});
afterAll(async () => {
  setObjectStoreForTests(undefined);
  await fs.rm(dir, { recursive: true, force: true });
});
it("la migración sigue a numerar canciones", () => {
  const files = readMigrationFiles({ migrationsFolder: "drizzle" });
  const n = files.findIndex(f => f.sql.join("").includes("CREATE TABLE pilares"));
  expect(n).toBeGreaterThan(0);
  expect(files[n].folderMillis).toBeGreaterThan(files[n-1].folderMillis);
});

it("ffmpeg conserva los bytes de vídeo al sustituir la pista", async () => {
  const salida = await sustituirPista(file, file, 0, 6000, dir);
  async function huella(ruta: string, pista: string) {
    const r = await runProgramOutput("ffmpeg", ["-v", "error", "-i", ruta, "-map", pista, "-c", "copy", "-f", "hash", "-"], { timeoutMs: 20000 });
    expect(r.code).toBe(0);
    return r.stdout;
  }
  expect(await huella(salida, "0:v")).toBe(await huella(file, "0:v"));
  expect(await huella(salida, "0:a")).not.toBe(await huella(file, "0:a"));
});

const fuente = ["/System/Library/Fonts/Supplemental/Arial Bold.ttf", "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"].find(x => existsSync(x));
it.skipIf(!fuente || spawnSync("python3", ["-B", "-c", "import numpy,PIL"]).status !== 0)(
  "montaje real de texto con una muestra local y sin proveedores", async () => {
    const carpeta = await fs.mkdtemp(path.join(dir, "montar-"));
    const x = { ms: 6000, clave: "video.mp4" } as Parameters<typeof montar>[0];
    const spec = { version: 2, videoId: 1, origenId: 1, title: "Prueba", kind: "replicar",
      product: { name: "Luz", language: "de" }, clips: [{ role: "clip", jobId: "clip", url: "" }],
      fullMotionMs: 6000, nativeAudio: true, texts: { main: "  Neues Licht?!  ", cta: "CTA" },
      approvedCues: [{ text: "Antes", startS: 0, cta: false }, { text: "CTA", startS: 4, cta: true }] } as Ficha;
    spec.rotulosFijos = rotulos(x, spec, true);
    expect(spec.rotulosFijos[0].texto).toBe(spec.texts.main);
    vi.spyOn(nube, "fontFile").mockResolvedValue(fuente!);
    vi.spyOn(nube, "fetchClip").mockImplementation(async (_, ruta, __, deps) => {
      expect(deps.soloArchivo).toBe(true);
      await fs.copyFile(file, ruta);
    });
    try {
      const salida = await montar(x, spec, carpeta, true);
      expect((await fs.stat(salida)).size).toBeGreaterThan(0);
    } finally {
      vi.restoreAllMocks();
    }
  }, 90000);

describe("con PostgreSQL", () => {
  beforeEach(async () => {
    await truncateAll();
    vi.spyOn(nube, "fontFile").mockResolvedValue("fuente");
    vi.spyOn(nube, "appleEmojiFile").mockResolvedValue(null);
    vi.spyOn(nube, "ejecutarMontador").mockImplementation(async (_, work, ruta) => {
      const ficha = JSON.parse(await fs.readFile(ruta, "utf8"));
      await fs.mkdir(path.join(work, "revision"));
      await fs.writeFile(path.join(work, "resultado.json"), JSON.stringify({ ok: true, autocomprobacion: { ok: true } }));
      const cues = ficha.rotulosFijos.map((r: {texto: string}) => ({ text: r.texto }));
      await fs.writeFile(path.join(work, "revision", "salida - plan-aplicado.json"), JSON.stringify({ textos: { cues } }));
      await fs.copyFile(ficha.clips[0].path, path.join(work, "salida.mp4"));
      return { code: 0, stderr: "", timedOut: false };
    });
    vi.stubGlobal("fetch", vi.fn(() => { throw new Error("No debe salir a la red"); }));
  });
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

  async function preparar() {
    const db = getDb();
    const user = await makeUser("colaborador");
    const product = await makeProduct(user);
    const createdBy = user.id;
    await db.insert(videos).values({ productId: product.id, createdBy, title: "Original", editMainText: "Antes", editStatus: "hecho" });
    const spec = { videoId: 1, product: { name: product.name, language: "de" }, clips: [{ jobId: "topaz", role: "clip", url: "https://example.org" }],
      kind: "replicar", texts: { main: "Antes", cta: "CTA" }, approvedCues: [{ startS: 0, text: "Antes", cta: false }, { startS: 4, text: "CTA", cta: true }] };
    await db.insert(editRuns).values({ videoId: 1, requestedBy: createdBy, spec, status: "done" });
    await db.insert(edits).values({ videoId: 1, taskId: 1, storageKey: "video.mp4", size: 120, durationMs: 6000, version: 3 });
    await db.insert(schema.storedMedia).values({ jobId: "topaz", kind: "video", sourceUrl: "url", status: "done",
      originalKey: "video.mp4", previewKey: "preview", thumbKey: "thumb" });
    await db.insert(panelVideos).values({ slug: "manual", cuenta: product.name, titulo: "Chat", descripcion: "", nota: "", videoKey: "video.mp4",
      portadaKey: "thumb", tamano: 120, duracionMs: 6000, version: 1, huella: "a", createdBy });
    const data = await fs.readFile(file);
    await db.insert(songs).values({ title: "Golpe", durationMs: 6000, startMs: 0, dropMs: 3300, data, size: data.length, mime: "audio/mp4", sha256: "abc", createdBy });
    return user;
  }

  it("deduplica, recupera tras reinicio y publica solo la copia con el texto exacto", async () => {
    const user = await preparar();
    const db = getDb();
    const antes = await db.select().from(videos);
    const [a, b] = await Promise.all([pedir(user, pedido), pedir(user, pedido)]);
    expect(a).toEqual(b);
    await db.update(pilares).set({ estado: "montando", actualizado: new Date(0) });
    await Promise.all([procesar(), procesar()]);
    expect((await listar(user)).pilares).toMatchObject([{ estado: "hecho", elemento: "app-2" }]);
    const [original, copia] = await db.select().from(videos).orderBy(videos.id);
    expect(original).toEqual(antes[0]);
    expect(copia).toMatchObject({ editMainText: pedido.texto, editCtaText: "CTA", autoSince: null, batchId: null });
    expect(await entregas(user)).toHaveLength(3);
    expect(fetch).not.toHaveBeenCalled();
    expect(await db.select().from(schema.generations)).toHaveLength(0);
  });

  it("lee el gancho literal del enlace y descarta el CTA", async () => {
    const user = await preparar();
    const enlace = "https://www.instagram.com/reel/Abc/";
    const medio = await ensureLinkMedia(enlace);
    const rows = ["Das 🥹!", "CTA"].map((texto_original, i) => ({ texto_original, es_cta: !!i, desde_s: i * 3, franja_superior: .1, franja_inferior: .3 }));
    await getDb().update(linkMedia).set({ status: "ready", objectKey: "video.mp4", editCaptions: { original: { rows, durationS: 6, cutsS: [] } } }).where(eq(linkMedia.id, medio!.id));
    const call = vi.fn().mockResolvedValue({ data: { traducido: null } });
    vi.spyOn(gateway, "getGateway").mockReturnValue({ call } as unknown as gateway.LlmGateway);
    await pedir(user, { elemento: "app-1", version: 3, tipo: "texto", enlace });
    await procesar();
    expect((await listar(user)).pilares[0]).toMatchObject({ estado: "hecho", detalle: "Das 🥹!" });
  });

  it("conserva rótulos y pasa el golpe al montador sin red", async () => {
    const user = await preparar();
    await pedir(user, { elemento: "app-1", version: 3, tipo: "audio", cancionId: 1 });
    await procesar();
    const [run] = await getDb().select().from(editRuns).where(eq(editRuns.videoId, 2));
    expect(run.spec as Ficha).toMatchObject({ song: { dropMs: 3300 }, texts: { main: "Antes", cta: "CTA" } });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("rechaza texto y sitio en chat, detecta canción corta y permite reintentar con ffmpeg", async () => {
    const user = await preparar();
    const chat = { elemento: "chat-1", version: 1 };
    await expect(pedir(user, { ...pedido, ...chat })).rejects.toThrow(/grabado/);
    await expect(pedir(user, { ...chat, tipo: "sitio", sitio: "Lidl" })).rejects.toThrow(/chat/);
    await getDb().update(songs).set({ startMs: 1000 });
    const { id } = await pedir(user, { ...chat, tipo: "audio", cancionId: 1 });
    await procesar();
    expect((await listar(user)).pilares[0].error).toContain("dura menos");
    await getDb().update(songs).set({ startMs: 0 });
    await pedir(user, { reintentar: id });
    await procesar();
    expect((await listar(user)).pilares[0]).toMatchObject({ estado: "hecho", elemento: "chat-2" });
    expect(nube.ejecutarMontador).not.toHaveBeenCalled();
  });

  it("aplica los permisos de descargas y exige la versión vigente", async () => {
    const user = await preparar();
    const otro = await makeUser("colaborador");
    await pedir(user, pedido);
    expect(await listar(otro)).toEqual({ cuentas: [], pilares: [] });
    await expect(pedir(otro, pedido)).rejects.toThrow(/disponible/);
    await expect(pedir(otro, { reintentar: 1 })).rejects.toThrow(/encuentro/);
    await expect(pedir(user, { ...pedido, version: 1 })).rejects.toThrow(/cambiado/);
    expect((await listar(LOCAL_USER)).pilares).toHaveLength(1);
  });

  it("sitio duplica en lote propio y usa el envío normal", async () => {
    const user = await preparar();
    const enviar = vi.spyOn(lote, "sendBatch").mockResolvedValue({} as Awaited<ReturnType<typeof lote.sendBatch>>);
    await pedir(user, { elemento: "app-1", version: 3, tipo: "sitio", sitio: "en Lidl" });
    await procesar();
    expect((await listar(user)).pilares[0]).toMatchObject({ estado: "en_lote", loteId: 1 });
    expect(enviar).toHaveBeenCalledWith(user, 1);
    expect((await getDb().select().from(videos).where(eq(videos.batchId, 1)))[0].note).toContain("en Lidl");
  });
});
