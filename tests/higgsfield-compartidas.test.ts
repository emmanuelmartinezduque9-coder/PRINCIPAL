import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { HiggsfieldCard } from "@/components/settings/higgsfield-card";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getDb, getPool, schema } from "@/db/client";
import { eq } from "drizzle-orm";
import { accessTokenFor, completeAuth, disconnect, refreshNow, resetOAuthCache, startAuth } from "@/connectors/higgsfield/oauth";
import { accountKey, higgsfieldAccountFor, personalAccount, requireHiggsfieldAccount, sharedAccount, sharedSlotsOf, SHARED_DISCONNECTED } from "@/connectors/higgsfield/account";
import { createFakeHiggsfield } from "@/connectors/higgsfield/fake";
import { createHiggsfieldPort } from "@/connectors/higgsfield/adapter";
import { assignHiggsfield } from "@/server/higgsfield-assignments";
import { finishConnection, sharedHiggsfieldStatuses, sharedSlotFrom, disconnectHiggsfield, ensureMedia, higgsfieldStatus, probeConnections, startConnection } from "@/server/higgsfield";
import { credentialStatus, readCredential } from "@/server/credentials";
import { login, type AuthUser } from "@/server/auth";
import { setPersonDisabled } from "@/server/people";
import { requireHiggsfieldConnected } from "@/server/videos/upload";
import { executionMacOwner, macRequesters } from "@/server/mac-access";
import { createAgentToken } from "@/server/agent";
import { makeUser, makeProduct, TEST_PASSWORD } from "./helpers/fixtures";
import { createFakeHiggsfieldAuth } from "./helpers/fake-higgsfield";
import { truncateAll } from "./helpers/global-setup";

let cookieToken: string | undefined;
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => cookieToken ? { value: cookieToken } : undefined }) }));
const ORIGIN = "https://x.up.railway.app";
let owner: AuthUser, ana: AuthUser, luis: AuthUser;
let auth: ReturnType<typeof createFakeHiggsfieldAuth>;
const deps = () => ({ fetch: auth.fetch });
async function connect(slot?: number) {
  const account = slot ? sharedAccount(owner.id, slot) : personalAccount(owner.id);
  const { authorizeUrl } = await startAuth(account, ORIGIN, deps());
  await completeAuth(account, ORIGIN, auth.approve(authorizeUrl, `cuenta${slot ?? 0}@hf.test`), deps());
  return account;
}
beforeEach(async () => {
  await truncateAll();
  resetOAuthCache();
  cookieToken = undefined;
  owner = await makeUser("dueno"); ana = await makeUser("colaborador"); luis = await makeUser("colaborador");
  auth = createFakeHiggsfieldAuth();
});

describe("agregar más cuentas (Emmanuel, 16/12/2026)", () => {
  /** Conecta por el camino real de la pantalla: botón «Agregar cuenta» y vuelta de Higgsfield. */
  async function add(email: string) {
    const { authorizeUrl } = await startConnection(owner, ORIGIN, "nueva");
    const back = auth.approve(authorizeUrl, email);
    return finishConnection(owner, ORIGIN, new URLSearchParams(back));
  }
  beforeEach(() => { vi.stubGlobal("fetch", auth.fetch); });
  afterEach(() => { vi.unstubAllGlobals(); });
  const slots = async () => (await sharedSlotsOf(owner.id));

  it("agrega una tercera y una cuarta, y se pueden asignar", async () => {
    for (const n of [1, 2, 3, 4]) expect(await add(`c${n}@hf.test`)).toBe("higgsfield=conectado");
    expect(await slots()).toEqual([1, 2, 3, 4]);
    expect((await credentialStatus(owner.id, sharedAccount(owner.id, 4).kind)).meta.email).toBe("c4@hf.test");
    await assignHiggsfield(owner, ana.id, 4);
    expect(await higgsfieldAccountFor(ana.id)).toEqual(sharedAccount(owner.id, 4));
  });

  it("si Higgsfield vuelve con una ya agregada, avisa y no toca la que había", async () => {
    await add("c1@hf.test"); await add("c2@hf.test");
    const before = await readCredential(owner.id, sharedAccount(owner.id, 1).kind);
    expect(await add("C1@hf.test")).toBe("higgsfield=repetida");
    expect(await slots()).toEqual([1, 2]);
    expect(await readCredential(owner.id, sharedAccount(owner.id, 1).kind)).toEqual(before);
    expect(auth.requests.some(r => r.url.endsWith("/revoke"))).toBe(false);
  });

  it("dos conexiones empezadas a la vez no se pisan", async () => {
    const one = await startConnection(owner, ORIGIN, "nueva"), two = await startConnection(owner, ORIGIN, "nueva");
    for (const [i, { authorizeUrl }] of [one, two].entries())
      expect(await finishConnection(owner, ORIGIN, new URLSearchParams(auth.approve(authorizeUrl, `p${i}@hf.test`)))).toBe("higgsfield=conectado");
    expect(await slots()).toEqual([1, 2]);
  });

  it("al desconectar una sin personas desaparece de la lista; con personas se queda para reconectar", async () => {
    await connect(1); await connect(2); await assignHiggsfield(owner, ana.id, 2);
    await disconnect(sharedAccount(owner.id, 1), deps()); await disconnect(sharedAccount(owner.id, 2), deps());
    expect(await sharedHiggsfieldStatuses(owner)).toMatchObject([{ slot: 2, connected: false }]);
  });

  it("no reutiliza el número de una cuenta borrada que ya generó", async () => {
    const product = await makeProduct(owner);
    const [video] = await getDb().insert(schema.videos).values({ productId: product.id, createdBy: owner.id, title: "Vídeo de prueba" }).returning();
    await getDb().insert(schema.generations).values({ videoId: video.id, userId: owner.id, kind: "clip", round: 1, status: "done", request: {}, count: 1, quotedCredits: 0, hfAccount: accountKey(sharedAccount(owner.id, 3)) });
    expect(await add("otra@hf.test")).toBe("higgsfield=conectado");
    expect(await slots()).toEqual([4]);
  });

  it("solo el dueño agrega y el número se valida", async () => {
    await expect(startConnection(ana, ORIGIN, "nueva")).rejects.toMatchObject({ status: 403 });
    const from = (v: string) => sharedSlotFrom(new Request(`${ORIGIN}/x?cuenta=${v}`));
    expect(from("3")).toBe(3);
    for (const bad of ["0", "-1", "1.5", "x", ""]) expect(() => from(bad)).toThrow("Elige una cuenta válida.");
  });
});

describe("cuentas compartidas", () => {
  it("resuelve cada persona y mantiene la cuenta personal del dueño", async () => {
    await connect(1); await connect(2);
    expect(await higgsfieldAccountFor(ana.id)).toEqual(personalAccount(ana.id));
    await assignHiggsfield(owner, ana.id, 1); await assignHiggsfield(owner, luis.id, 2);
    expect(await higgsfieldAccountFor(ana.id)).toEqual(sharedAccount(owner.id, 1));
    expect(await higgsfieldAccountFor(luis.id)).toEqual(sharedAccount(owner.id, 2));
    expect(await higgsfieldAccountFor(owner.id)).toEqual(personalAccount(owner.id));
    await assignHiggsfield(owner, ana.id, null);
    expect(await higgsfieldAccountFor(ana.id)).toEqual(personalAccount(ana.id));
  });

  it("el hueco queda ligado al dueño y al estado; otra persona no lo consume", async () => {
    const account = sharedAccount(owner.id, 2);
    const url = (await startAuth(account, ORIGIN, deps())).authorizeUrl;
    const back = auth.approve(url);
    await expect(completeAuth(ana.id, ORIGIN, back, deps())).rejects.toThrow("La conexión ha caducado");
    await completeAuth(owner.id, ORIGIN, back, deps());
    expect((await credentialStatus(owner.id, account.kind)).connected).toBe(true);
    expect(await readCredential(owner.id, "higgsfield")).toBeNull();
    expect(await readCredential(ana.id, account.kind)).toBeNull();
    await expect(startAuth(sharedAccount(ana.id, 1), ORIGIN, deps())).rejects.toThrow();
  });

  it.each(["caducidad", "rechazo"])("dos colaboradores refrescan una sola vez por %s", async motivo => {
    if (motivo === "caducidad") auth.state.expiresIn = 30;
    await connect(1);
    await assignHiggsfield(owner, ana.id, 1); await assignHiggsfield(owner, luis.id, 1);
    auth.state.expiresIn = 3600; auth.state.tokenDelayMs = 50;
    const refresh = motivo === "caducidad" ? accessTokenFor : refreshNow;
    const tokens = await Promise.all([ana, luis].map(async user => refresh(await higgsfieldAccountFor(user.id), deps())));
    expect(tokens).toEqual(["hf-acc-2", "hf-acc-2"]);
    expect(auth.tokenRequests("refresh_token")).toHaveLength(1);
    expect((await credentialStatus(owner.id, sharedAccount(owner.id, 1).kind)).meta.needsReconnect).toBe(false);
  });

  it("los huecos y la cuenta personal refrescan por separado", async () => {
    const one = await connect(1), two = await connect(2), personal = await connect();
    await Promise.all([one, two, personal].map(account => refreshNow(account, deps())));
    expect(auth.tokenRequests("refresh_token")).toHaveLength(3);
    await disconnect(one, deps());
    expect((await credentialStatus(owner.id, two.kind)).connected).toBe(true);
    expect((await credentialStatus(owner.id, personal.kind)).connected).toBe(true);
  });

  it("la sonda revisa una vez la cuenta compartida y también los huecos sin asignados", async () => {
    await connect(1); await connect(2);
    await assignHiggsfield(owner, ana.id, 1); await assignHiggsfield(owner, luis.id, 1);
    const fake = createFakeHiggsfield();
    await probeConnections({ higgsfield: fake.port });
    expect(fake.calls.filter(call => call.method === "balance")).toHaveLength(2);
  });

  it("el colaborador recibe correo y saldo sin secretos ni acciones de conexión", async () => {
    await connect(1); await assignHiggsfield(owner, ana.id, 1);
    const status = await higgsfieldStatus(ana, { higgsfield: createFakeHiggsfield().port });
    expect(status).toMatchObject({ sharedSlot: 1, email: "cuenta1@hf.test", connected: true });
    expect(status.credits).not.toBeNull();
    const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } });
    client.setQueryData(["higgsfield", "estado"], status);
    const html = renderToStaticMarkup(createElement(QueryClientProvider, { client }, createElement(HiggsfieldCard)));
    expect(html).toContain("Usas la cuenta compartida");
    expect(html).not.toMatch(/Conectar Higgsfield|Desconectar|Volver a conectar/);
    client.clear();
    expect(JSON.stringify(status)).not.toMatch(/hf-acc|hf-ref|clientId|accessToken|refreshToken/);
    await expect(startConnection(ana, ORIGIN)).rejects.toMatchObject({ status: 403 });
    await expect(disconnectHiggsfield(ana)).rejects.toMatchObject({ status: 403 });
  });

  it("desconectar corta a los asignados aunque tengan conexión personal", async () => {
    const account = await connect(1);
    const personal = personalAccount(ana.id);
    await completeAuth(personal, ORIGIN, auth.approve((await startAuth(personal, ORIGIN, deps())).authorizeUrl), deps());
    await assignHiggsfield(owner, ana.id, 1);
    await disconnect(account, deps());
    expect(await higgsfieldAccountFor(ana.id)).toEqual(account);
    expect((await higgsfieldStatus(ana)).error).toBe(SHARED_DISCONNECTED);
    await expect(requireHiggsfieldConnected(ana.id)).rejects.toMatchObject({ status: 409, message: SHARED_DISCONNECTED });
    await expect(requireHiggsfieldAccount(ana.id)).rejects.toThrow(SHARED_DISCONNECTED);
    await expect(createHiggsfieldPort({ fetch: auth.fetch }).balance(ana.id)).rejects.toThrow(SHARED_DISCONNECTED);
  });

  it("solo permite asignar huecos conectados y el dueño conserva sus cuentas al desactivar", async () => {
    await expect(assignHiggsfield(ana, luis.id, 1)).rejects.toMatchObject({ status: 403 });
    await expect(assignHiggsfield(owner, ana.id, 1)).rejects.toMatchObject({ status: 409 });
    const account = await connect(1); await assignHiggsfield(owner, ana.id, 1);
    await setPersonDisabled(owner, ana.id, true);
    expect((await credentialStatus(owner.id, account.kind)).connected).toBe(true);
  });

  it("olvida las subidas al asignar, cambiar y quitar", async () => {
    await connect(1); await connect(2);
    const file = { bytes: Buffer.from("imagen"), filename: "imagen.jpg", contentType: "image/jpeg", type: "image" as const };
    const hf = createFakeHiggsfield().port;
    for (const slot of [1, 2, null] as const) {
      await ensureMedia(ana.id, file, { higgsfield: hf });
      expect((await getPool().query("select * from higgsfield_media where user_id = $1", [ana.id])).rowCount).toBe(1);
      await assignHiggsfield(owner, ana.id, slot);
      expect((await getPool().query("select * from higgsfield_media where user_id = $1", [ana.id])).rowCount).toBe(0);
    }
  });

  it.each(["intent", "submitting", "submitted", "unknown"])("rechaza el cambio y la retirada con un trabajo %s", async status => {
    await connect(1); await connect(2); await assignHiggsfield(owner, ana.id, 1);
    const product = await makeProduct(ana);
    const [video] = await getDb().insert(schema.videos).values({ productId: product.id, createdBy: ana.id, title: "Vídeo de prueba" }).returning();
    await getDb().insert(schema.generations).values({ videoId: video.id, userId: ana.id, kind: "clip", round: 1, status, request: {}, count: 1, quotedCredits: 0 });
    for (const slot of [2, null] as const) await expect(assignHiggsfield(owner, ana.id, slot)).rejects.toMatchObject({ status: 409, message: "Tiene vídeos generándose; espera a que terminen" });
    await getDb().update(schema.generations).set({ status: "done" });
    await assignHiggsfield(owner, ana.id, 2);
  });

  it("las rutas de asignación y huecos solo admiten al dueño", async () => {
    process.env.PRINCIPAL_AUTH = "1";
    try {
      const route = await import("@/app/api/personas/[id]/higgsfield/route");
      const slots = await import("@/app/api/higgsfield/compartidas/route");
      cookieToken = (await login(ana.email, TEST_PASSWORD))!.token;
      const request = () => new Request(`${ORIGIN}/api/personas/${ana.id}/higgsfield`, { method: "PUT", body: JSON.stringify({ slot: 1 }) });
      expect((await route.PUT(request(), { params: Promise.resolve({ id: String(ana.id) }) })).status).toBe(403);
      expect((await slots.GET()).status).toBe(403);
      await connect(1);
      cookieToken = (await login(owner.email, TEST_PASSWORD))!.token;
      expect((await route.PUT(request(), { params: Promise.resolve({ id: String(ana.id) }) })).status).toBe(200);
    } finally { delete process.env.PRINCIPAL_AUTH; }
  });

  it("el colaborador siempre ejecuta en el Mac del dueño aunque tenga otro", async () => {
    await createAgentToken(owner, "Mac del dueño");
    const own = await createAgentToken(owner, "Mac del colaborador");
    await getDb().update(schema.agents).set({ createdBy: ana.id }).where(eq(schema.agents.id, own.agentId));
    expect(await executionMacOwner(ana.id)).toBe(owner.id);
    expect(await macRequesters(owner.id)).toContain(ana.id);
    expect(await macRequesters(ana.id)).not.toContain(ana.id);
  });
});
