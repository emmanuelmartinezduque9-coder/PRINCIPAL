import crypto from "node:crypto";
import { getActiveUser } from "@/server/auth";
import { type HiggsfieldAccount, personalAccount, accountKey } from "./account";
import { and, eq, lt, sql } from "drizzle-orm";
import { getDb, schema } from "@/db/client";
import { decryptSecret, encryptSecret } from "@/lib/vault";
import { deleteCredential, readCredential, saveCredential, type CredentialExecutor } from "@/server/credentials";
import {
  HIGGSFIELD_KIND,
  HiggsfieldAuthError,
  HiggsfieldNotConnectedError,
  HiggsfieldUnavailableError,
  isHiggsfieldError,
} from "./port";

/**
 * Permiso OAuth de cada persona con su propia cuenta de Higgsfield (código de autorización +
 * PKCE S256, cliente público). Solo `fetch`, sin SDK.
 *
 * Reglas de seguridad:
 * - El `state` y el verificador PKCE son de un solo uso, van ligados a la persona que pulsó
 *   «Conectar» y caducan a los 10 minutos. De la base de datos solo sale la huella del `state`;
 *   el verificador va cifrado con un contexto que incluye la persona y esa huella.
 * - Los permisos (acceso y refresco) viven solo en la bóveda. Nunca aparecen en `meta`, en los
 *   registros ni en los mensajes de error.
 * - Refrescar, volver de la autorización y desconectar se hacen de uno en uno por cuenta: un
 *   cerrojo dentro del proceso y un cerrojo consultivo de PostgreSQL de dos claves (`HIGG`,
 *   titular y tipo de cuenta) entre procesos (web y cola), tomado en una transacción; las lecturas y escrituras de
 *   la credencial van por esa misma transacción (una sola conexión por refresco). Tras tomar el
 *   cerrojo se vuelve a leer la credencial: así nunca se usa un token de refresco viejo.
 * - Lo que hay que anotar (p. ej. «hay que reconectar») se escribe y se confirma antes de lanzar
 *   el error: un error dentro de la transacción la desharía.
 */

export const HIGGSFIELD_MCP_URL = "https://mcp.higgsfield.ai/mcp";
export const HIGGSFIELD_ISSUER = "https://higgsfield.ai/_clerk";
export const HIGGSFIELD_SCOPES = "openid email offline_access";

const METADATA_URLS = [
  "https://higgsfield.ai/.well-known/oauth-authorization-server/_clerk",
  `${HIGGSFIELD_ISSUER}/.well-known/oauth-authorization-server`,
  `${HIGGSFIELD_ISSUER}/.well-known/openid-configuration`,
];
const METADATA_TTL_MS = 60 * 60 * 1000;
const PENDING_TTL_MS = 10 * 60 * 1000;
const REFRESH_MARGIN_MS = 60 * 1000;
const HTTP_TIMEOUT_MS = 15_000;

/** Cerrojo de Higgsfield. La segunda clave distingue cada cuenta. */
const LOCK_NAMESPACE = 0x48494747;
/** Clave aparte para el alta del cliente. */
const CLIENT_LOCK_KEY = -1;

const CLIENT_SETTING = "higgsfield.oauthClient";
const CLIENT_CONTEXT = "app:higgsfield-client";
const pendingContext = (userId: number, stateHash: string) => `higgsfield-pkce:${userId}:${stateHash}`;

/** Códigos con los que el servidor de permisos dice que el permiso ya no vale. */
const REJECTED = new Set(["invalid_grant", "invalid_client", "unauthorized_client"]);

const INVALID_STATE = "La conexión ha caducado o no es válida. Vuelve a pulsar «Conectar».";

export interface OAuthDeps {
  fetch?: typeof fetch;
  now?: () => Date;
}

/** El `state` de la vuelta no existe, ya se usó, caducó o es de otra persona. */
export class HiggsfieldStateError extends Error {
  constructor() {
    super(INVALID_STATE);
    this.name = "HiggsfieldStateError";
  }
}

/** Higgsfield rechazó el alta o el intercambio del código. `code` es el código OAuth, saneado. */
export class HiggsfieldOAuthError extends Error {
  constructor(public code: string | null) {
    super("Higgsfield no aceptó la conexión.");
    this.name = "HiggsfieldOAuthError";
  }
}

interface StoredSecret {
  accessToken: string;
  refreshToken: string | null;
  clientId: string;
}

type Stored = { secret: StoredSecret; meta: Record<string, unknown> };

interface AsMetadata {
  authorization_endpoint: string;
  token_endpoint: string;
  registration_endpoint?: string;
  revocation_endpoint?: string;
}

interface TokenResponse {
  access_token: string;
  refresh_token?: string;
  expires_in?: number;
  scope?: string;
  id_token?: string;
}

/** Transacción que tiene el cerrojo: lecturas y escrituras de credenciales y ajustes. */
type Tx = CredentialExecutor;

// ───────────────────────── utilidades ─────────────────────────

const sha256 = (value: string) => crypto.createHash("sha256").update(value).digest();
const randomToken = () => crypto.randomBytes(32).toString("base64url");
const redirectUriFor = (origin: string) => `${origin}/api/higgsfield/callback`;
const cimdClientId = (origin: string) => `${origin}/api/higgsfield/cliente`;
const cimdMode = () => process.env.PRINCIPAL_HIGGSFIELD_CLIENT === "cimd";
const fetchOf = (deps?: OAuthDeps) => deps?.fetch ?? fetch;
const nowOf = (deps?: OAuthDeps) => deps?.now?.() ?? new Date();

/** Un código OAuth tal cual lo define la norma (letras, `_`), o nada: nunca texto libre del servidor. */
export function sanitizeOAuthCode(value: unknown): string | null {
  return typeof value === "string" && /^[a-z_]{1,40}$/.test(value) ? value : null;
}

function isHiggsfieldUrl(value: unknown): value is string {
  if (typeof value !== "string") return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && (url.hostname === "higgsfield.ai" || url.hostname.endsWith(".higgsfield.ai"));
  } catch {
    return false;
  }
}

const sameKeyChains = new Map<string, Promise<unknown>>();

/** Ejecuta `fn` de una en una para la misma clave dentro de este proceso. */
async function serialized<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const previous = sameKeyChains.get(key) ?? Promise.resolve();
  const run = previous.catch(() => {}).then(fn);
  const tail = run.catch(() => {});
  sameKeyChains.set(key, tail);
  try {
    return await run;
  } finally {
    if (sameKeyChains.get(key) === tail) sameKeyChains.delete(key);
  }
}

/** `fn` dentro de una transacción con el cerrojo consultivo (`HIGG`, `key`) tomado. */
function withLock<T>(key: number | string, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return serialized(`lock:${key}`, () =>
    getDb().transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(${LOCK_NAMESPACE}::int, hashtext(${String(key)}))`);
      return fn(tx);
    }),
  );
}

async function send(f: typeof fetch, url: string, init: RequestInit): Promise<Response> {
  try {
    return await f(url, { ...init, redirect: "error", signal: AbortSignal.timeout(HTTP_TIMEOUT_MS) });
  } catch {
    throw new HiggsfieldUnavailableError();
  }
}

// ───────────────────────── metadatos y cliente ─────────────────────────

let metadataCache: { at: number; value: AsMetadata } | null = null;
let clientCache: { redirectUri: string; clientId: string } | null = null;

/** Olvida lo guardado en memoria (metadatos y cliente). Para pruebas. */
export function resetOAuthCache(): void {
  metadataCache = null;
  clientCache = null;
}

function validMetadata(body: Record<string, unknown>): AsMetadata | null {
  if (body.issuer !== undefined && body.issuer !== HIGGSFIELD_ISSUER) return null;
  if (!isHiggsfieldUrl(body.authorization_endpoint) || !isHiggsfieldUrl(body.token_endpoint)) return null;
  const methods = body.code_challenge_methods_supported;
  if (Array.isArray(methods) && !methods.includes("S256")) return null;
  return {
    authorization_endpoint: body.authorization_endpoint,
    token_endpoint: body.token_endpoint,
    registration_endpoint: isHiggsfieldUrl(body.registration_endpoint) ? body.registration_endpoint : undefined,
    revocation_endpoint: isHiggsfieldUrl(body.revocation_endpoint) ? body.revocation_endpoint : undefined,
  };
}

async function authServerMetadata(f: typeof fetch): Promise<AsMetadata> {
  if (metadataCache && Date.now() - metadataCache.at < METADATA_TTL_MS) return metadataCache.value;
  for (const url of METADATA_URLS) {
    try {
      const response = await send(f, url, { headers: { Accept: "application/json" } });
      if (!response.ok) continue;
      const value = validMetadata((await response.json()) as Record<string, unknown>);
      if (!value) continue;
      metadataCache = { at: Date.now(), value };
      return value;
    } catch {
      // Se prueba la siguiente dirección.
    }
  }
  console.warn("[higgsfield] No se pudieron leer los metadatos del servidor de permisos.");
  throw new HiggsfieldUnavailableError();
}

/** Documento de metadatos de cliente (CIMD) que sirve `/api/higgsfield/cliente`. */
export function clientMetadata(origin: string): Record<string, unknown> {
  return {
    client_id: cimdClientId(origin),
    client_name: "PRINCIPAL",
    client_uri: origin,
    redirect_uris: [redirectUriFor(origin)],
    grant_types: ["authorization_code", "refresh_token"],
    response_types: ["code"],
    token_endpoint_auth_method: "none",
    scope: HIGGSFIELD_SCOPES,
  };
}

/**
 * Identificador de cliente de esta web. Alta dinámica una sola vez (guardada cifrada en
 * `settings`) y otra vez si cambia la dirección de vuelta; con `PRINCIPAL_HIGGSFIELD_CLIENT=cimd`,
 * el documento de cliente de la propia web.
 */
async function clientIdFor(origin: string, f: typeof fetch): Promise<string> {
  if (cimdMode()) return cimdClientId(origin);
  const redirectUri = redirectUriFor(origin);
  if (clientCache?.redirectUri === redirectUri) return clientCache.clientId;
  return withLock(CLIENT_LOCK_KEY, async (tx) => {
    const [row] = await tx.select().from(schema.settings).where(eq(schema.settings.key, CLIENT_SETTING));
    const stored = row?.value as { enc: string; redirectUri: string } | undefined;
    if (stored?.redirectUri === redirectUri) {
      const { clientId } = decryptSecret<{ clientId: string }>(stored.enc, CLIENT_CONTEXT);
      clientCache = { redirectUri, clientId };
      return clientId;
    }
    const metadata = await authServerMetadata(f);
    if (!metadata.registration_endpoint) throw new HiggsfieldOAuthError("registration_not_supported");
    const response = await send(f, metadata.registration_endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({
        client_name: "PRINCIPAL",
        redirect_uris: [redirectUri],
        grant_types: ["authorization_code", "refresh_token"],
        response_types: ["code"],
        token_endpoint_auth_method: "none",
        scope: HIGGSFIELD_SCOPES,
      }),
    });
    const body = (await response.json().catch(() => null)) as Record<string, unknown> | null;
    const clientId = typeof body?.client_id === "string" && body.client_id ? body.client_id : null;
    if (!response.ok || !clientId) {
      const code = sanitizeOAuthCode(body?.error);
      console.warn(`[higgsfield] Alta de cliente rechazada: HTTP ${response.status} ${code ?? ""}`.trim());
      if (response.status >= 500) throw new HiggsfieldUnavailableError();
      throw new HiggsfieldOAuthError(code ?? "registration_failed");
    }
    const value = { enc: encryptSecret({ clientId, issuer: HIGGSFIELD_ISSUER }, CLIENT_CONTEXT), redirectUri };
    await tx
      .insert(schema.settings)
      .values({ key: CLIENT_SETTING, value })
      .onConflictDoUpdate({ target: schema.settings.key, set: { value, updatedAt: new Date() } });
    clientCache = { redirectUri, clientId };
    return clientId;
  });
}

// ───────────────────────── tokens ─────────────────────────

type TokenResult = { ok: true; tokens: TokenResponse } | { ok: false; status: number; error: string | null };

async function tokenRequest(f: typeof fetch, metadata: AsMetadata, params: Record<string, string>): Promise<TokenResult> {
  const response = await send(f, metadata.token_endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: new URLSearchParams({ ...params, resource: HIGGSFIELD_MCP_URL }).toString(),
  });
  const body = (await response.json().catch(() => null)) as Record<string, unknown> | null;
  if (response.ok && typeof body?.access_token === "string" && body.access_token) {
    return {
      ok: true,
      tokens: {
        access_token: body.access_token,
        refresh_token: typeof body.refresh_token === "string" && body.refresh_token ? body.refresh_token : undefined,
        expires_in:
          typeof body.expires_in === "number" && body.expires_in > 0 && body.expires_in < 10 * 365 * 24 * 3600
            ? body.expires_in
            : undefined,
        scope: typeof body.scope === "string" ? body.scope : undefined,
        id_token: typeof body.id_token === "string" ? body.id_token : undefined,
      },
    };
  }
  return { ok: false, status: response.status, error: sanitizeOAuthCode(body?.error) };
}

/** Revoca un token en Higgsfield si se puede; cualquier fallo se ignora. */
async function revoke(f: typeof fetch, metadata: AsMetadata, token: string, hint: string, clientId: string): Promise<void> {
  if (!metadata.revocation_endpoint) return;
  await send(f, metadata.revocation_endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ token, token_type_hint: hint, client_id: clientId }).toString(),
  }).catch(() => null);
}

/** Correo de la cuenta, leído del `id_token` solo para mostrarlo (no se usa para decidir nada). */
function emailFromIdToken(idToken: string | undefined): string | null {
  const payload = idToken?.split(".")[1];
  if (!payload) return null;
  try {
    const claims = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { email?: unknown };
    return typeof claims.email === "string" && claims.email.length <= 254 ? claims.email : null;
  } catch {
    return null;
  }
}

async function saveTokens(tx: Tx, account: HiggsfieldAccount, tokens: TokenResponse, clientId: string, now: Date, previous?: Stored) {
  const refreshToken = tokens.refresh_token ?? previous?.secret.refreshToken ?? null;
  const secret: StoredSecret = { accessToken: tokens.access_token, refreshToken, clientId };
  await saveCredential(
    account.userId,
    account.kind,
    secret,
    {
      email: emailFromIdToken(tokens.id_token) ?? (previous?.meta.email as string | undefined) ?? null,
      connectedAt: (previous?.meta.connectedAt as string | undefined) ?? now.toISOString(),
      expiresAt: tokens.expires_in ? new Date(now.getTime() + tokens.expires_in * 1000).toISOString() : null,
      hasRefreshToken: Boolean(refreshToken),
      scope: tokens.scope ?? (previous?.meta.scope as string | undefined) ?? null,
      needsReconnect: false,
    },
    tx,
  );
}

const markNeedsReconnect = (tx: Tx, account: HiggsfieldAccount, current: Stored) =>
  saveCredential(account.userId, account.kind, current.secret, { ...current.meta, needsReconnect: true }, tx);

function expiresSoon(meta: Record<string, unknown>, now: Date): boolean {
  if (typeof meta.expiresAt !== "string") return false; // sin caducidad declarada: se confía hasta un 401
  return new Date(meta.expiresAt).getTime() - now.getTime() < REFRESH_MARGIN_MS;
}

function stillValid(meta: Record<string, unknown>, now: Date): boolean {
  return typeof meta.expiresAt === "string" && new Date(meta.expiresAt).getTime() > now.getTime();
}

// ───────────────────────── flujo ─────────────────────────

/** Tipos de cuenta con una conexión empezada y sin terminar de esta persona. */
export async function pendingAuthKinds(userId: number): Promise<string[]> {
  const rows = await getDb().select().from(schema.oauthPending).where(eq(schema.oauthPending.userId, userId));
  return rows.flatMap((row) => {
    try {
      return [decryptSecret<{ kind?: string }>(row.verifierEnc, pendingContext(userId, row.stateHash)).kind ?? HIGGSFIELD_KIND];
    } catch {
      return [];
    }
  });
}

/** Empieza la conexión: devuelve la dirección de Higgsfield a la que llevar a la persona. */
export async function startAuth(input: number | HiggsfieldAccount, origin: string, deps?: OAuthDeps): Promise<{ authorizeUrl: string }> {
  const account = typeof input === "number" ? personalAccount(input) : input;
  const userId = account.userId;
  if (account.kind !== HIGGSFIELD_KIND && (await getActiveUser(userId))?.role !== "dueno") throw new HiggsfieldStateError();
  const f = fetchOf(deps);
  const now = nowOf(deps);
  const metadata = await authServerMetadata(f);
  const clientId = await clientIdFor(origin, f);
  const redirectUri = redirectUriFor(origin);
  const state = randomToken();
  const verifier = randomToken();
  const stateHash = sha256(state).toString("hex");

  const db = getDb();
  await db.delete(schema.oauthPending).where(lt(schema.oauthPending.expiresAt, now));
  await db.insert(schema.oauthPending).values({
    stateHash,
    userId,
    verifierEnc: encryptSecret({ verifier, redirectUri, clientId, kind: account.kind }, pendingContext(userId, stateHash)),
    createdAt: now,
    expiresAt: new Date(now.getTime() + PENDING_TTL_MS),
  });

  const url = new URL(metadata.authorization_endpoint);
  url.search = new URLSearchParams({
    response_type: "code",
    client_id: clientId,
    redirect_uri: redirectUri,
    scope: HIGGSFIELD_SCOPES,
    state,
    code_challenge: sha256(verifier).toString("base64url"),
    code_challenge_method: "S256",
    resource: HIGGSFIELD_MCP_URL,
  }).toString();
  return { authorizeUrl: url.toString() };
}

/**
 * Vuelta de Higgsfield: comprueba el `state` (una vez, de esta persona, vigente) y guarda los
 * permisos. Si la persona ya tenía una conexión, revoca su token de refresco anterior.
 */
export async function completeAuth(
  input: number | HiggsfieldAccount,
  origin: string,
  params: { code: string; state: string },
  deps?: OAuthDeps,
): Promise<HiggsfieldAccount> {
  const userId = typeof input === "number" ? input : input.userId;
  const f = fetchOf(deps);
  const now = nowOf(deps);
  if (typeof params.state !== "string" || !params.state || typeof params.code !== "string" || !params.code) {
    throw new HiggsfieldStateError();
  }
  const stateHash = sha256(params.state).toString("hex");
  // Solo la persona que lo creó lo consume: un intento ajeno no gasta el `state` de nadie.
  const [row] = await getDb()
    .delete(schema.oauthPending)
    .where(and(eq(schema.oauthPending.stateHash, stateHash), eq(schema.oauthPending.userId, userId)))
    .returning();
  if (!row || row.expiresAt.getTime() <= now.getTime()) throw new HiggsfieldStateError();
  let pending: { verifier: string; redirectUri: string; clientId: string; kind?: HiggsfieldAccount["kind"] };
  try {
    pending = decryptSecret(row.verifierEnc, pendingContext(userId, stateHash));
  } catch {
    throw new HiggsfieldStateError();
  }
  if (pending.redirectUri !== redirectUriFor(origin)) throw new HiggsfieldStateError();

  const account: HiggsfieldAccount = { userId, kind: pending.kind ?? HIGGSFIELD_KIND };
  if (typeof input !== "number" && input.kind !== account.kind) throw new HiggsfieldStateError();
  if (account.kind !== HIGGSFIELD_KIND && (await getActiveUser(userId))?.role !== "dueno") throw new HiggsfieldStateError();
  const metadata = await authServerMetadata(f);
  const result = await tokenRequest(f, metadata, {
    grant_type: "authorization_code",
    code: params.code,
    redirect_uri: pending.redirectUri,
    client_id: pending.clientId,
    code_verifier: pending.verifier,
  });
  if (!result.ok) {
    console.warn(`[higgsfield] Intercambio del código rechazado: HTTP ${result.status} ${result.error ?? ""}`.trim());
    if (result.status >= 500) throw new HiggsfieldUnavailableError();
    throw new HiggsfieldOAuthError(result.error);
  }
  await withLock(accountKey(account), async (tx) => {
    const previous = await readCredential<StoredSecret>(account.userId, account.kind, tx).catch(() => null);
    await saveTokens(tx, account, result.tokens, pending.clientId, now);
    const old = previous?.secret.refreshToken;
    if (old && old !== result.tokens.refresh_token) {
      await revoke(f, metadata, old, "refresh_token", previous.secret.clientId);
    }
  });
  return account;
}

type RefreshOutcome = { token: string } | { error: Error };

/**
 * Refresca bajo el cerrojo de la cuenta. `stillGood` decide, con la credencial recién leída tras
 * tomar el cerrojo, si otro ya refrescó (y entonces no se llama a Higgsfield). Con
 * `keepCurrentOnOutage`, si Higgsfield falla (no rechaza) y el token actual aún no ha caducado,
 * se sigue usando. Cualquier fallo que no sea de Higgsfield sale como `HiggsfieldUnavailableError`.
 */
async function refreshLocked(
  account: HiggsfieldAccount,
  deps: OAuthDeps | undefined,
  stillGood: (current: Stored) => boolean,
  keepCurrentOnOutage: boolean,
): Promise<string> {
  const userId = account.userId;
  const f = fetchOf(deps);
  let outcome: RefreshOutcome;
  try {
    outcome = await withLock(accountKey(account), async (tx): Promise<RefreshOutcome> => {
      const current = await readCredential<StoredSecret>(account.userId, account.kind, tx);
      if (!current) return { error: new HiggsfieldNotConnectedError() };
      if (current.meta.needsReconnect) return { error: new HiggsfieldAuthError() };
      if (stillGood(current)) return { token: current.secret.accessToken };
      if (!current.secret.refreshToken) {
        await markNeedsReconnect(tx, account, current);
        return { error: new HiggsfieldAuthError() };
      }
      const outage = (): RefreshOutcome =>
        keepCurrentOnOutage && stillValid(current.meta, nowOf(deps))
          ? { token: current.secret.accessToken }
          : { error: new HiggsfieldUnavailableError() };
      let result: TokenResult;
      try {
        const metadata = await authServerMetadata(f);
        result = await tokenRequest(f, metadata, {
          grant_type: "refresh_token",
          refresh_token: current.secret.refreshToken,
          client_id: current.secret.clientId,
        });
      } catch (error) {
        if (error instanceof HiggsfieldUnavailableError) return outage();
        throw error;
      }
      if (!result.ok) {
        console.warn(`[higgsfield] Refresco rechazado (persona ${userId}): HTTP ${result.status} ${result.error ?? ""}`.trim());
        if (result.error && REJECTED.has(result.error)) {
          await markNeedsReconnect(tx, account, current);
          return { error: new HiggsfieldAuthError() };
        }
        return outage();
      }
      await saveTokens(tx, account, result.tokens, current.secret.clientId, nowOf(deps), current);
      return { token: result.tokens.access_token };
    });
  } catch (error) {
    if (isHiggsfieldError(error)) throw error;
    console.error(`[higgsfield] Fallo interno al refrescar (persona ${userId}): ${error instanceof Error ? error.name : "desconocido"}`);
    throw new HiggsfieldUnavailableError();
  }
  if ("error" in outcome) throw outcome.error;
  return outcome.token;
}

/** Token de acceso vigente; lo refresca si caduca en menos de 60 s. Un refresco a la vez por cuenta. */
export async function accessTokenFor(input: number | HiggsfieldAccount, deps?: OAuthDeps): Promise<string> {
  const account = typeof input === "number" ? personalAccount(input) : input;
  const current = await readCredential<StoredSecret>(account.userId, account.kind);
  if (!current) throw new HiggsfieldNotConnectedError();
  if (current.meta.needsReconnect) throw new HiggsfieldAuthError();
  if (!expiresSoon(current.meta, nowOf(deps))) return current.secret.accessToken;
  return refreshLocked(account, deps, (fresh) => !expiresSoon(fresh.meta, nowOf(deps)), true);
}

/** Tras un 401 del servidor: fuerza un refresco (salvo que otro lo acabe de hacer). */
export async function refreshNow(input: number | HiggsfieldAccount, deps?: OAuthDeps): Promise<string> {
  const account = typeof input === "number" ? personalAccount(input) : input;
  const current = await readCredential<StoredSecret>(account.userId, account.kind);
  if (!current) throw new HiggsfieldNotConnectedError();
  if (current.meta.needsReconnect) throw new HiggsfieldAuthError();
  const rejected = current.secret.accessToken;
  // El token actual acaba de ser rechazado: si Higgsfield falla, no se vuelve a ofrecer.
  return refreshLocked(account, deps, (fresh) => fresh.secret.accessToken !== rejected, false);
}

/** Revoca en Higgsfield si se puede y borra siempre la conexión local de esa persona. */
export async function disconnect(input: number | HiggsfieldAccount, deps?: OAuthDeps): Promise<void> {
  const account = typeof input === "number" ? personalAccount(input) : input;
  const userId = account.userId;
  const f = fetchOf(deps);
  await withLock(accountKey(account), async (tx) => {
    const current = await readCredential<StoredSecret>(account.userId, account.kind, tx).catch(() => null);
    if (current) {
      try {
        const metadata = await authServerMetadata(f);
        if (current.secret.refreshToken) {
          await revoke(f, metadata, current.secret.refreshToken, "refresh_token", current.secret.clientId);
        }
        await revoke(f, metadata, current.secret.accessToken, "access_token", current.secret.clientId);
      } catch {
        console.warn(`[higgsfield] No se pudo revocar en Higgsfield (persona ${userId}); se borra en local.`);
      }
    }
    await deleteCredential(account.userId, account.kind, tx);
    const pending = await tx.select().from(schema.oauthPending).where(eq(schema.oauthPending.userId, userId));
    for (const row of pending) {
      const data = decryptSecret<{ kind?: string }>(row.verifierEnc, pendingContext(userId, row.stateHash));
      if ((data.kind ?? HIGGSFIELD_KIND) === account.kind) await tx.delete(schema.oauthPending).where(eq(schema.oauthPending.stateHash, row.stateHash));
    }
  });
}
