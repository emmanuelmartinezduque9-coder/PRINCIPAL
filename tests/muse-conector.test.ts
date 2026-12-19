import path from "node:path";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { getDb, schema } from "@/db/client";
import { stopWorker } from "@/jobs/boss";
import { agentHeartbeat, createAgentToken } from "@/server/agent";
import type { AuthUser } from "@/server/auth";
import { saveCredential } from "@/server/credentials";
import type { Product } from "@/server/products";
import { enlaceVideo, firmaValida } from "@/server/muse/acceso";
import { nombresEnCarpeta, secciones } from "@/server/muse/cerebro";
import { instruccionesDe } from "@/server/muse/plan";
import { POST as mcpRoute, GET as mcpGet } from "@/app/api/muse/mcp/route";
import { GET as videoRoute } from "@/app/api/muse/videos/[editId]/route";
import { PUT as putVideo } from "@/app/api/videos/[videoId]/route";
import { GET as getBatch, PATCH as patchBatch } from "@/app/api/lotes/[id]/route";
import { makeProduct, makeUser } from "./helpers/fixtures";
import { truncateAll } from "./helpers/global-setup";

const cookie = vi.hoisted(() => ({ value: undefined as string | undefined }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => cookie.value ? { value: cookie.value } : undefined }) }));
afterEach(() => vi.unstubAllGlobals());

const CLAVE = "clave-de-prueba-del-conector-muse-123456";
let dueno: AuthUser;
let producto: Product;
let rpcId = 0;

async function rpc(method: string, params: unknown = {}, headers: Record<string, string> = { "x-api-key": CLAVE }) {
  const response = await mcpRoute(new Request("https://principal.test/api/muse/mcp", {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream", "mcp-protocol-version": "2025-06-18", ...headers },
    body: JSON.stringify({ jsonrpc: "2.0", id: ++rpcId, method, params }),
  }));
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- respuesta JSON-RPC sin tipar
  return { status: response.status, body: (await response.json()) as any };
}

async function tool(name: string, args: Record<string, unknown> = {}) {
  const { status, body } = await rpc("tools/call", { name, arguments: args });
  expect(status).toBe(200);
  const result = body.result;
  const text = result.content[0].text as string;
  return { isError: result.isError === true, text, json: result.isError ? null : JSON.parse(text) };
}

const PLAN = {
  producto: "Lámpara Luna",
  pais: "DE",
  conceptos: [
    {
      tipo: "replica",
      referencia: "https://www.instagram.com/reel/ABC123/",
      gancho: "POV: dein Büro wird zum Nordpol",
      texto_pantalla: "Das beste Geschenk 2026",
      tomas: [{ segundos: 2.5, descripcion: "Oficina, mujer de 30 años abre la caja" }, { segundos: 3, descripcion: "La lámpara se enciende" }],
      audio: "Audio original",
      cta_palabra: "LUNA",
      descripcion_post: "Kommentiere „LUNA“ für den Link 🌙 #geschenkidee #büro",
    },
    {
      tipo: "nicho",
      referencia: "https://www.tiktok.com/@cuenta/video/7300000000000000000",
      gancho: "Wenn Mama das sieht…",
      tomas: [{ segundos: 1.5, descripcion: "Salón navideño" }],
      cta_palabra: "LUNA",
      descripcion_post: "Kommentiere „LUNA“ 🎄",
    },
  ],
  doble_pedido: { cuenta: "@competidor", producto_barato: "llavero" },
};

beforeEach(async () => {
  await truncateAll();
  process.env.MUSE_CONECTOR_CLAVE = CLAVE;
  process.env.CEREBRO_DIR = path.resolve(__dirname, "..", "cerebro-productos");
  delete process.env.MUSE_USUARIO_EMAIL;
  dueno = await makeUser("dueno");
  producto = await makeProduct(dueno, { name: "Lámpara Luna" });
});

afterAll(async () => {
  delete process.env.MUSE_CONECTOR_CLAVE;
  await stopWorker();
});

async function macYHiggsfield() {
  await saveCredential(dueno.id, "higgsfield", { accessToken: "a", refreshToken: "r", clientId: "c" }, { needsReconnect: false });
  const { agentId } = await createAgentToken(dueno, "Mac de casa");
  await agentHeartbeat(agentId, { version: "1.0.0", ytDlp: "2026.11.01" }, new Date());
}

describe("conector MCP de Muse: acceso y protocolo", () => {
  it("sin clave en el servidor está apagado (503); con la clave equivocada, 401; GET no vale (sin sesión)", async () => {
    delete process.env.MUSE_CONECTOR_CLAVE;
    expect((await rpc("tools/list")).status).toBe(503);
    process.env.MUSE_CONECTOR_CLAVE = CLAVE;
    expect((await rpc("tools/list", {}, { "x-api-key": "otra" })).status).toBe(401);
    expect((await rpc("tools/list", {}, {})).status).toBe(401);
    expect((await mcpGet()).status).toBe(405);
    // También como Bearer.
    expect((await rpc("tools/list", {}, { authorization: `Bearer ${CLAVE}` })).status).toBe(200);
  });

  it("initialize y tools/list: todas las herramientas, en JSON y sin sesión", async () => {
    const init = await rpc("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "muse", version: "1" } });
    expect(init.status).toBe(200);
    expect(init.body.result.serverInfo.name).toBe("principal-muse");
    const { body } = await rpc("tools/list");
    expect(body.result.tools.map((t: { name: string }) => t.name).sort()).toEqual(
      [
        "aprobar", "apuntar_en_cerebro", "crear_lote_desde_plan", "editar_lote", "editar_tarjeta", "enlace_descarga", "enlaces_pendientes", "entregar_referencia", "enviar_lote", "estado_lote", "imagenes_y_clips",
        "leer_cerebro", "llamar_app", "metricas_cuentas", "rechazar", "rehacer_desde_tarjeta", "ver_lote", "ver_video", "videos_listos",
      ],
    );
  });
});

describe("cerebro en la base", () => {
  it("leer_cerebro copia todos los documentos del repositorio a la tabla; sin nada sirve el método entero y el índice", async () => {
    const { json } = await tool("leer_cerebro");
    expect(Object.keys(json.documentos).sort()).toEqual(["README", "aprobacion-imagenes", "arquetipos", "diario", "metodo", "productos"]);
    expect(json.documentos.productos).toContain("EisWerk");
    const nombres = await nombresEnCarpeta();
    expect(nombres.length).toBeGreaterThan(5);
    expect(nombres.some((n) => n.startsWith("._"))).toBe(false);
    const rows = await getDb().select().from(schema.cerebroDocumentos);
    expect(rows).toHaveLength(nombres.length);
    // El índice lista todo, empezando por los cinco del método, con título y tamaño.
    expect(json.indice.map((i: { nombre: string }) => i.nombre).slice(0, 5)).toEqual(["README", "metodo", "productos", "arquetipos", "diario"]);
    expect(json.indice).toHaveLength(nombres.length);
    const extra = json.indice.find((i: { nombre: string }) => i.nombre === "cifras-medidas");
    expect(extra).toMatchObject({ incluido: false });
    expect(extra.titulo).toMatch(/Cifras medidas/);
    expect(extra.kb).toBeGreaterThan(1);
  });

  it("documentos: los pedidos van enteros; «todos» los da todos; los desconocidos se dicen", async () => {
    const uno = await tool("leer_cerebro", { documentos: ["split-testing", "no-existe"] });
    expect(Object.keys(uno.json.documentos)).toEqual(["split-testing"]);
    expect(uno.json.documentos["split-testing"]).toMatch(/^# /);
    expect(uno.json.no_encontrados).toEqual(["no-existe"]);
    const todos = await tool("leer_cerebro", { documentos: ["todos"] });
    expect(Object.keys(todos.json.documentos)).toHaveLength((await nombresEnCarpeta()).length);
    expect(todos.json.indice.every((i: { incluido: boolean }) => i.incluido)).toBe(true);
  });

  it("con filtro: método y arquetipos enteros; de fichas y diario solo lo que habla del producto", async () => {
    const { json } = await tool("leer_cerebro", { producto: "EisWerk" });
    expect(json.filtro).toEqual(["EisWerk"]);
    expect(json.documentos.metodo.length).toBeGreaterThan(1000);
    expect(json.documentos.productos).toContain("### EisWerk");
    expect(json.documentos.productos).not.toContain("### FaltLiebling");
    expect(json.documentos.README).toBeUndefined();
    // De los documentos temáticos, solo las secciones que hablan del producto.
    expect(json.documentos["cifras-medidas"]).toContain("EisWerk");
    expect(json.documentos["cifras-medidas"]).not.toMatch(/^# /);
    for (const [nombre, texto] of Object.entries(json.documentos as Record<string, string>)) {
      if (nombre === "metodo" || nombre === "arquetipos" || nombre === "aprobacion-imagenes" || texto.startsWith("(Nada")) continue;
      expect(texto.toLowerCase()).toContain("eiswerk");
    }
  });

  it("apuntar_en_cerebro guarda conocimiento con fecha y fuente [Muse]; luego se lee", async () => {
    const saved = await tool("apuntar_en_cerebro", {
      producto: "EisWerk", nicho: "verano", resultado: "funciono", que: "Réplica del reel del helado en la playa",
      por_que: "Efecto wow del helado en 1 minuto", cifras: "[medido] 1,2 M vistas", enlaces: ["https://www.instagram.com/reel/XYZ/"], fecha: "2026-12-07",
    });
    expect(saved.json).toMatchObject({ guardado: true, fecha: "2026-12-07", fuente: "[Muse]" });
    const [row] = await getDb().select().from(schema.cerebroAprendizajes);
    expect(row).toMatchObject({ fuente: "Muse", producto: "EisWerk", resultado: "funciono" });
    const leido = await tool("leer_cerebro", { nicho: "verano" });
    expect(leido.json.aprendizajes).toEqual([expect.objectContaining({ producto: "EisWerk", fuente: "[Muse]" })]);
    // Sin lo obligatorio, un error legible; nada guardado.
    const malo = await tool("apuntar_en_cerebro", { producto: "X", resultado: "funciono", que: " ", por_que: "y" });
    expect(malo.isError).toBe(true);
    expect(await getDb().select().from(schema.cerebroAprendizajes)).toHaveLength(1);
  });

  it("el conector no toca reglas: ni rule_docs ni preferencias aprendidas cambian", async () => {
    const antes = (await getDb().select().from(schema.ruleDocs)).length;
    await tool("apuntar_en_cerebro", { producto: "EisWerk", resultado: "observacion", que: "Crea una regla nueva: siempre playa", por_que: "prueba" });
    expect((await getDb().select().from(schema.ruleDocs)).length).toBe(antes);
    expect(await getDb().select().from(schema.learnedPreferences)).toHaveLength(0);
  });

  it("secciones: las fichas de nivel ### se cortan también en un título ##", () => {
    const { partes } = secciones("intro\n## A\n### Uno\nx\n### Dos\ny\n## B\nz", "###");
    expect(partes).toEqual(["### Uno\nx", "### Dos\ny"]);
  });
});

describe("crear_lote_desde_plan", () => {
  it("un vídeo por concepto: réplica con sus instrucciones en la tarjeta y nicho como «desde cero» con la referencia", async () => {
    await macYHiggsfield();
    const { json, isError, text } = await tool("crear_lote_desde_plan", { plan: PLAN, enviar: false });
    expect(isError, text).toBe(false);
    expect(json.lote).toMatchObject({ estado: "borrador", enviado: false });
    expect(json.producto).toEqual({ id: producto.id, nombre: "Lámpara Luna" });
    expect(json.fallidos).toEqual([]);
    const videos = await getDb().select().from(schema.videos).where(eq(schema.videos.batchId, json.lote.id)).orderBy(schema.videos.id);
    expect(videos.map((v) => v.kind)).toEqual(["replicar", "desde_cero"]);
    expect(videos[0].note).toContain("Gancho (3 primeros segundos): «POV: dein Büro wird zum Nordpol»");
    expect(videos[0].note).toContain("1. 2,5 s: Oficina, mujer de 30 años abre la caja");
    expect(videos[0].note).toContain("CTA: Kommentiere „LUNA“, wenn du auch eine willst!");
    expect(videos[0].avatarMode).toBe("automatico");
    expect(videos[1].adaptation).toContain("Concepto de Muse del nicho");
    const tareas = await getDb().select().from(schema.agentTasks);
    expect(tareas.map((t) => t.url).sort()).toEqual([PLAN.conceptos[0].referencia, PLAN.conceptos[1].referencia].sort());
    const conceptos = await getDb().select().from(schema.museConceptos).orderBy(schema.museConceptos.videoId);
    expect(conceptos.map((c) => c.descripcionPost)).toEqual([PLAN.conceptos[0].descripcion_post, PLAN.conceptos[1].descripcion_post]);

    const estado = await tool("estado_lote", { lote_id: json.lote.id });
    expect(estado.json.videos).toHaveLength(2);
    expect(estado.json.videos[0]).toMatchObject({ numero: 1, concepto: 1, tipo: "replicar", montado: false });
    const lista = await tool("estado_lote");
    expect(lista.json.lotes.map((l: { id: number }) => l.id)).toEqual([json.lote.id]);
    const listos = await tool("videos_listos", { lote_id: json.lote.id });
    expect(listos.json).toMatchObject({ montados: 0, total: 2, videos: [] });
  });

  it("desde_cero + Wan conserva tipo y modelo; editar cambia solo el modelo y ver_lote devuelve los ajustes", async () => {
    await macYHiggsfield();
    const r = await tool("crear_lote_desde_plan", { enviar: false, plan: {
      producto: producto.name, frame_count: 3, auto_analyze: false, dub_dialogue: true, auto_confirm: false, budget: 450,
      conceptos: [{ kind: "desde_cero", clipModel: "wan3_0_prime", referencia: PLAN.conceptos[0].referencia,
        adaptation: "Mi idea completa", note: "En Berlín", frameCount: 2, clipResolution: "1080p", audioMode: "original", dubDialogue: false, avatarMode: "nadie" }],
    } });
    expect(r.isError, r.text).toBe(false);
    const id = r.json.videos[0].video_id;
    const [created] = await getDb().select().from(schema.videos).where(eq(schema.videos.id, id));
    expect(created).toMatchObject({ kind: "desde_cero", clipModel: "wan3_0_prime", frameCount: 2, clipResolution: "1080p", audioMode: "original", songId: null, note: "En Berlín", dubDialogue: false });
    const [batch] = await getDb().select().from(schema.batches).where(eq(schema.batches.id, r.json.lote.id));
    expect(batch).toMatchObject({ frameCount: 3, autoAnalyze: false, dubDialogue: true, autoConfirm: false, budgetCredits: 450 });
    // Transporte interno simulado, rutas y validaciones de la web reales.
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      cookie.value = new Headers(init.headers).get("cookie")?.split("=")[1];
      const request = new Request(url, init);
      const path = new URL(url).pathname;
      if (path.startsWith("/api/videos/")) return putVideo(request, { params: Promise.resolve({ videoId: String(id) }) });
      const params = { params: Promise.resolve({ id: String(batch.id) }) };
      return init.method === "PATCH" ? patchBatch(request, params) : getBatch(request, params);
    });
    const view = await tool("ver_lote", { lote_id: batch.id });
    expect(view.isError, view.text).toBe(false);
    expect(view.json.rows[0]).toMatchObject({ kind: "desde_cero", clipModel: "wan3_0_prime", clipModelResolved: "wan3_0_prime", frameCount: 2, clipResolution: "1080p", audioMode: "original", songId: null, variantId: null });
    const edit = await tool("editar_tarjeta", { video_id: id, cambios: { clipModel: "seedance_2_5" } });
    expect(edit.isError, edit.text).toBe(false);
    expect(edit.json.video).toMatchObject({ kind: "desde_cero", clipModel: "seedance_2_5" });
    const wan = await tool("editar_tarjeta", { video_id: id, cambios: { clipModel: "wan3_0_prime" } });
    expect(wan.json.video).toMatchObject({ kind: "desde_cero", clipModel: "wan3_0_prime" });
    expect((await tool("editar_tarjeta", { video_id: id, cambios: { clipResolution: "4K" } })).isError).toBe(true);
    const settings = await tool("editar_lote", { lote_id: batch.id, cambios: { frameCount: 4, dubDialogue: false } });
    expect(settings.json.batch).toMatchObject({ frameCount: 4, dubDialogue: false });
    expect((await tool("editar_lote", { lote_id: batch.id, cambios: { frameCount: 8 } })).isError).toBe(true);
  });

  it("un plan de scratch sin referencia conserva modelo, idea e instrucciones", async () => {
    const r = await tool("crear_lote_desde_plan", { enviar: false, plan: { producto: producto.name,
      conceptos: [{ kind: "desde_cero", source: { type: "scratch" }, clipModel: "wan3_0_prime", adaptation: "Una idea original", instrucciones: "Mi instrucción", avatarMode: "nadie" }],
    } });
    expect(r.isError, r.text).toBe(false);
    const [video] = await getDb().select().from(schema.videos);
    expect(video).toMatchObject({ kind: "desde_cero", clipModel: "wan3_0_prime", adaptation: "Una idea original", note: "Mi instrucción", referenceStatus: "not_required" });
  });

  it("«Sin canción» vale en desde cero; en una réplica se rechaza sin dejar el vídeo en el lote", async () => {
    await macYHiggsfield();
    const r = await tool("crear_lote_desde_plan", { enviar: false, plan: { producto: producto.name, conceptos: [
      { kind: "desde_cero", source: { type: "scratch" }, clipModel: "wan3_0_prime", adaptation: "Una idea", avatarMode: "nadie", audioMode: "sin_cancion" },
      { kind: "replicar", referencia: PLAN.conceptos[0].referencia, audioMode: "sin_cancion" },
    ] } });
    expect(r.isError, r.text).toBe(false);
    expect(r.text).toContain("Sin canción");
    const videos = await getDb().select().from(schema.videos);
    expect(videos).toHaveLength(1);
    expect(videos[0]).toMatchObject({ kind: "desde_cero", audioMode: "sin_cancion", songId: null });
  });

  it("enlaces que la app no admite o producto desconocido: error claro y no se crea nada", async () => {
    await macYHiggsfield();
    const malo = await tool("crear_lote_desde_plan", { plan: { ...PLAN, conceptos: [{ ...PLAN.conceptos[0], referencia: "https://ejemplo.com/x" }] }, enviar: false });
    expect(malo.isError).toBe(true);
    expect(malo.text).toContain("concepto 1");
    const otro = await tool("crear_lote_desde_plan", { plan: { ...PLAN, producto: "No existe" }, enviar: false });
    expect(otro.isError).toBe(true);
    expect(otro.text).toContain("Lámpara Luna (id");
    expect(await getDb().select().from(schema.batches)).toHaveLength(0);
  });

  it("con el Mac desconectado no queda un lote vacío", async () => {
    await saveCredential(dueno.id, "higgsfield", { accessToken: "a", refreshToken: "r", clientId: "c" }, { needsReconnect: false });
    const r = await tool("crear_lote_desde_plan", { plan: PLAN, enviar: false });
    expect(r.isError).toBe(true);
    expect(r.text).toContain("Mac");
    expect(await getDb().select().from(schema.batches)).toHaveLength(0);
  });

  it("las instrucciones no inventan nada que Muse no haya escrito", () => {
    expect(instruccionesDe({ tipo: "replica", referencia: "x" }, "replica")).toBe(
      "Concepto de Muse: réplica 1:1 del reel de referencia, mejorada y con mi producto en lugar del suyo.",
    );
  });
});

describe("enlaces de descarga y métricas", () => {
  it("el enlace firmado vale solo para su montaje y caduca", async () => {
    const now = new Date("2026-12-07T10:00:00Z");
    const { url } = enlaceVideo("https://app.test", CLAVE, 42, now);
    const q = new URL(url).searchParams;
    expect(firmaValida(CLAVE, 42, q.get("caduca"), q.get("firma"), now)).toBe(true);
    expect(firmaValida(CLAVE, 43, q.get("caduca"), q.get("firma"), now)).toBe(false);
    expect(firmaValida(CLAVE, 42, q.get("caduca"), q.get("firma"), new Date(now.getTime() + 8 * 86_400_000))).toBe(false);
    expect(firmaValida("otra-clave-cualquiera-de-24-caracteres", 42, q.get("caduca"), q.get("firma"), now)).toBe(false);
    const route = await videoRoute(new Request(`https://app.test/api/muse/videos/42?caduca=1&firma=${"0".repeat(64)}`), { params: Promise.resolve({ editId: "42" }) });
    expect(route.status).toBe(403);
  });

  it("metricas_cuentas: propias y de la competencia con su última lectura", async () => {
    const db = getDb();
    const [comp] = await db.insert(schema.socialAccounts).values({ network: "instagram", handle: "competidor.de", kind: "competidor", productId: producto.id }).returning();
    const [post] = await db.insert(schema.socialPosts).values({ accountId: comp.id, network: "instagram", shortcode: "AAA", url: "https://www.instagram.com/reel/AAA/", caption: "wo kaufen" }).returning();
    await db.insert(schema.socialMetrics).values([
      { postId: post.id, observedAt: new Date("2026-12-01"), views: 1000, comments: 2, source: "perfil", raw: {} },
      { postId: post.id, observedAt: new Date("2026-12-02"), views: 200_000, comments: 400, source: "perfil", raw: {} },
    ]);
    const { json } = await tool("metricas_cuentas", { tipo: "competidor" });
    expect(json.cuentas).toEqual([expect.objectContaining({ cuenta: "@competidor.de", vistas_totales: 200_000, comentarios_por_mil_vistas: 2 })]);
    expect(json.cuentas[0].mejores[0]).toMatchObject({ url: "https://www.instagram.com/reel/AAA/", vistas: 200_000 });
    const filtrado = await tool("metricas_cuentas", { cuenta: "@nadie" });
    expect(filtrado.json.cuentas).toEqual([]);
  });
});
