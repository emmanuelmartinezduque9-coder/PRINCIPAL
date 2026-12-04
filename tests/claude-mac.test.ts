import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { getDb, getPool, getSetting, schema, setSetting } from "@/db/client";
import { createGateway, LlmCapReachedError, type LlmCall, type MacBridge } from "@/llm/gateway";
import { agentHeartbeat, claimTask, createAgentToken, expireLeases, finishTask, LEASE_MS } from "@/server/agent";
import { login, type AuthUser } from "@/server/auth";
import {
  CLAUDE_CODE_TASK,
  MAC_ENGINES_SETTING,
  getMacEngines,
  setMacEngines,
  UNCLAIMED_MS,
  MAC_LIMIT_SETTING,
  macClaudeSummary,
  macRoute,
  runOnMac,
  setMacMode,
} from "@/server/claude-mac";
import { POST as heartbeatRoute } from "@/app/api/agente/latido/route";
import { POST as claimRoute } from "@/app/api/agente/tareas/reclamar/route";
import { POST as finishRoute } from "@/app/api/agente/tareas/[taskId]/terminar/route";
import { fakeMessages } from "./helpers/fake-llm";
import { makeUser, TEST_PASSWORD } from "./helpers/fixtures";
import { truncateAll } from "./helpers/global-setup";

/**
 * Las llamadas a Claude del dueño van al Claude Code de su Mac (0 $); si el Mac no puede, a la API.
 * El Mac es de mentira: reclama y entrega por las mismas rutas que el agente de verdad.
 */

const cookie = vi.hoisted(() => ({ value: undefined as string | undefined }));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => cookie.value ? { value: cookie.value } : undefined }),
}));

let dueno: AuthUser;
let ana: AuthUser;
let token: string;
let agentId: number;

const schemaOut = z.object({ angulo: z.string() });

const req = (user: AuthUser, over: Partial<LlmCall<unknown>> = {}): LlmCall<{ angulo: string }> => ({
  tier: "medium",
  stepKey: "angulos:proponer",
  userId: user.id,
  productId: null,
  rules: [{ slug: "angulos-de-venta", version: 2, body: "Regla de ángulos." }],
  instructions: "Propón un ángulo.",
  content: [
    { type: "text", text: "Producto: cepillo." },
    { type: "image", source: { type: "base64", media_type: "image/png", data: "iVBORw0KGgo=" } },
  ],
  maxTokens: 2_000,
  schema: schemaOut,
  ...(over as object),
});

/** El bridge real pero sin esperas largas. */
const fastBridge: MacBridge = {
  route: (userId) => macRoute(userId),
  run: (input) => runOnMac(input, { sleep: (ms) => new Promise((resolve) => setTimeout(resolve, Math.min(ms, 20))) }),
};

const auth = () => ({ authorization: `Bearer ${token}`, "content-type": "application/json" });

async function claimAsMac(body: unknown = { solo: "claude_code" }): Promise<Response> {
  return claimRoute(new Request("http://web.test/api/agente/tareas/reclamar", { method: "POST", headers: auth(), body: JSON.stringify(body) }));
}

async function finishAsMac(taskId: number, body: unknown): Promise<Response> {
  return finishRoute(new Request(`http://web.test/api/agente/tareas/${taskId}/terminar`, { method: "POST", headers: auth(), body: JSON.stringify(body) }), {
    params: Promise.resolve({ taskId: String(taskId) }),
  });
}

async function beat(claude: string | null = "2.1.330"): Promise<void> {
  const response = await heartbeatRoute(
    new Request("http://web.test/api/agente/latido", { method: "POST", headers: auth(), body: JSON.stringify({ version: "1.8.0", ytDlp: "2026.11.01", claude }) }),
  );
  expect(response.status).toBe(200);
}

/** Un Mac de mentira: espera una llamada, la mira con `inspect` y la contesta con lo que devuelva `answer`. */
async function macAnswers(answer: (task: { taskId: number; uploadId: string; job: Record<string, unknown> }) => unknown): Promise<{ taskId: number; job: Record<string, unknown> }> {
  for (let i = 0; i < 300; i++) {
    const response = await claimAsMac();
    if (response.status === 200) {
      const task = (await response.json()) as { taskId: number; uploadId: string; kind: string; job: Record<string, unknown> };
      expect(task.kind).toBe("claude_code");
      const finished = await finishAsMac(task.taskId, { uploadId: task.uploadId, ...(answer(task) as object) });
      expect(finished.status).toBe(200);
      return task;
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error("No llegó ninguna llamada al Mac.");
}

const goodAnswer = {
  ok: true,
  resultado: {
    text: '{"angulo":"Ahorra tiempo"}',
    structured: { angulo: "Ahorra tiempo" },
    model: "claude-opus-5-5",
    usage: { inputTokens: 1200, outputTokens: 80, cacheReadTokens: 0, cacheWriteTokens: 0 },
    apiEquivalentMicros: 3_200,
    webSources: [],
    stopReason: "end",
  },
};

async function ledger() {
  const { rows } = await getPool().query<{ status: string; cost: number; reserved: number; detail: Record<string, unknown>; step: string; model: string }>(
    `select status, cost_micros::int as cost, reserved_micros::int as reserved, detail, step_key as step, model from spend_entries order by id`,
  );
  return rows;
}

beforeEach(async () => {
  cookie.value = undefined;
  await truncateAll();
  dueno = await makeUser("dueno");
  ana = await makeUser("colaborador");
  await getDb().update(schema.invites).set({ invitedBy: dueno.id }).where(eq(schema.invites.email, ana.email));
  ({ agentId, token } = await createAgentToken(dueno, "Mac de prueba"));
  await beat();
});

describe("por dónde va una llamada", () => {
  it("el dueño con Mac conectado y Claude Code con sesión: al Mac", async () => {
    expect(await macRoute(dueno.id)).toEqual({ mode: "solo_mac", usable: true });
  });

  it("una colaboradora usa el Mac del dueño conectado", async () => {
    expect(await macRoute(ana.id)).toEqual({ mode: "solo_mac", usable: true });
  });

  it("sin Claude Code con sesión en el Mac (agente antiguo): apagado", async () => {
    await beat(null);
    expect(await macRoute(dueno.id)).toEqual({ mode: "solo_mac", usable: false, reason: "apagado" });
  });

  it("Mac sin señales: apagado; rechaza «Solo API»", async () => {
    await agentHeartbeat(agentId, { version: "1.8.0", ytDlp: null, claude: "2.1.330" }, new Date(Date.now() - 5 * 60_000));
    await getDb().update(schema.agents).set({ lastSeenAt: new Date(Date.now() - 5 * 60_000) }).where(eq(schema.agents.id, agentId));
    expect(await macRoute(dueno.id)).toMatchObject({ usable: false, reason: "apagado" });
    await expect(setMacMode(dueno, "api")).rejects.toMatchObject({ status: 400 });
    expect(await macRoute(dueno.id)).toMatchObject({ mode: "solo_mac", usable: false, reason: "apagado" });
  });

  it("sin Mac registrado, dueño y colaboradora esperan sin API", async () => {
    await getDb().update(schema.agents).set({ revokedAt: new Date() }).where(eq(schema.agents.id, agentId));
    const api = fakeMessages([]);
    const gateway = createGateway({ client: api.client, mac: fastBridge });
    for (const user of [dueno, ana]) {
      expect(await macRoute(user.id)).toEqual({ mode: "solo_mac", usable: false, reason: "apagado" });
      await expect(gateway.call(req(user))).rejects.toBeInstanceOf(LlmCapReachedError);
    }
    expect(api.calls).toHaveLength(0);
    expect(await ledger()).toHaveLength(0);
  });

  it("el latido avisa (y reanuda los trabajos en pausa) solo cuando Claude Code pasa a tener sesión", async () => {
    // beforeEach ya latió con Claude Code: no es nuevo.
    expect(await agentHeartbeat(agentId, { version: "1.8.0", ytDlp: null, claude: "2.1.330" })).toEqual({ claudeReady: false });
    expect(await agentHeartbeat(agentId, { version: "1.8.0", ytDlp: null, claude: null })).toEqual({ claudeReady: false });
    expect(await agentHeartbeat(agentId, { version: "1.8.0", ytDlp: null, claude: "2.1.330" })).toEqual({ claudeReady: true });
  });

  it("el motivo de que Claude Code no esté listo llega a Ajustes; con sesión, se borra", async () => {
    const { listAgents } = await import("@/server/agent");
    await agentHeartbeat(agentId, { version: "1.8.1", ytDlp: null, claude: null, claudeMotivo: "Claude Code rechaza la sesión: lanza conectar-claude.sh" });
    expect((await listAgents(dueno))[0]).toMatchObject({ claude: null, claudeMotivo: "Claude Code rechaza la sesión: lanza conectar-claude.sh" });
    await agentHeartbeat(agentId, { version: "1.8.1", ytDlp: null, claude: "2.1.330", claudeMotivo: "viejo" });
    expect((await listAgents(dueno))[0]).toMatchObject({ claude: "2.1.330", claudeMotivo: null });
  });

  it("solo el dueño cambia el modo, y solo a uno válido", async () => {
    await expect(setMacMode(ana, "solo_mac")).rejects.toMatchObject({ status: 403 });
    await expect(setMacMode(dueno, "gratis")).rejects.toMatchObject({ status: 400 });
    await setMacMode(dueno, "solo_mac");
    expect(await macRoute(dueno.id)).toEqual({ mode: "solo_mac", usable: true });
  });
});

describe("llamada hecha en el Mac", () => {
  it("devuelve lo mismo que la API, a 0 $ en el libro, sin tocar la API", async () => {
    const api = fakeMessages([]);
    const gateway = createGateway({ client: api.client, mac: fastBridge });
    const [result, task] = await Promise.all([gateway.call(req(dueno)), macAnswers(() => goodAnswer)]);

    expect(result.data).toEqual({ angulo: "Ahorra tiempo" });
    expect(result.text).toBe('{"angulo":"Ahorra tiempo"}');
    expect(result.costMicros).toBe(0);
    expect(result.ruleVersions).toEqual({ "angulos-de-venta": 2 });
    expect(api.calls).toHaveLength(0);

    // Lo que viajó al Mac: el sistema (reglas + instrucciones), el mensaje con la foto, el esquema, modelo y esfuerzo.
    expect(task.job.system).toContain("Regla de ángulos.");
    expect(task.job.system).toContain("Propón un ángulo.");
    expect(task.job.content).toEqual(req(dueno).content);
    expect(task.job.jsonSchema).toMatchObject({ type: "object", properties: { angulo: { type: "string" } } });
    expect(task.job).toMatchObject({ model: "claude-opus-5-5", effort: "high", maxTokens: 2_000, web: null });

    const rows = await ledger();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ status: "settled", cost: 0, reserved: 0, step: "angulos:proponer", model: "claude-opus-5-5" });
    expect(rows[0].detail).toMatchObject({ via: "mac", apiEquivalentMicros: 3_200, macTaskId: task.taskId });

    // La tarea ya no guarda el mensaje (ni la foto): solo la respuesta.
    const [stored] = await getDb().select().from(schema.agentTasks).where(eq(schema.agentTasks.id, task.taskId));
    expect(stored.status).toBe("done");
    expect(JSON.stringify(stored.payload)).not.toContain("iVBORw0KGgo=");

    const summary = await macClaudeSummary(dueno);
    expect(summary).toMatchObject({ mode: "solo_mac", macCalls: 1, savedMicros: 3_200, apiFallbacks: 0 });
  });

  it("con búsqueda en internet: el Mac busca y las fuentes llegan como `webSources`", async () => {
    const gateway = createGateway({ client: fakeMessages([]).client, mac: fastBridge });
    const call = req(dueno, { web: { searches: 3, fetches: 2, country: "DE" } });
    const [result, task] = await Promise.all([
      gateway.call(call),
      macAnswers(() => ({
        ok: true,
        resultado: { ...goodAnswer.resultado, text: 'Mirado.\n```json\n{"angulo":"Regalo"}\n```', structured: null, webSources: ["https://ejemplo.de/a"] },
      })),
    ]);
    expect(result.data).toEqual({ angulo: "Regalo" });
    expect(result.webSources).toEqual(["https://ejemplo.de/a"]);
    expect(task.job.jsonSchema).toBeNull();
    expect(task.job.system).toContain("```json");
    expect(task.job.system).toContain("DE");
    expect(task.job.web).toEqual({ searches: 3, fetches: 2, country: "DE" });
  });

  it("la cola normal de enlaces nunca da una llamada de Claude (ni a un agente antiguo)", async () => {
    const gateway = createGateway({ client: fakeMessages([]).client, mac: fastBridge });
    const pending = gateway.call(req(dueno));
    for (let i = 0; i < 50; i++) {
      const [row] = await getDb().select().from(schema.agentTasks).where(eq(schema.agentTasks.kind, CLAUDE_CODE_TASK));
      if (row) break;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    expect(await claimTask(agentId, new Date(), { can: ["enlace_medio", "perfil", "pinterest", "datos"] })).toBeNull();
    expect((await claimAsMac({ puede: ["perfil"] })).status).toBe(204);
    await macAnswers(() => goodAnswer);
    await pending;
  });

  it("la colaboradora llama por el Mac del dueño y el gasto a 0 $ queda a su nombre", async () => {
    const api = fakeMessages([]);
    const gateway = createGateway({ client: api.client, mac: fastBridge });
    const [result, task] = await Promise.all([gateway.call(req(ana)), macAnswers(() => goodAnswer)]);
    expect(result.data).toEqual({ angulo: "Ahorra tiempo" });
    expect(result.costMicros).toBe(0);
    expect(api.calls).toHaveLength(0);
    const [stored] = await getDb().select().from(schema.agentTasks).where(eq(schema.agentTasks.id, task.taskId));
    expect(stored).toMatchObject({ createdBy: ana.id, agentId, status: "done" });
    const [entry] = await getDb().select().from(schema.spendEntries);
    expect(entry).toMatchObject({ userId: ana.id, costMicros: 0, detail: { via: "mac", macTaskId: task.taskId } });
  });
});

describe("cuando el Mac no puede", () => {
  it("límite del plan: pausa esta llamada y las siguientes sin API", async () => {
    const api = fakeMessages([]);
    const gateway = createGateway({ client: api.client, mac: fastBridge });
    await Promise.all([
      expect(gateway.call(req(dueno))).rejects.toBeInstanceOf(LlmCapReachedError),
      macAnswers(() => ({ ok: false, error: "Claude AI usage limit reached", limite: true })),
    ]);
    expect(await getSetting(MAC_LIMIT_SETTING)).toBeTruthy();
    await expect(gateway.call(req(dueno))).rejects.toBeInstanceOf(LlmCapReachedError);
    expect(api.calls).toHaveLength(0);
    expect(await ledger()).toHaveLength(0);
  });

  it.each(["fallo", "grande"] as const)("%s del Mac: error reintentable sin API", async (reason) => {
    const api = fakeMessages([]);
    const gateway = createGateway({ client: api.client, mac: {
      route: fastBridge.route,
      run: async () => ({ ok: false, reason, detail: "No se pudo ejecutar" }),
    } });
    await expect(gateway.call(req(dueno))).rejects.toMatchObject({ name: "LlmCallError", charged: "no" });
    expect(api.calls).toHaveLength(0);
    expect(await ledger()).toHaveLength(0);
  });

  it("el Mac se apaga con la llamada en cola: agota dos reintentos antes de pausar", async () => {
    const api = fakeMessages([]);
    let current = new Date();
    const gateway = createGateway({ client: api.client, mac: {
      route: fastBridge.route,
      run: (input) => runOnMac(input, { now: () => current, sleep: async () => {
        current = new Date(current.getTime() + UNCLAIMED_MS + 1);
        await getDb().update(schema.agents).set({ lastSeenAt: new Date(current.getTime() - 5 * 60_000) }).where(eq(schema.agents.id, agentId));
      } }),
    } });
    await expect(gateway.call(req(dueno))).rejects.toBeInstanceOf(LlmCapReachedError);
    expect(api.calls).toHaveLength(0);
    const [task] = await getDb().select().from(schema.agentTasks);
    expect(task).toMatchObject({ status: "failed", payload: null, autoRetry: 2 });
    // Un Mac que vuelve tarde ya no la puede entregar.
    expect((await claimAsMac()).status).toBe(204);
  });

  it("Mac apagado: colaboradora y dueño quedan en pausa sin llamar a la API", async () => {
    await setMacMode(dueno, "solo_mac");
    await beat(null);
    const api = fakeMessages([]);
    const gateway = createGateway({ client: api.client, mac: fastBridge });
    for (const user of [ana, dueno]) {
      await expect(gateway.call(req(user))).rejects.toBeInstanceOf(LlmCapReachedError);
    }
    expect(api.calls).toHaveLength(0);
    expect(await ledger()).toHaveLength(0);
  });

  it("una respuesta del Mac que no se entiende se rechaza (400) y la llamada no se da por hecha", async () => {
    const gateway = createGateway({ client: fakeMessages([{ text: '{"angulo":"API"}' }]).client, mac: fastBridge });
    const pending = gateway.call(req(dueno));
    let task: { taskId: number; uploadId: string } | null = null;
    for (let i = 0; i < 300 && !task; i++) {
      const response = await claimAsMac();
      if (response.status === 200) task = (await response.json()) as { taskId: number; uploadId: string };
      else await new Promise((resolve) => setTimeout(resolve, 10));
    }
    expect((await finishAsMac(task!.taskId, { uploadId: task!.uploadId, ok: true, resultado: { nada: 1 } })).status).toBe(400);
    expect((await finishAsMac(task!.taskId, { uploadId: "otra", ok: true, resultado: goodAnswer.resultado })).status).toBe(409);
    expect((await finishAsMac(task!.taskId, { uploadId: task!.uploadId, ...goodAnswer })).status).toBe(200);
    expect((await pending).data).toEqual({ angulo: "Ahorra tiempo" });
  });
});

describe("motor por paso y comparación", () => {
  it("los ajustes tienen los valores por defecto y solo el dueño puede cambiarlos", async () => {
    const { getMacEngines, setMacEngines } = await import("@/server/claude-mac");
    const { DEFAULT_MAC_ENGINES } = await import("@/llm/mac-engines");
    expect(await getMacEngines()).toEqual(DEFAULT_MAC_ENGINES);
    await expect(setMacEngines(ana, DEFAULT_MAC_ENGINES)).rejects.toMatchObject({ status: 403 });
    await expect(setMacEngines(dueno, { ...DEFAULT_MAC_ENGINES, sala: "otro" })).rejects.toMatchObject({ status: 400 });
    const engines = { ...DEFAULT_MAC_ENGINES, sala: "codex" as const };
    await setMacEngines(dueno, engines);
    expect((await macClaudeSummary(dueno)).engines).toEqual(engines);
  });

  it("la API de ajustes rechaza a la colaboradora y acepta al dueño", async () => {
    const { PUT } = await import("@/app/api/ajustes/claude/route");
    const { DEFAULT_MAC_ENGINES } = await import("@/llm/mac-engines");
    const request = () => new Request("http://web.test/api/ajustes/claude", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ engines: { ...DEFAULT_MAC_ENGINES, sala: "codex" } }) });
    cookie.value = (await login(ana.email, TEST_PASSWORD))!.token;
    expect((await PUT(request())).status).toBe(403);
    cookie.value = (await login(dueno.email, TEST_PASSWORD))!.token;
    const response = await PUT(request());
    expect(response.status).toBe(200);
    expect((await response.json()).engines.sala).toBe("codex");
  });

  it("Codex con sesión puede trabajar sin Claude y sin quedar bloqueado por su límite", async () => {
    await agentHeartbeat(agentId, { version: "1.9.0", ytDlp: null, claude: null, codex: "ChatGPT" });
    await setMacEngines(dueno, { ...await getMacEngines(), desglose: "codex" });
    const { MAC_LIMIT_SETTING } = await import("@/server/claude-mac");
    const { setSetting } = await import("@/db/client");
    await setSetting(MAC_LIMIT_SETTING, new Date(Date.now() + 60_000).toISOString());
    expect(await macRoute(dueno.id, new Date(), "video.desglose:1:desglose:hash")).toMatchObject({ usable: true });
    expect(await macRoute(dueno.id)).toMatchObject({ usable: false, reason: "limite" });
  });

  it("manda engine comparar y el endpoint guarda el resultado validado con el Zod original", async () => {
    await setMacEngines(dueno, { ...await getMacEngines(), desglose: "comparar" });
    const { POST: comparisonRoute } = await import("@/app/api/agente/comparaciones/route");
    const gateway = createGateway({ client: fakeMessages([]).client, mac: fastBridge });
    const key = "video.desglose:1:desglose:hash";
    const [result, task] = await Promise.all([
      gateway.call(req(dueno, { stepKey: key })),
      macAnswers((task) => { expect(task.job.engine).toBe("comparar"); return goodAnswer; }),
    ]);
    expect(result.data).toEqual({ angulo: "Ahorra tiempo" });
    const [pending] = await getDb().select().from(schema.llmComparisons);
    expect(pending).toMatchObject({ agentTaskId: task.taskId, paso: "desglose", codexValid: null });
    const post = (body: unknown, headers = auth()) => comparisonRoute(new Request("http://web.test/api/agente/comparaciones", { method: "POST", headers, body: JSON.stringify(body) }));
    const comparison = { taskId: task.taskId, uploadId: pending.uploadId, stepKey: "una clave manipulada", claudeMs: 12, codexMs: 34, claudeText: result.text, codexText: '{"angulo":"Codex"}', codexError: null };
    expect((await post(comparison, { "content-type": "application/json" } as ReturnType<typeof auth>)).status).toBe(401);
    expect((await post({ ...comparison, uploadId: "otra reserva" })).status).toBe(409);
    expect((await post(comparison)).status).toBe(200);
    const [stored] = await getDb().select().from(schema.llmComparisons);
    expect(stored).toMatchObject({ stepKey: key, claudeMs: 12, codexMs: 34, codexText: comparison.codexText, codexValid: true });
    expect((await post({ ...comparison, codexText: '{"angulo":123}' })).status).toBe(200);
    expect((await getDb().select().from(schema.llmComparisons))[0].codexValid).toBe(false);
  });

  it("Codex que no pasa Zod se repite una vez en el Mac con Claude", async () => {
    const { setMacEngines, getMacEngines } = await import("@/server/claude-mac");
    await setMacEngines(dueno, { ...await getMacEngines(), otros: "codex" });
    const api = fakeMessages([]);
    const gateway = createGateway({ client: api.client, mac: fastBridge });
    const answering = async () => {
      await macAnswers((task) => {
        expect(task.job.engine).toBe("codex");
        return { ok: true, resultado: { ...goodAnswer.resultado, model: "codex:test", structured: { angulo: 123 } } };
      });
      await macAnswers((task) => { expect(task.job.engine).toBe("claude"); return goodAnswer; });
    };
    const [result] = await Promise.all([gateway.call(req(dueno)), answering()]);
    expect(result.data).toEqual({ angulo: "Ahorra tiempo" });
    expect(api.calls).toHaveLength(0);
    expect(await getDb().select().from(schema.agentTasks)).toHaveLength(2);
  });

  it("si ambos motores incumplen Zod, error reintentable sin API", async () => {
    const { setMacEngines, getMacEngines } = await import("@/server/claude-mac");
    await setMacEngines(dueno, { ...await getMacEngines(), otros: "codex" });
    const api = fakeMessages([{ text: '{"angulo":"API"}' }]);
    const gateway = createGateway({ client: api.client, mac: fastBridge });
    const bad = () => ({ ok: true, resultado: { ...goodAnswer.resultado, structured: { angulo: 123 } } });
    await Promise.all([expect(gateway.call(req(dueno))).rejects.toMatchObject({ name: "LlmCallError" }), (async () => { await macAnswers(bad); await macAnswers(bad); })()]);
    expect(api.calls).toHaveLength(0);
    expect(await getDb().select().from(schema.agentTasks)).toHaveLength(2);
  });
});

describe("aviso de sesión y gasto reciente del dueño", () => {
  async function entry(at: Date, detail: object, userId = dueno.id, costMicros = 120_000) {
    await getDb().insert(schema.spendEntries).values({ userId, provider: "claude", model: "claude-opus-5-5",
      stepKey: "aviso:test", status: "settled", reservedMicros: 0, costMicros, createdAt: at, detail });
  }

  it("muestra fallbacks recientes propios, suma coste y desaparece tras una llamada por Mac", async () => {
    const { macSessionWarning } = await import("@/server/claude-mac");
    const now = new Date("2026-12-01T12:00:00Z");
    await getDb().update(schema.agents).set({ lastSeenAt: null }).where(eq(schema.agents.id, agentId));
    await entry(new Date("2026-12-01T09:00:00Z"), { macFallback: "apagado" });
    await entry(new Date("2026-12-01T11:00:00Z"), { macFallback: "apagado" });
    await entry(new Date("2026-12-01T11:30:00Z"), { macFallback: "auth" });
    await entry(new Date("2026-12-01T11:40:00Z"), { macFallback: "apagado" }, ana.id);
    await entry(new Date("2026-12-01T11:45:00Z"), { macFallback: null });
    expect(await macSessionWarning(dueno, now)).toEqual({ calls: 2, costMicros: 240_000, since: "2026-12-01T11:00:00.000Z" });
    expect(await macSessionWarning(ana, now)).toBeNull();
    await entry(new Date("2026-12-01T11:50:00Z"), { via: "mac" }, dueno.id, 0);
    expect(await macSessionWarning(dueno, now)).toBeNull();
    await entry(new Date("2026-12-01T11:55:00Z"), { macFallback: "apagado" });
    expect((await macSessionWarning(dueno, now))?.calls).toBe(1);
    expect(await macSessionWarning(dueno, new Date("2026-12-01T15:00:00Z"))).toBeNull();
  });

  it("avisa solo con latido reciente sin Claude y se limpia al recuperar sesión", async () => {
    const { macSessionWarning } = await import("@/server/claude-mac");
    const now = new Date();
    await agentHeartbeat(agentId, { version: "1.8.0", ytDlp: null, claude: null }, now);
    expect(await macSessionWarning(dueno, now)).toEqual({ calls: 0, costMicros: 0, since: now.toISOString() });
    await entry(new Date(now.getTime() - 30_000), { macFallback: "apagado" });
    await agentHeartbeat(agentId, { version: "1.8.0", ytDlp: null, claude: "2.1" }, now);
    expect(await macSessionWarning(dueno, now)).toBeNull();
  });
});

describe("recuperación de llamadas cortadas sin fallar el desglose", () => {
  const job = { engine: "claude" as const, system: "Reglas", content: "Desglosa", jsonSchema: null, model: "sonnet", effort: "medium", maxTokens: 2000, web: null };
  async function enqueue(now: Date) {
    const [row] = await getDb().insert(schema.agentTasks).values({ kind: CLAUDE_CODE_TASK, url: "claude-code:video.desglose:1:desglose:h", createdBy: dueno.id, payload: { job }, createdAt: now, updatedAt: now }).returning();
    return row.id;
  }
  async function read(id: number) {
    return (await getDb().select().from(schema.agentTasks).where(eq(schema.agentTasks.id, id)))[0];
  }
  it("caducar una reserva conserva el mensaje; dos cortes se reencolan y el tercero falla", async () => {
    let now = new Date();
    const id = await enqueue(now);
    let oldUpload = "";
    for (let attempt = 0; attempt < 3; attempt++) {
      const task = await claimTask(agentId, now, { solo: CLAUDE_CODE_TASK });
      expect(task?.taskId).toBe(id);
      expect(task!.uploadId).not.toBe(oldUpload);
      oldUpload = task!.uploadId;
      now = new Date(now.getTime() + LEASE_MS + 1);
      await expireLeases(now);
      const row = await read(id);
      expect(row.status).toBe(attempt < 2 ? "queued" : "failed");
      expect(row.autoRetry).toBe(Math.min(attempt + 1, 2));
      expect(row.payload).toEqual(attempt < 2 ? { job } : null);
      expect(row.uploadId).toBeNull();
      await expect(finishTask(agentId, id, { ok: true, uploadId: oldUpload, resultado: goodAnswer.resultado }, now)).rejects.toMatchObject({ status: 409 });
    }
  });
  it("finishTask reencola una ejecución cortada y permite terminar con una reserva nueva", async () => {
    const now = new Date();
    const id = await enqueue(now);
    const first = await claimTask(agentId, now, { solo: CLAUDE_CODE_TASK });
    await finishTask(agentId, id, { ok: false, uploadId: first!.uploadId, error: "Claude Code terminó sin respuesta." }, now);
    expect(await read(id)).toMatchObject({ status: "queued", autoRetry: 1, payload: { job } });
    const second = await claimTask(agentId, now, { solo: CLAUDE_CODE_TASK });
    expect(second!.uploadId).not.toBe(first!.uploadId);
    await finishTask(agentId, id, { ...goodAnswer, ok: true, uploadId: second!.uploadId }, now);
    expect(await read(id)).toMatchObject({ status: "done", autoRetry: 1 });
  });
  it("la pasarela espera al nuevo intento tras perder la reserva y devuelve su resultado", async () => {
    let now = new Date();
    let sleeps = 0;
    let id = 0;
    let oldUpload = "";
    const outcome = await runOnMac({ userId: dueno.id, stepKey: "video.desglose:1:desglose:h", job }, {
      now: () => now,
      sleep: async () => {
        if (sleeps++ === 0) {
          const first = await claimTask(agentId, now, { solo: CLAUDE_CODE_TASK });
          id = first!.taskId;
          oldUpload = first!.uploadId;
          now = new Date(now.getTime() + LEASE_MS + 1);
        } else {
          expect(await read(id)).toMatchObject({ status: "queued", autoRetry: 1, payload: { job } });
          await agentHeartbeat(agentId, { version: "1.13.0", ytDlp: null, claude: "2.1" }, now);
          const next = await claimTask(agentId, now, { solo: CLAUDE_CODE_TASK });
          expect(next!.taskId).toBe(id);
          expect(next!.uploadId).not.toBe(oldUpload);
          await finishTask(agentId, id, { ...goodAnswer, ok: true, uploadId: next!.uploadId }, now);
        }
      },
    });
    expect(outcome).toMatchObject({ ok: true, taskId: id, answer: { structured: { angulo: "Ahorra tiempo" } } });
    expect(sleeps).toBe(2);
  });
  it("apaga configuraciones antiguas de comparación y permite reactivarlas expresamente", async () => {
    const old = { desglose: "comparar", pinterest: "comparar", sala: "comparar", rotulos: "comparar", voz: "comparar", otros: "claude" } as const;
    await setSetting(MAC_ENGINES_SETTING, old);
    expect(Object.values(await getMacEngines()).every((engine) => engine === "claude")).toBe(true);
    await setMacEngines(dueno, old);
    expect(await getMacEngines()).toEqual(old);
  });
});
