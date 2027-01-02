import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { readMigrationFiles } from "drizzle-orm/migrator";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { textoEncargo } from "@/components/panel/encargo";
import { getDb, schema, setSetting } from "@/db/client";
import { LocalStore, setObjectStoreForTests } from "@/lib/object-store";
import { NO_SONG } from "@/lib/sin-cancion";
import { LOCAL_USER } from "@/server/auth";
import { HttpError } from "@/server/http";
import { entregas, etiqueta, servir } from "@/server/panel/descargas";
import { importar, prepararEntrega } from "@/server/panel/importar";
import { cambiar, panel, descargar } from "@/server/panel/muro";
import { pedir, pedidosVisibles, textoDelConcepto } from "@/server/panel/pedidos";
import { soloConcepto } from "@/server/videos/tomas";
import * as lote from "@/server/videos/lote";
import * as subida from "@/server/videos/upload";
import { makeProduct, makeUser } from "./helpers/fixtures";
import { truncateAll } from "./helpers/global-setup";
import { makeSampleVideo } from "./helpers/sample-video";

const url = "https://www.instagram.com/reel/Abc123/";
const alta = { accion: "crear", url, nombre: "321 en Lidl", idea: "Levantar la tela" };
const base = { clave: "prueba", angulo: "Ciclismo", productoId: 1, conceptos: [{ id: 1, cancion: NO_SONG }] };

describe("Panel sin proveedores", () => {
  it("formatea el encargo del chat con y sin los datos opcionales", () => {
    const pedido = { producto: "Luz", angulo: "  ", tienda: "Lidl", nota: "",
      conceptos: [{ nombre: "Entrada", nota: "", cancion: "", url }] };
    expect(textoEncargo(pedido)).toBe(`Testéame este producto: Luz
Ángulo: sin indicar
Tienda: Lidl

Conceptos:
1. Entrada
   Canción: Sin canción
   ${url}`);
    expect(textoEncargo({ ...pedido, variante: "Azul", angulo: "Ciclismo", nota: " Noche ",
      conceptos: [...pedido.conceptos, { nombre: "Salida", nota: " Lluvia ", cancion: "Sol", url: "https://ejemplo.com" }] }))
      .toBe(`Testéame este producto: Luz (Azul)
Ángulo: Ciclismo
Tienda: Lidl
Nota: Noche

Conceptos:
1. Entrada
   Canción: Sin canción
   ${url}
2. Salida · Lluvia
   Canción: Sol
   https://ejemplo.com`);
  });
  it("Drizzle reconoce las cinco tablas tras la migración de Muse", () => {
    const migraciones = readMigrationFiles({ migrationsFolder: "drizzle" });
    const indice = migraciones.findIndex(m => m.sql.join(" ").includes("CREATE TABLE panel_conceptos"));
    expect(indice).toBeGreaterThan(0);
    expect(migraciones[indice].folderMillis).toBeGreaterThan(migraciones[indice - 1].folderMillis);
    expect(migraciones[indice].sql).toHaveLength(5);
  });
  it("el importador extrae duración y portada, omite archivos iguales y versiona correcciones", async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "entrega-panel-"));
    const store = new LocalStore(path.join(dir, "objetos"), Buffer.alloc(32, 1));
    setObjectStoreForTests(store);
    try {
      const ruta = await makeSampleVideo(dir, { seconds: 1 });
      await expect(prepararEntrega(ruta, "../ruta")).rejects.toThrow();
      const primera = await (await prepararEntrega(ruta, "uno"))!.subir();
      expect(primera.version).toBe(1);
      expect(primera.duracionMs).toBeGreaterThan(900);
      expect(await store.head(primera.portadaKey)).toBeGreaterThan(100);
      expect(await prepararEntrega(ruta, "uno", primera)).toBeNull();
      await makeSampleVideo(dir, { seconds: 2 });
      const segunda = await (await prepararEntrega(ruta, "uno", primera))!.subir();
      expect(segunda.version).toBe(2);
      expect(segunda.videoKey).not.toBe(primera.videoKey);
    } finally {
      setObjectStoreForTests(undefined);
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
  it("el motor reconoce la idea y conserva las indicaciones", () => {
    const texto = textoDelConcepto({ ...base, variante: "amarilla", tienda: "Aldi", nota: "Sin cortes" },
      { ...alta, id: 1, ref: "Abc123", nota: "Con casco", ganchoS: 6, cancion: null });
    expect(soloConcepto(texto)).toBe(true);
    for (const dato of ["Levantar la tela", "Ciclismo", "todas las tomas", "ropa", "voz", "Aldi", "amarilla", "Sin cortes", "Con casco", "nuestro producto"]) {
      expect(texto).toContain(dato);
    }
  });
  it("distingue nuevo, actualizado y ya descargado", () => {
    expect([etiqueta(3), etiqueta(3, 2), etiqueta(3, 3)]).toEqual(["Nuevo", "Actualizado", ""]);
  });
  it("exige canción explícita, ángulo y entre 1 y 20 conceptos antes de consultar la base", async () => {
    for (const datos of [{ conceptos: [{ id: 1 }] }, { angulo: "  " }, { conceptos: [] }, { conceptos: Array(21).fill(base.conceptos[0]) }]) {
      await expect(pedir(LOCAL_USER, { ...base, ...datos })).rejects.toMatchObject({ status: 400 });
    }
  });
  it("mantiene las dos vistas, el área segura, un reproductor bajo demanda y el selector común", async () => {
    const vista = await fs.readFile("src/components/panel/panel.tsx", "utf8");
    for (const marca of ["Testear producto", "Descargar vídeos", "localStorage", "<SongList", "NO_SONG_CHOICE", "reproduce===c.id", "safe-area-inset-bottom", "min-h-11"]) {
      expect(vista.replaceAll(" ", "")).toContain(marca.replaceAll(" ", ""));
    }
    const descargas = await fs.readFile("src/components/panel/descargas.tsx", "utf8");
    expect(descargas).toContain("<SaveToPhotos");
    expect(descargas).toContain('loading="lazy"');
  });
});

describe("Panel con PostgreSQL", () => {
  const c = schema.panelConceptos;
  beforeEach(async () => {
    await truncateAll();
    setObjectStoreForTests(null);
    vi.stubEnv("SCRAPECREATORS_API_KEY", "prueba-sin-red");
    vi.spyOn(subida, "requireHiggsfieldConnected").mockResolvedValue();
    vi.spyOn(lote, "sendBatch").mockResolvedValue({ status: "en_marcha" } as Awaited<ReturnType<typeof lote.sendBatch>>);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    setObjectStoreForTests(undefined);
  });
  async function preparar() {
    const user = await makeUser("colaborador");
    const producto = await makeProduct(user);
    const fila = (await cambiar(user, alta))!;
    await getDb().update(c).set({ estado: "listo", videoKey: "original.mp4" }).where(eq(c.id, fila.id));
    return { user, fila, datos: { ...base, productoId: producto.id, conceptos: [{ id: fila.id, cancion: NO_SONG }] } };
  }
  it("no duplica enlaces, conserva archivos al archivar y avisa sin almacén", async () => {
    const user = await makeUser("dueno");
    const fila = (await cambiar(user, alta))!;
    await cambiar(user, { ...alta, url: url + "?igsh=123" });
    await descargar(fila, false);
    expect((await panel(user)).conceptos).toMatchObject([{ estado: "error", error: expect.stringContaining("almacén") }]);
    await cambiar(user, { accion: "archivar", id: fila.id });
    expect((await panel(user)).conceptos).toHaveLength(0);
    expect(await getDb().select().from(c)).toHaveLength(1);
  });
  it("limita productos, conceptos y pedidos al usuario y permite al dueño verlos", async () => {
    const { user, fila, datos } = await preparar();
    const otro = await makeUser("colaborador"), dueno = await makeUser("dueno");
    expect((await panel(otro)).conceptos).toHaveLength(0);
    expect((await panel(dueno)).conceptos).toHaveLength(1);
    await expect(cambiar(otro, { accion: "archivar", id: fila.id })).rejects.toMatchObject({ status: 404 });
    await expect(pedir(otro, datos)).rejects.toMatchObject({ status: 404 });
    await expect(pedir(otro, { ...datos, productoId: (await makeProduct(otro)).id })).rejects.toMatchObject({ status: 400 });
    await expect(pedir(user, { ...datos, conceptos: [{ id: fila.id, cancion: 99 }] })).rejects.toMatchObject({ status: 400 });
    await expect(pedir(user, { ...datos, conceptos: [...datos.conceptos, ...datos.conceptos] })).rejects.toMatchObject({ status: 400 });
    await expect(pedir(user, { ...datos, varianteId: 777 })).rejects.toMatchObject({ status: 404 });
    const [uno, dos] = await Promise.all([pedir(user, datos), pedir(user, datos)]);
    expect(uno.id).toBe(dos.id);
    expect(uno).toMatchObject({ estado: "nuevo", batchId: null, automatico: false });
    expect(await pedidosVisibles(otro)).toHaveLength(0);
    expect(await pedidosVisibles(dueno)).toHaveLength(1);
    expect(lote.sendBatch).not.toHaveBeenCalled();
  });
  it("guarda para el chat sin lote aunque esté activada la creación automática", async () => {
    const { user, datos } = await preparar();
    await setSetting("conceptos.crear_lote", true);
    const copia = { ...datos, soloChat: true, angulo: "" };
    const pedido = await pedir(user, copia);
    expect(pedido).toMatchObject({ estado: "nuevo", automatico: false, batchId: null });
    expect((await pedir(user, copia)).id).toBe(pedido.id);
    expect(lote.sendBatch).not.toHaveBeenCalled();
  });
  it("reanuda el lote después de un fallo con la referencia aún en cola", async () => {
    const { user, datos } = await preparar();
    await setSetting("conceptos.crear_lote", true);
    vi.mocked(lote.sendBatch).mockRejectedValueOnce(new HttpError(409, "Envío pendiente"));
    await expect(pedir(user, datos)).rejects.toThrow("Envío pendiente");
    const pedido = await pedir(user, datos);
    expect(pedido.estado).toBe("en_marcha");
    expect((await pedir(user, datos)).batchId).toBe(pedido.batchId);
    expect(lote.sendBatch).toHaveBeenCalledTimes(2);
    expect(await getDb().select().from(schema.batches)).toHaveLength(1);
    const videos = await getDb().select().from(schema.videos);
    expect(videos).toMatchObject([{ kind: "desde_cero", audioMode: NO_SONG, avatarMode: "automatico", clipModel: "muse_video_2_0" }]);
    expect(soloConcepto(videos[0].adaptation!)).toBe(true);
  });
  it("importa una sola vez, genera portada y actualiza la versión al cambiar el MP4", async () => {
    const user = await makeUser("dueno");
    const productoId = (await makeProduct(user)).id;
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "panel-"));
    try {
      setObjectStoreForTests(new LocalStore(path.join(dir, "objetos"), Buffer.alloc(32, 2)));
      const guardar = (nombre: string, x: unknown) => fs.writeFile(path.join(dir, nombre + ".json"), JSON.stringify(x));
      await fs.mkdir(path.join(dir, "videos"));
      const mp4 = path.join(dir, "videos/uno.mp4");
      await fs.copyFile(await makeSampleVideo(dir, { seconds: 1 }), mp4);
      const ficha = { slug: "uno", cuenta: "Tienda", productoId, titulo: "Prueba", fecha: new Date().toISOString().slice(0, 10) };
      await guardar("videos", [{ ...ficha, slug: "../uno" }]);
      await expect(importar(dir, true)).rejects.toThrow();
      await guardar("videos", [ficha]);
      await guardar("angulos", [{ productoId, texto: "Deporte" }]);
      await guardar("pedidos", [{ productoId, conceptos: [{ id: "abc", ref: "abc", cancion: { id: "sin", titulo: "Sin canción" } }] }]);
      expect(await importar(dir, true)).toMatchObject({ videos: 1, pedidos: 1, angulos: 1 });
      expect(await entregas(user)).toHaveLength(0);
      expect(await importar(dir, false)).toMatchObject({ videos: 1, pedidos: 1, angulos: 1 });
      expect(await importar(dir, false)).toMatchObject({ videos: 0, actualizados: 0, pedidos: 0, angulos: 0 });
      const [uno] = await entregas(user);
      expect(uno.etiqueta).toBe("Nuevo");
      const peticion = new Request("http://localhost/?descargar=1&video=" + uno.elemento + ":1");
      await (await servir(user, peticion)).arrayBuffer();
      expect((await entregas(user))[0].etiqueta).toBe("");
      await fs.copyFile(await makeSampleVideo(dir, { seconds: 2 }), mp4);
      expect((await importar(dir, false)).actualizados).toBe(1);
      expect(await entregas(user)).toMatchObject([{ version: 2, etiqueta: "Actualizado" }]);
      await expect(servir(user, peticion)).rejects.toMatchObject({ status: 404 });
    } finally { await fs.rm(dir, { recursive: true, force: true }); }
  });
});
