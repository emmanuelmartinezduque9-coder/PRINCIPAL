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
import { mediosDeVideos } from "@/server/videos/medios-muse";
import { enlaceRuta, llamarApp, METODOS, motivoProhibido, type LlamadaApp } from "./app";
import { metricasCuentas } from "./metricas";
import { tarjetaSchema, modelosDescripcion, normalizarAudio } from "./choices";
import { crearLoteDesdePlan, planSchema } from "./plan";
import { enlacesPendientesMuse, entregarReferenciaMuse } from "@/server/videos/referencia-muse";

export interface MuseCtx {
  user: AuthUser;
  /** URL pública de la app, para los enlaces de descarga. */
  base: string;
  clave: string;
  /** Solo en pruebas: cómo llega el conector a las rutas de la app. */
  fetch?: (url: string, init: RequestInit) => Promise<Response>;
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
      "kind manda sobre tipo (replica/nicho son alias antiguos). Cada concepto admite todos los ajustes de tarjeta; por lote: frame_count, auto_analyze, dub_dialogue, auto_confirm y budget. " + modelosDescripcion + " Después el lote sigue solo. " +
      "No compra nada ni publica nada. Las preguntas obligatorias (canción, avatar…) las responde Emmanuel en la app.",
    inputSchema: z.object({
      plan: planSchema.describe("El bloque JSON exacto del paso 5"),
      enviar: z.boolean().optional().describe("false = crear el lote sin enviarlo (por defecto se envía y arranca)"),
      nombre_lote: z.string().max(100).optional(),
    }),
  }, run((a) => crearLoteDesdePlan(ctx.user, a.plan, { enviar: a.enviar, nombre: a.nombre_lote })));

  server.registerTool("enlaces_pendientes", {
    title: "Vídeos de referencia de Instagram/Facebook que esperan",
    description:
      "Los vídeos de la app que esperan su vídeo de referencia de un enlace de Instagram o Facebook (estado `esperando`) o que se quedaron en «Enlace no disponible» (`fallido`). " +
      "Por cada uno, consigue el MP4 de ese enlace con tu conexión de Meta y entrégalo con entregar_referencia. Revísalo cada 10 minutos.",
    inputSchema: z.object({}),
    annotations: { readOnlyHint: true },
  }, run(() => enlacesPendientesMuse(ctx.user)));

  server.registerTool("entregar_referencia", {
    title: "Entregar el MP4 de un enlace",
    description:
      "Entrega el vídeo (MP4) del enlace de Instagram o Facebook que espera un vídeo de enlaces_pendientes: `mp4_url` (enlace https directo al archivo, p. ej. de cdninstagram.com o fbcdn.net) o `mp4_base64`. " +
      "Tiene que ser exactamente el vídeo de ese enlace, entero y sin cambios. La app lo prepara y el vídeo sigue solo.",
    inputSchema: z.object({
      video_id: z.number().int().positive(),
      mp4_url: z.string().url().max(4000).optional(),
      mp4_base64: z.string().max(140_000_000).optional(),
    }),
  }, run((a) => entregarReferenciaMuse(ctx.user, a.video_id, { mp4_url: a.mp4_url, mp4_base64: a.mp4_base64 })));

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

  // ── Acceso completo a la app (07/12/2026): las mismas rutas que la web, como el dueño ──
  const app = async (llamada: LlamadaApp) => {
    const r = await llamarApp(ctx.user, llamada, { base: ctx.base, clave: ctx.clave, fetch: ctx.fetch });
    if (!r.ok) {
      const error = (r.datos as { error?: unknown } | undefined)?.error;
      throw new HttpError(r.estado >= 400 ? r.estado : 502, typeof error === "string" ? error : r.texto?.slice(0, 500) || `La app respondió ${r.estado}.`);
    }
    return r.datos ?? r.archivo ?? r.texto ?? { ok: true };
  };
  const videoId = z.number().int().positive().describe("Id del vídeo");
  const que = z.enum(["imagen", "clip"]);
  const tramo = z.number().int().min(0).max(99).optional().describe("0 o vacío = la imagen/clip principal; N = el sitio o la escena N (vídeos «desde cero» con una imagen por escena)");
  const loteDe = async (id: number) => {
    const datos = (await app({ metodo: "GET", ruta: `/api/videos/${id}` })) as { video?: { batchId?: number | null } };
    const lote = datos.video?.batchId;
    if (!lote) throw new HttpError(409, "Ese vídeo no está en ningún lote.");
    return lote;
  };

  server.registerTool("imagenes_y_clips", {
    title: "Imágenes y clips de un lote o un vídeo",
    description:
      "Lista, por vídeo, cada ronda de imagen y de clip con sus resultados (enlace que se puede abrir), cuál aprobó Emmanuel y la corrección que escribió al rechazar. " +
      "Usa filtro «aprobadas» para ver solo lo aprobado o «rechazadas» para ver solo las rondas rechazadas con su corrección.",
    inputSchema: z.object({
      lote_id: z.number().int().positive().optional(),
      video_id: videoId.optional(),
      filtro: z.enum(["todas", "aprobadas", "rechazadas"]).optional(),
    }),
    annotations: { readOnlyHint: true },
  }, run(async (a) => {
    if (!a.lote_id && !a.video_id) throw new HttpError(400, "Dime lote_id o video_id.");
    const videos = await mediosDeVideos(ctx.user, { loteId: a.lote_id, videoId: a.video_id });
    const filtro = a.filtro ?? "todas";
    return videos.map((v) => ({
      ...v,
      rondas: v.rondas
        .filter((r) => filtro === "todas" || (filtro === "aprobadas" ? r.resultados.some((x) => x.aprobado) : r.correccion !== null))
        .map((r) => ({
          ...r,
          resultados: r.resultados
            .filter((x) => filtro !== "aprobadas" || x.aprobado)
            .map((x) => ({ ...x, miniatura: enlaceRuta(ctx.base, ctx.clave, `/api/resultados/${x.result_id}/miniatura`).url })),
        })),
    }));
  }));

  server.registerTool("ver_lote", {
    title: "Ver un lote como en la web",
    description: "Todo el lote: vídeos con kind, clipModel y clipModelResolved, variantId, avatar, frameCount, clipResolution, dubDialogue, audioMode/songId, instrucciones, fases y preguntas. Comprueba estos ajustes después de crear o editar.",
    inputSchema: z.object({ lote_id: loteId }),
    annotations: { readOnlyHint: true },
  }, run((a) => app({ metodo: "GET", ruta: `/api/lotes/${a.lote_id}` })));

  server.registerTool("ver_video", {
    title: "Ver un vídeo como en la web",
    description: "La tarjeta del vídeo y todo su estado como en la app: referencia, desglose, tarjeta (nota, adaptación, variante, avatar, canción), montaje y flujo automático.",
    inputSchema: z.object({ video_id: videoId }),
    annotations: { readOnlyHint: true },
  }, run((a) => app({ metodo: "GET", ruta: `/api/videos/${a.video_id}` })));

  server.registerTool("aprobar", {
    title: "Aprobar una imagen, un clip o un montaje",
    description:
      "Aprueba como Emmanuel: la imagen (result_id de imagenes_y_clips) y el flujo sigue solo al clip; el clip (result_id); o el montaje terminado. " +
      "Usa las mismas funciones que la web.",
    inputSchema: z.object({
      video_id: videoId,
      que: z.enum(["imagen", "clip", "montaje"]),
      result_id: z.number().int().positive().optional().describe("Obligatorio para imagen y clip"),
      tramo,
    }),
  }, run(async (a) => {
    if (a.que === "montaje") return app({ metodo: "POST", ruta: `/api/videos/${a.video_id}/revisar-montaje`, cuerpo: { action: "approve" } });
    if (!a.result_id) throw new HttpError(400, "Dime el result_id (sale en imagenes_y_clips).");
    if (a.que === "imagen") return app({ metodo: "POST", ruta: `/api/videos/${a.video_id}/imagen/aprobar`, cuerpo: { resultId: a.result_id, ...(a.tramo ? { tramo: a.tramo } : {}) } });
    return app({ metodo: "POST", ruta: `/api/videos/${a.video_id}/clip/aprobar`, cuerpo: { resultId: a.result_id } });
  }));

  server.registerTool("rechazar", {
    title: "Rechazar con «¿Qué corrijo?»",
    description:
      "Rechaza la imagen, el clip o el montaje con la corrección escrita, como la caja «¿Qué corrijo?» de la app: sale UN solo intento nuevo con esa corrección " +
      "(rechazar es corregir; nada se regenera a escondidas). Escribe la corrección concreta y en positivo (qué tiene que verse).",
    inputSchema: z.object({
      video_id: videoId,
      que: z.enum(["imagen", "clip", "montaje"]),
      correccion: z.string().min(3).max(4000).describe("Qué corregir, en las palabras de Emmanuel"),
      tramo,
    }),
  }, run(async (a) => {
    if (a.que === "montaje") return app({ metodo: "POST", ruta: `/api/videos/${a.video_id}/revisar-montaje`, cuerpo: { action: "reject", reason: a.correccion } });
    if (a.que === "imagen") return app({ metodo: "POST", ruta: `/api/videos/${a.video_id}/imagen/rechazar`, cuerpo: { reason: a.correccion, ...(a.tramo ? { tramo: a.tramo } : {}) } });
    return app({ metodo: "POST", ruta: `/api/videos/${a.video_id}/clip/rechazar`, cuerpo: { reason: a.correccion } });
  }));

  server.registerTool("rehacer_desde_tarjeta", {
    title: "Rehacer desde la tarjeta",
    description: "Vuelve a hacer la imagen o el clip desde las indicaciones actuales de la tarjeta (tras editarla con editar_tarjeta), como el botón de la app.",
    inputSchema: z.object({ video_id: videoId, que, motivo: z.string().max(4000).optional() }),
  }, run(async (a) => {
    const lote = await loteDe(a.video_id);
    return app({ metodo: "POST", ruta: `/api/lotes/${lote}/videos/${a.video_id}/rehacer`, cuerpo: { kind: a.que === "imagen" ? "frame" : "clip", reason: a.motivo } });
  }));

  server.registerTool("editar_tarjeta", {
    title: "Editar la tarjeta de un vídeo",
    description:
      "Cambia la tarjeta como en la app (los mismos campos que guarda la web): note (indicaciones), adaptation, title, variantId, avatarMode, avatarLibraryId, " +
      "songId, audioMode, clipModel, clipResolution, kind, hookSeconds, frameCount, dubDialogue, editReferenceUrl… Mira ver_video para los valores actuales. " + modelosDescripcion,
    inputSchema: z.object({ video_id: videoId, cambios: tarjetaSchema }),
  }, run((a) => app({ metodo: "PUT", ruta: `/api/videos/${a.video_id}`, cuerpo: normalizarAudio(a.cambios) })));

  server.registerTool("editar_lote", {
    title: "Editar ajustes de lote o producto del lote",
    description: "Cambia los mismos ajustes que la web. Sin producto_id: name, frameCount, autoAnalyze, dubDialogue, autoConfirm, budgetCredits. Con producto_id: notes, editReferenceUrl, clipModel (modelo del grupo). El flujo actual no usa presupuesto previo ni detiene la generación por autoConfirm. " + modelosDescripcion,
    inputSchema: z.object({ lote_id: loteId, producto_id: z.number().int().positive().optional(), cambios: z.record(z.string(), z.unknown()) }),
  }, run((a) => app({ metodo: a.producto_id ? "PUT" : "PATCH", ruta: `/api/lotes/${a.lote_id}${a.producto_id ? `/productos/${a.producto_id}` : ""}`, cuerpo: a.cambios })));

  server.registerTool("enviar_lote", {
    title: "Enviar un lote",
    description: "Envía un lote creado con enviar:false (o hecho con llamar_app): desglosa y el flujo automático sigue solo. Solo una vez por lote.",
    inputSchema: z.object({ lote_id: loteId }),
  }, run((a) => app({ metodo: "POST", ruta: `/api/lotes/${a.lote_id}/enviar` })));

  server.registerTool("enlace_descarga", {
    title: "Enlace para abrir o descargar algo de la app",
    description:
      "Da un enlace firmado (7 días) para abrir sin sesión una ruta GET de la app: foto de producto (/api/fotos/ID), miniatura (/api/resultados/ID/miniatura), " +
      "clip (/api/videos/ID/clip/descargar), montaje (/api/videos/ID/montaje/video), canción (/api/canciones/ID/audio), avatar (/api/avatares/ID/imagen), " +
      "montajes de un lote en zip (/api/lotes/ID/editados?zip=1)…",
    inputSchema: z.object({ ruta: z.string().min(5).max(500) }),
    annotations: { readOnlyHint: true },
  }, run(async (a) => {
    const [ruta] = a.ruta.split("?");
    const prohibido = motivoProhibido("GET", ruta);
    if (prohibido) throw new HttpError(403, prohibido);
    return enlaceRuta(ctx.base, ctx.clave, a.ruta);
  }));

  server.registerTool("llamar_app", {
    title: "Cualquier otra cosa de la app",
    description:
      "Llama a cualquier ruta de la API de la app como Emmanuel (lo mismo que hace la web), para todo lo que no tiene herramienta propia. Lectura (GET): " +
      "/api/productos, /api/productos/ID (fotos, variantes, tarjetas), /api/productos/ID/videos, /api/lotes, /api/videos/ID/desglose, /api/videos/ID/detalles, " +
      "/api/canciones, /api/avatares, /api/personas, /api/biblioteca, /api/conceptos, /api/gasto, /api/comprobacion, /api/comprobacion/rechazos, /api/publicaciones, /api/referencias, /api/cerebro… " +
      "Acciones (POST/PUT/PATCH): crear lote (POST /api/lotes {name}), añadir vídeos (POST /api/lotes/ID/videos), confirmar o continuar un lote, responder preguntas " +
      "(/api/lotes/ID/preguntas), montar (POST /api/videos/ID/montaje), cambiar textos del montaje, crear productos y variantes, subir referencias por enlace… " +
      "NO se puede borrar nada ni tocar ajustes, claves, usuarios, conexiones, el Mac ni las reglas. Si una ruta da 404 o 405, prueba la vecina o pregunta.",
    inputSchema: z.object({
      metodo: z.enum(METODOS),
      ruta: z.string().min(5).max(300).describe("Empieza por /api/, sin «?»"),
      consulta: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).optional().describe("Parámetros de la URL"),
      cuerpo: z.unknown().optional().describe("Cuerpo JSON para POST/PUT/PATCH"),
    }),
  }, run(async (a) => {
    const r = await llamarApp(ctx.user, { metodo: a.metodo, ruta: a.ruta, consulta: a.consulta, cuerpo: a.cuerpo }, { base: ctx.base, clave: ctx.clave, fetch: ctx.fetch });
    return r;
  }));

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
