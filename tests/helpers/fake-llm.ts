import Anthropic from "@anthropic-ai/sdk";
import type { NarrativeSegment } from "@/server/videos/segment-plan";
import type { Usage } from "@/llm/models";

/**
 * Cliente de Claude simulado para las pruebas: responde lo que diga el guion, en orden, y
 * guarda cada petición recibida. Nunca hay red ni se gasta nada.
 */

export interface FakeReply {
  text?: string;
  usage?: Partial<Usage>;
  /** Por defecto `"end_turn"`. */
  stopReason?: string;
  /** Modelo que dice haber respondido; por defecto, el que se pidió. */
  model?: string;
  /** En vez de responder, la llamada falla con este error. */
  error?: Error;
  /** Categoría del rechazo (`stop_details.category`) cuando `stopReason` es `"refusal"`. */
  refusalCategory?: string;
  /** Intentos que el servidor dice haber hecho (`usage.iterations`), p. ej. al pasar a un modelo de reserva. */
  attempts?: Array<{ type?: "message" | "fallback_message"; model: string; usage?: Partial<Usage> }>;
  /** Región donde dice haberse ejecutado (`usage.inference_geo`). */
  inferenceGeo?: string;
  /** Devuelve esto tal cual, sin darle forma de mensaje: para respuestas que no se entienden. */
  raw?: unknown;
  /** Bloques que van antes del texto (p. ej. resultados de `web_search` / `web_fetch`). */
  blocks?: unknown[];
  /** Búsquedas en internet que dice haber hecho (`usage.server_tool_use.web_search_requests`). */
  webSearches?: number;
}

export type FakeCall = Anthropic.Beta.Messages.MessageCreateParamsNonStreaming;
type MessagesClient = Pick<Anthropic["beta"]["messages"], "create">;

function tokenCounts(usage: Partial<Usage> = {}) {
  return {
    input_tokens: usage.inputTokens ?? 0,
    output_tokens: usage.outputTokens ?? 0,
    cache_read_input_tokens: usage.cacheReadTokens ?? 0,
    cache_creation_input_tokens: usage.cacheWriteTokens ?? 0,
  };
}

export function fakeMessages(script: FakeReply[]): { client: MessagesClient; calls: FakeCall[] } {
  const pending = [...script];
  const calls: FakeCall[] = [];

  const create = async (params: FakeCall) => {
    calls.push(structuredClone(params));
    const reply = pending.shift();
    if (!reply) throw new Error("fakeMessages: el guion no tiene más respuestas.");
    if (reply.error) throw reply.error;
    if ("raw" in reply) return reply.raw;
    const refused = reply.stopReason === "refusal";
    return {
      id: `msg_simulado_${calls.length}`,
      type: "message",
      role: "assistant",
      model: reply.model ?? params.model,
      content: [...(reply.blocks ?? []), ...(reply.text === undefined ? [] : [{ type: "text", text: reply.text, citations: null }])],
      stop_reason: reply.stopReason ?? "end_turn",
      stop_sequence: null,
      stop_details: refused ? { type: "refusal", category: reply.refusalCategory ?? null, explanation: null } : null,
      usage: {
        ...tokenCounts(reply.usage),
        inference_geo: reply.inferenceGeo ?? null,
        server_tool_use: reply.webSearches === undefined ? null : { web_search_requests: reply.webSearches, web_fetch_requests: 0 },
        iterations:
          reply.attempts?.map((attempt) => ({
            type: attempt.type ?? "message",
            model: attempt.model,
            ...tokenCounts(attempt.usage),
          })) ?? null,
      },
    };
  };

  return { client: { create } as unknown as MessagesClient, calls };
}

/** Error como el que lanza el cliente real cuando la API responde con ese estado HTTP (400, 429, 500…). */
export function fakeApiError(status: number): Error {
  return Anthropic.APIError.generate(
    status,
    { type: "error", error: { type: "api_error", message: "Error simulado." } },
    undefined,
    new Headers(),
  );
}

/** Error de conexión del cliente real; `code` es el del sistema (`"ECONNREFUSED"`, `"ECONNRESET"`…). */
export function fakeConnectionError(code: string): Error {
  const socketError = Object.assign(new Error(`connect ${code}`), { code });
  return new Anthropic.APIConnectionError({ cause: new TypeError("fetch failed", { cause: socketError }) });
}

/** El propio SDK para la petición antes de enviarla (una comprobación suya que no pasa). */
export function fakeSdkValidationError(): Error {
  return new Anthropic.AnthropicError("Comprobación simulada del SDK antes de enviar.");
}

/** La llamada tardó demasiado: el cliente real corta y no se sabe si el proveedor la procesó. */
export function fakeTimeoutError(): Error {
  return new Anthropic.APIConnectionTimeoutError();
}

/**
 * Respuesta de la llamada del plan de la tarjeta (`card-plan.ts`), que va antes del desglose siempre que la
 * tarjeta, la adaptación, las notas del producto o las respuestas del dueño traen texto. Por defecto una orden
 * solo del desglose, para que los prompts guardados queden como los devuelve el desglose.
 */
export function planReply(
  orders: Array<{ text: string; phases: string[]; verification?: string }> = [{ text: "Respetar lo escrito en la tarjeta", phases: ["desglose"] }],
  bodySource: "library" | "generated" | "reference" = "reference",
  segments?: NarrativeSegment[],
): FakeReply {
  return {
    text: JSON.stringify({ version: 1, bodySource, ...(segments === undefined ? {} : { segments }), orders: orders.map((order, i) => ({ id: i + 1, verification: "Se ve en el resultado", ...order })) }),
    usage: { inputTokens: 500, outputTokens: 200 },
  };
}

/** ¿Es la llamada del plan de la tarjeta? (para buscar la del desglose entre las llamadas). */
export const isPlanCall = (call: FakeCall) => JSON.stringify(call.system ?? "").includes("órdenes atómicas verificables");

/**
 * Como `fakeMessages`, pero la llamada del plan de la tarjeta (si la hay) se responde sola con `plan` y queda en
 * `planCalls`, no en `calls`: para ayudantes de pruebas que no tratan del plan y no saben si la tarjeta trae texto.
 */
export function fakeMessagesWithPlan(script: FakeReply[], plan: FakeReply = planReply()): { client: MessagesClient; calls: FakeCall[]; planCalls: FakeCall[] } {
  const main = fakeMessages(script);
  const planCalls: FakeCall[] = [];
  const create = async (params: FakeCall) => {
    if (!isPlanCall(params)) return main.client.create(params);
    planCalls.push(structuredClone(params));
    return fakeMessages([plan]).client.create(params);
  };
  return { client: { create } as unknown as MessagesClient, calls: main.calls, planCalls };
}

/** Segmento explícito para fixtures de adaptación; no pretende analizar tarjetas reales. */
export function adaptationPlanReply(requirement: string, bodySource: "library" | "generated" | "reference" = "reference"): FakeReply {
  return planReply([{ text: requirement, phases: ["desglose"], verification: "Se conserva el requisito en el resultado" }], bodySource, [{
    id: "fixture-1", function: "adaptación solicitada", startS: 0, endS: 6, part: "whole",
    requirementIds: [1], requirements: [requirement], requestedModel: null,
    references: ["articulo"], evidence: [], dependencies: [],
    visibleResult: requirement, verification: "Se conserva el requisito en el resultado", prompt: requirement,
    audio: { dialogue: [], ambience: "sonido natural", music: "la elegida para montaje" },
  }]);
}
