import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { getDb, schema } from "@/db/client";
import { stopWorker } from "@/jobs/boss";
import type { AuthUser } from "@/server/auth";
import { enlaceRuta, firmaRutaValida, motivoProhibido } from "@/server/muse/app";
import { createBatch } from "@/server/videos/batches";
import { createVideo } from "@/server/videos/videos";
import { POST as mcpRoute } from "@/app/api/muse/mcp/route";
import { GET as abrirRoute } from "@/app/api/muse/abrir/route";
import { makeProduct, makeUser } from "./helpers/fixtures";
import { truncateAll } from "./helpers/global-setup";

const CLAVE = "clave-de-prueba-del-conector-muse-123456";
let dueno: AuthUser;
let rpcId = 0;

async function tool(name: string, args: Record<string, unknown> = {}) {
  const response = await mcpRoute(new Request("https://principal.test/api/muse/mcp", {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream", "mcp-protocol-version": "2025-06-18", "x-api-key": CLAVE },
    body: JSON.stringify({ jsonrpc: "2.0", id: ++rpcId, method: "tools/call", params: { name, arguments: args } }),
  }));
  expect(response.status).toBe(200);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- respuesta JSON-RPC sin tipar
  const result = ((await response.json()) as any).result;
  const text = result.content[0].text as string;
  return { isError: result.isError === true, text, json: result.isError ? null : JSON.parse(text) };
}

/** Lo que el conector pide a la app: método, ruta, cookie y cuerpo. */
const llamadas: Array<{ url: string; method: string; cookie: string | null; body: unknown }> = [];
function fingirApp(responder: (url: URL, method: string) => Response = () => Response.json({ ok: true })) {
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => {
    const headers = new Headers(init.headers);
    llamadas.push({ url, method: init.method ?? "GET", cookie: headers.get("cookie"), body: init.body ? JSON.parse(String(init.body)) : undefined });
    return responder(new URL(url), init.method ?? "GET");
  }));
}

beforeEach(async () => {
  await truncateAll();
  llamadas.length = 0;
  process.env.MUSE_CONECTOR_CLAVE = CLAVE;
  process.env.MUSE_INTERNO_URL = "http://interna.test";
  delete process.env.MUSE_USUARIO_EMAIL;
  dueno = await makeUser("dueno");
});

afterEach(() => vi.unstubAllGlobals());

afterAll(async () => {
  delete process.env.MUSE_CONECTOR_CLAVE;
  delete process.env.MUSE_INTERNO_URL;
  await stopWorker();
});

describe("límites del acceso completo", () => {
  it("nada de borrar ni de tocar sesiones, claves, conexiones, ajustes, usuarios o reglas", () => {
    expect(motivoProhibido("DELETE", "/api/productos/1")).toMatch(/borrar/);
    expect(motivoProhibido("DELETE", "/api/lotes/1")).toMatch(/borrar/);
    for (const ruta of ["/api/auth/login", "/api/higgsfield/conectar", "/api/ajustes", "/api/agente/latido", "/api/mac/estado", "/api/muse/mcp"]) {
      expect(motivoProhibido("GET", ruta)).not.toBeNull();
    }
    expect(motivoProhibido("GET", "/api/personas/3/contrasena")).not.toBeNull();
    expect(motivoProhibido("GET", "/api/personas")).toBeNull();
    for (const ruta of ["/api/personas", "/api/personas/3", "/api/gasto/tope", "/api/reglas/imagen", "/api/comprobacion/preferencias/1", "/api/moviles/1"]) {
      expect(motivoProhibido("POST", ruta)).not.toBeNull();
      expect(motivoProhibido("PUT", ruta)).not.toBeNull();
    }
    expect(motivoProhibido("GET", "/api/../auth")).not.toBeNull();
    expect(motivoProhibido("GET", "/api/videos/1?x=1")).not.toBeNull();
    // Lo que sí hace como Emmanuel.
    expect(motivoProhibido("POST", "/api/videos/7/imagen/rechazar")).toBeNull();
    expect(motivoProhibido("PUT", "/api/videos/7")).toBeNull();
    expect(motivoProhibido("POST", "/api/lotes")).toBeNull();
    expect(motivoProhibido("POST", "/api/lotes/4/enviar")).toBeNull();
  });

  it("llamar_app rechaza lo prohibido sin llegar a la app", async () => {
    fingirApp();
    const r = await tool("llamar_app", { metodo: "POST", ruta: "/api/personas", cuerpo: { email: "x@y.z" } });
    expect(r.isError).toBe(true);
    expect(llamadas).toHaveLength(0);
    const borrar = await tool("llamar_app", { metodo: "DELETE", ruta: "/api/productos/1" });
    expect(borrar.isError).toBe(true);
    expect(llamadas).toHaveLength(0);
  });
});

describe("las mismas rutas que la web, como el dueño", () => {
  it("llamar_app: ruta interna con la sesión de servicio del dueño (30 min) y lo que responde la app", async () => {
    fingirApp((url) => Response.json({ ruta: url.pathname, q: url.searchParams.get("zip") }));
    const r = await tool("llamar_app", { metodo: "GET", ruta: "/api/lotes/9/editados", consulta: { zip: 1 } });
    expect(r.json).toMatchObject({ estado: 200, ok: true, datos: { ruta: "/api/lotes/9/editados", q: "1" } });
    expect(llamadas[0].url).toBe("http://interna.test/api/lotes/9/editados?zip=1");
    expect(llamadas[0].cookie).toMatch(/^pr_sesion=/);
    const [sesion] = await getDb().select().from(schema.sessions).where(eq(schema.sessions.userId, dueno.id));
    const minutos = (sesion.expiresAt.getTime() - sesion.createdAt.getTime()) / 60000;
    expect(minutos).toBeCloseTo(30, 0);
  });

  it("rechazar con «¿Qué corrijo?» usa la ruta de la web con la corrección; aprobar, rehacer, editar y enviar también", async () => {
    fingirApp((url) => (url.pathname === "/api/videos/5" ? Response.json({ video: { id: 5, batchId: 12 } }) : Response.json({ ok: true })));
    expect((await tool("rechazar", { video_id: 5, que: "imagen", correccion: "La caja tiene que ser la de EisWerk" })).isError).toBe(false);
    expect(llamadas.at(-1)).toMatchObject({ method: "POST", url: "http://interna.test/api/videos/5/imagen/rechazar", body: { reason: "La caja tiene que ser la de EisWerk" } });
    await tool("rechazar", { video_id: 5, que: "clip", correccion: "Sin textos de la referencia" });
    expect(llamadas.at(-1)).toMatchObject({ url: "http://interna.test/api/videos/5/clip/rechazar", body: { reason: "Sin textos de la referencia" } });
    await tool("rechazar", { video_id: 5, que: "montaje", correccion: "Quita el emoji" });
    expect(llamadas.at(-1)).toMatchObject({ url: "http://interna.test/api/videos/5/revisar-montaje", body: { action: "reject", reason: "Quita el emoji" } });
    await tool("aprobar", { video_id: 5, que: "imagen", result_id: 44, tramo: 2 });
    expect(llamadas.at(-1)).toMatchObject({ url: "http://interna.test/api/videos/5/imagen/aprobar", body: { resultId: 44, tramo: 2 } });
    await tool("aprobar", { video_id: 5, que: "montaje" });
    expect(llamadas.at(-1)).toMatchObject({ url: "http://interna.test/api/videos/5/revisar-montaje", body: { action: "approve" } });
    await tool("rehacer_desde_tarjeta", { video_id: 5, que: "clip", motivo: "tarjeta nueva" });
    expect(llamadas.at(-1)).toMatchObject({ url: "http://interna.test/api/lotes/12/videos/5/rehacer", body: { kind: "clip", reason: "tarjeta nueva" } });
    await tool("editar_tarjeta", { video_id: 5, cambios: { note: "En un Lidl de Berlín" } });
    expect(llamadas.at(-1)).toMatchObject({ method: "PUT", url: "http://interna.test/api/videos/5", body: { note: "En un Lidl de Berlín" } });
    await tool("enviar_lote", { lote_id: 12 });
    expect(llamadas.at(-1)).toMatchObject({ method: "POST", url: "http://interna.test/api/lotes/12/enviar" });
  });

  it("un fallo de la app llega a Muse con su mensaje legible", async () => {
    fingirApp(() => Response.json({ error: "Este vídeo ya tiene una imagen en marcha." }, { status: 409 }));
    const r = await tool("aprobar", { video_id: 5, que: "clip", result_id: 3 });
    expect(r).toMatchObject({ isError: true, text: "Este vídeo ya tiene una imagen en marcha." });
  });

  it("lo binario sale como enlace firmado que /api/muse/abrir sirve con la sesión del dueño", async () => {
    fingirApp(() => new Response(new Uint8Array([1, 2, 3]), { headers: { "content-type": "image/png" } }));
    const r = await tool("llamar_app", { metodo: "GET", ruta: "/api/fotos/77" });
    const enlace = new URL(r.json.archivo.enlace);
    expect(enlace.pathname).toBe("/api/muse/abrir");
    expect(enlace.searchParams.get("ruta")).toBe("/api/fotos/77");
    const abierto = await abrirRoute(new Request(enlace));
    expect(abierto.status).toBe(200);
    expect(abierto.headers.get("content-type")).toBe("image/png");
    expect(new Uint8Array(await abierto.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]));
    // Firma tocada o ruta cambiada: no.
    enlace.searchParams.set("ruta", "/api/fotos/78");
    expect((await abrirRoute(new Request(enlace))).status).toBe(403);
    // Una ruta prohibida no se abre aunque esté firmada.
    const malo = new URL(enlaceRuta("https://principal.test", CLAVE, "/api/auth/sesion").url);
    expect(firmaRutaValida(CLAVE, malo.searchParams.get("ruta"), malo.searchParams.get("caduca"), malo.searchParams.get("firma"))).toBe(true);
    expect((await abrirRoute(new Request(malo))).status).toBe(403);
  });
});

describe("imagenes_y_clips", () => {
  it("por vídeo: cada ronda con sus enlaces, cuál aprobó y la corrección del rechazo", async () => {
    const producto = await makeProduct(dueno, { name: "EisWerk" });
    const lote = await createBatch(dueno, "Lote de prueba");
    const video = await createVideo(dueno, producto.id, { batchId: lote.id });
    const db = getDb();
    const [r1] = await db.insert(schema.generations).values({ videoId: video.id, userId: dueno.id, kind: "frame", round: 1, status: "done", rejectReason: "La caja tiene que ser la de EisWerk", request: {}, count: 1, quotedCredits: 0 }).returning();
    const [r2] = await db.insert(schema.generations).values({ videoId: video.id, userId: dueno.id, kind: "frame", round: 2, status: "done", request: {}, count: 1, quotedCredits: 0 }).returning();
    await db.insert(schema.generationResults).values({ generationId: r1.id, index: 0, jobId: "job-1", ok: true, url: "https://d8j0ntlcm91z4.cloudfront.net/a.png" });
    const [bueno] = await db.insert(schema.generationResults).values({ generationId: r2.id, index: 0, jobId: "job-2", ok: true, url: "https://d8j0ntlcm91z4.cloudfront.net/b.png" }).returning();
    await db.update(schema.videos).set({ approvedFrameResultId: bueno.id }).where(eq(schema.videos.id, video.id));

    const todas = await tool("imagenes_y_clips", { lote_id: lote.id });
    expect(todas.json).toHaveLength(1);
    expect(todas.json[0]).toMatchObject({ video_id: video.id, producto: "EisWerk", imagen_aprobada: bueno.id });
    expect(todas.json[0].rondas).toHaveLength(2);
    expect(todas.json[0].rondas[0]).toMatchObject({ tipo: "imagen", ronda: 1, correccion: "La caja tiene que ser la de EisWerk" });

    const aprobadas = await tool("imagenes_y_clips", { lote_id: lote.id, filtro: "aprobadas" });
    expect(aprobadas.json[0].rondas).toEqual([expect.objectContaining({ ronda: 2, resultados: [expect.objectContaining({ result_id: bueno.id, aprobado: true, url: "https://d8j0ntlcm91z4.cloudfront.net/b.png" })] })]);
    expect(aprobadas.json[0].rondas[0].resultados[0].miniatura).toMatch(/\/api\/muse\/abrir\?ruta=%2Fapi%2Fresultados%2F\d+%2Fminiatura/);

    const rechazadas = await tool("imagenes_y_clips", { video_id: video.id, filtro: "rechazadas" });
    expect(rechazadas.json[0].rondas.map((r: { ronda: number }) => r.ronda)).toEqual([1]);

    // Sin lote ni vídeo, un error legible.
    expect((await tool("imagenes_y_clips", {})).isError).toBe(true);
  });
});
