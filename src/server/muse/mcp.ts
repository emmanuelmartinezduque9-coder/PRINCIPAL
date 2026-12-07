/**
 * Conector MCP de Muse (Streamable HTTP, sin sesión, respuestas JSON), copiado de `/Volumes/T7/MUSE-SHOPIFY/src/server.ts`:
 * una petición = un servidor MCP. Muse lo añade con la URL `https://<app>/api/muse/mcp` y la cabecera
 * `x-api-key: <MUSE_CONECTOR_CLAVE>`.
 */
import { McpServer, WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/server";
import { z } from "zod";
import type { AuthUser } from "@/server/auth";
import { HttpError } from "@/server/http";
import { apuntarEnCerebro, leerCerebro, RESULTADOS } from "./cerebro";
import { estadoLote, lotesDeMuse, videosListos } from "./lotes";
import { metricasCuentas } from "./metricas";
import { crearLoteDesdePlan, planSchema } from "./plan";

export interface MuseCtx {
  user: AuthUser;
  /** URL pública de la app, para los enlaces de descarga. */
  base: string;
  clave: string;
}

type Resultado = { content: Array<{ type: "text"; text: string }>; isError?: boolean };

/** Ejecuta una herramienta: JSON legible o el mensaje del fallo, nunca el detalle interno. */
const run = <A,>(fn: (args: A) => Promise<unknown>) => async (args: A): Promise<Resultado> => {
  try {
    const result = await fn(args);
    return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
  } catch (e) {
    const known = e instanceof HttpError;
    if (!known) console.error("[muse]", e);
    return { isError: true, content: [{ type: "text", text: known ? (e as Error).message : "Error inesperado del conector. Revisa el registro del servidor." }] };
  }
};

const loteId = z.number().int().positive().describe("Id del lote (lo devuelve crear_lote_desde_plan)");

export function buildMuseServer(ctx: MuseCtx): McpServer {
  const server = new McpServer({ name: "principal-muse", version: "1.0.0" });

  server.registerTool("leer_cerebro", {
    title: "Leer el cerebro de productos",
    description:
      "Devuelve el cerebro de productos de Emmanuel: método de Sam Yatooma (nicho, TAM, segmentación, efecto wow, uso, dinero por millón × vistas), " +
      "fichas de productos con cifras reales, arquetipos que ganan, diario y aprendizajes apuntados, más un índice de documentos temáticos " +
      "(drop orgánico, split testing, ángulos y ganchos, conceptos validados, nichos y países, producción con la app, lo que no funcionó, cifras medidas, investigaciones). " +
      "LLÁMALA SIEMPRE antes de proponer conceptos o decidir si un test merece la pena. Sin argumentos: los documentos del método y el índice. " +
      "Con documentos: esos enteros ([\"todos\"] para todo). Con producto o nicho: el método y los arquetipos enteros y, de todo lo demás, solo lo que habla de eso.",
    inputSchema: z.object({
      producto: z.string().max(200).optional().describe("Nombre del producto (p. ej. «EisWerk») para filtrar fichas, diario y aprendizajes"),
      nicho: z.string().max(200).optional().describe("Nicho o palabra clave (p. ej. «Navidad», «oficina»)"),
      documentos: z.array(z.string().max(80)).max(40).optional().describe("Nombres del índice para leerlos enteros (p. ej. [\"split-testing\"]); [\"todos\"] los devuelve todos"),
    }),
    annotations: { readOnlyHint: true },
  }, run((a) => leerCerebro(a)));

  server.registerTool("apuntar_en_cerebro", {
    title: "Apuntar un aprendizaje en el cerebro",
    description:
      "Guarda un aprendizaje con fecha y fuente [Muse]: qué producto, qué funcionó o no, por qué, cifras y enlaces. Úsala cuando descubras algo medible " +
      "(un reel de la competencia que vende, un concepto que no engancha, el dinero por millón de un doble pedido). Es conocimiento, NO reglas: " +
      "no cambia el motor de vídeos ni sus reglas. Marca cada cifra con [medido], [suyo] o [supuesto].",
    inputSchema: z.object({
      producto: z.string().min(1).max(200),
      nicho: z.string().max(200).optional(),
      resultado: z.enum(RESULTADOS).describe("funciono, no_funciono u observacion"),
      que: z.string().min(1).max(4000).describe("Qué pasó: producto, variante, cuenta, país, concepto"),
      por_que: z.string().min(1).max(4000).describe("Por qué: nicho, efecto wow, uso, ángulo, segmentación, audio…"),
      cifras: z.string().max(4000).optional().describe("Vistas, comentarios de compra por 1.000 vistas, € por millón… con su marca"),
      enlaces: z.array(z.string()).max(20).optional(),
      fecha: z.string().optional().describe("AAAA-MM-DD; hoy si se omite"),
    }),
  }, run(async (a) => {
    const row = await apuntarEnCerebro(a, "Muse");
    return { guardado: true, id: row.id, fecha: row.fecha, fuente: "[Muse]", nota: "Guardado como conocimiento. No cambia ninguna regla del motor." };
  }));

  server.registerTool("crear_lote_desde_plan", {
    title: "Producir los vídeos de un plan",
    description:
      "Recibe el JSON del paso 5 del prompt maestro (producto, pais, conceptos[], doble_pedido) y crea en PRINCIPAL un lote con un vídeo por concepto: " +
      "la URL es la referencia; gancho, texto en pantalla, tomas, audio, CTA y descripción van como instrucciones de la tarjeta. " +
      "replica → réplica con el modelo por defecto; nicho → «desde cero» con esa referencia. Después el lote sigue solo (desglose, imagen, clip, montaje). " +
      "No compra nada ni publica nada. Las preguntas obligatorias (canción, avatar…) las responde Emmanuel en la app.",
    inputSchema: z.object({
      plan: planSchema.describe("El bloque JSON exacto del paso 5"),
      enviar: z.boolean().optional().describe("false = crear el lote sin enviarlo (por defecto se envía y arranca)"),
      nombre_lote: z.string().max(100).optional(),
    }),
  }, run((a) => crearLoteDesdePlan(ctx.user, a.plan, { enviar: a.enviar, nombre: a.nombre_lote })));

  server.registerTool("estado_lote", {
    title: "Estado de un lote",
    description:
      "En qué punto está cada vídeo del lote (desglose, imagen, clip, montaje) y las preguntas abiertas que solo puede responder Emmanuel. " +
      "Sin lote_id, lista los últimos lotes creados desde planes de Muse.",
    inputSchema: z.object({ lote_id: loteId.optional() }),
    annotations: { readOnlyHint: true },
  }, run(async (a) => (a.lote_id ? estadoLote(ctx.user, a.lote_id) : { lotes: await lotesDeMuse(ctx.user) })));

  server.registerTool("videos_listos", {
    title: "Vídeos montados listos para subir",
    description:
      "Los vídeos montados del lote con un enlace de descarga (válido 7 días) y la descripción para publicar de cada uno, en el idioma del país. " +
      "Descárgalos y súbelos a la cuenta que diga Emmanuel; tu trabajo es viralizarlos.",
    inputSchema: z.object({ lote_id: loteId }),
    annotations: { readOnlyHint: true },
  }, run((a) => videosListos(ctx.user, a.lote_id, ctx.base, ctx.clave)));

  server.registerTool("metricas_cuentas", {
    title: "Métricas de las cuentas",
    description:
      "Lo que la app ya lee de las cuentas propias y de la competencia: por cuenta, vistas, comentarios por 1.000 vistas y sus mejores reels con enlace; " +
      "y de las propias, qué ángulos, fondos, textos y canciones funcionan. Solo vistas y comentarios, no ventas.",
    inputSchema: z.object({
      tipo: z.enum(["propia", "competidor", "todas"]).optional(),
      cuenta: z.string().max(100).optional().describe("Handle, con o sin @"),
      producto: z.string().max(200).optional(),
      reels_por_cuenta: z.number().int().min(1).max(30).optional(),
    }),
    annotations: { readOnlyHint: true },
  }, run((a) => metricasCuentas(a)));

  return server;
}

/** Atiende una petición POST ya autorizada: un servidor y un transporte por petición, respuesta JSON. */
export async function atenderPeticion(request: Request, ctx: MuseCtx): Promise<Response> {
  const server = buildMuseServer(ctx);
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  try {
    await server.connect(transport);
    return await transport.handleRequest(request);
  } catch (error) {
    console.error("[muse]", error);
    return Response.json({ jsonrpc: "2.0", error: { code: -32700, message: "Petición no válida." }, id: null }, { status: 400 });
  } finally {
    void transport.close();
    void server.close();
  }
}
