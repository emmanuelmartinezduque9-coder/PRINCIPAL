import { isCloud } from "@/lib/cloud-env";
import crypto from "node:crypto";
import { and, eq, gt, isNull } from "drizzle-orm";
import { getDb, schema } from "@/db/client";

/**
 * Acceso a la aplicación cuando está publicada: una cuenta por persona, con papel de dueño
 * o de colaborador. Cada persona elige su contraseña con un enlace de un solo uso; ni las
 * contraseñas ni los identificadores de sesión o de invitación se guardan en claro.
 */

export const SESSION_COOKIE = "pr_sesion";
const SESSION_DAYS = 30;
const INVITE_DAYS = 7;
const MIN_PASSWORD = 10;
const MAX_PASSWORD = 200;
const MAX_EMAIL = 254;
const MAX_FAILURES = 10;
const LOCK_MS = 15 * 60 * 1000;
const DAY = 24 * 60 * 60 * 1000;

export type Role = "dueno" | "colaborador";

export interface AuthUser {
  id: number;
  email: string;
  name: string;
  role: Role;
}

/** Sin inicio de sesión: solo cuando la aplicación corre en el propio ordenador. */
export function authRequired(): boolean {
  // En la nube el inicio de sesión no se puede desactivar, ni por error de configuración.
  if (isCloud()) return true;
  return process.env.PRINCIPAL_AUTH !== "off";
}

export const LOCAL_USER: AuthUser = { id: 0, email: "local", name: "Este ordenador", role: "dueno" };

const sha256 = (value: string) => crypto.createHash("sha256").update(value).digest("hex");
const randomToken = () => crypto.randomBytes(32).toString("base64url");
const normalizeEmail = (email: string) => email.trim().toLowerCase();

/** Fallo del enlace de invitación con un mensaje pensado para mostrarse a la persona. */
export class InviteError extends Error {}

const userColumns = {
  id: schema.users.id,
  email: schema.users.email,
  name: schema.users.name,
  role: schema.users.role,
};

function asAuthUser(row: { id: number; email: string; name: string; role: string }): AuthUser {
  return { id: row.id, email: row.email, name: row.name, role: row.role === "dueno" ? "dueno" : "colaborador" };
}

// ───────────────────────── Contraseñas ─────────────────────────

const SCRYPT = { N: 16384, r: 8, p: 1, keylen: 64 };

function scrypt(password: string, salt: Buffer, params = SCRYPT): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    crypto.scrypt(password, salt, params.keylen, { N: params.N, r: params.r, p: params.p }, (error, key) =>
      error ? reject(error) : resolve(key),
    );
  });
}

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(password, salt);
  return ["scrypt", SCRYPT.N, SCRYPT.r, SCRYPT.p, salt.toString("base64"), key.toString("base64")].join("$");
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [scheme, n, r, p, salt, hash] = stored.split("$");
  if (scheme !== "scrypt" || !salt || !hash) return false;
  const expected = Buffer.from(hash, "base64");
  const params = { N: Number(n), r: Number(r), p: Number(p), keylen: expected.length };
  if (![params.N, params.r, params.p].every(Number.isSafeInteger) || expected.length === 0) return false;
  try {
    const actual = await scrypt(password, Buffer.from(salt, "base64"), params);
    return crypto.timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

// ───────────────────────── Invitaciones ─────────────────────────

/** Fila de invitación lista para insertar, con su enlace en claro (que no se guarda). */
export function buildInvite(
  email: string,
  name: string,
  options: { role?: Role; invitedBy?: number; now?: Date } = {},
) {
  const address = normalizeEmail(email);
  if (address.length > MAX_EMAIL || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) {
    throw new Error("Escribe un correo válido.");
  }
  const now = options.now ?? new Date();
  const token = randomToken();
  const values = {
    tokenHash: sha256(token),
    email: address,
    name: name.trim() || address,
    role: options.role ?? "colaborador",
    invitedBy: options.invitedBy ?? null,
    createdAt: now,
    expiresAt: new Date(now.getTime() + INVITE_DAYS * DAY),
  };
  return { token, values };
}

/** Crea un enlace de un solo uso para que la persona elija (o cambie) su contraseña. */
export async function createInvite(
  email: string,
  name: string,
  options: { role?: Role; invitedBy?: number; now?: Date } = {},
): Promise<{ token: string; expiresAt: Date }> {
  const { token, values } = buildInvite(email, name, options);
  await getDb().insert(schema.invites).values(values);
  return { token, expiresAt: values.expiresAt };
}

/**
 * Usa el enlace: crea la cuenta con el papel de la invitación, o, si el correo ya tiene
 * cuenta, solo cambia su contraseña y su nombre (nunca el papel). Cierra las sesiones anteriores.
 */
export async function acceptInvite(token: string, password: string, now: Date = new Date()): Promise<AuthUser> {
  const db = getDb();
  const [invite] = await db.select().from(schema.invites).where(eq(schema.invites.tokenHash, sha256(token)));
  if (!invite || invite.usedAt) throw new InviteError("Este enlace no es válido o ya se ha usado.");
  if (invite.expiresAt <= now) throw new InviteError("Este enlace ha caducado. Pide uno nuevo.");
  if (password.length > MAX_PASSWORD) {
    throw new InviteError(`La contraseña no puede tener más de ${MAX_PASSWORD} caracteres.`);
  }
  if (password.length < MIN_PASSWORD) {
    throw new InviteError(`La contraseña debe tener al menos ${MIN_PASSWORD} caracteres.`);
  }

  const passwordHash = await hashPassword(password);
  return db.transaction(async (tx) => {
    // Una cuenta desactivada no se reactiva con un enlace, y el enlace no se gasta.
    const [existing] = await tx
      .select({ disabledAt: schema.users.disabledAt })
      .from(schema.users)
      .where(eq(schema.users.email, invite.email));
    if (existing?.disabledAt) {
      throw new InviteError("Esta cuenta está desactivada. Habla con el dueño de la aplicación.");
    }
    // Se marca como usado primero y de forma atómica: dos peticiones a la vez no lo usan dos veces.
    const claimed = await tx
      .update(schema.invites)
      .set({ usedAt: now })
      .where(and(eq(schema.invites.tokenHash, invite.tokenHash), isNull(schema.invites.usedAt)))
      .returning({ tokenHash: schema.invites.tokenHash });
    if (claimed.length === 0) throw new InviteError("Este enlace no es válido o ya se ha usado.");

    const [user] = await tx
      .insert(schema.users)
      .values({ email: invite.email, name: invite.name, passwordHash, role: invite.role })
      .onConflictDoUpdate({ target: schema.users.email, set: { passwordHash, name: invite.name } })
      .returning(userColumns);
    await tx.delete(schema.sessions).where(eq(schema.sessions.userId, user.id));
    return asAuthUser(user);
  });
}

// ───────────────────────── Sesiones ─────────────────────────

/** Fallos recientes por correo. En memoria: basta para frenar a quien prueba contraseñas. */
const failures = new Map<string, { count: number; lockedUntil: number }>();

export function resetLoginAttempts(): void {
  failures.clear();
}

let dummy: Promise<string> | undefined;
const dummyHash = () => {
  dummy ??= hashPassword(randomToken()).catch((error) => {
    dummy = undefined; // un fallo no se guarda: el siguiente intento vuelve a calcularlo
    throw error;
  });
  return dummy;
};

/** Inicia sesión. Devuelve null si el correo o la contraseña no valen, o si está bloqueado. */
export async function login(
  email: string,
  password: string,
  now: Date = new Date(),
): Promise<{ token: string; user: AuthUser; expiresAt: Date } | null> {
  const address = normalizeEmail(email);
  if (address.length > MAX_EMAIL || password.length > MAX_PASSWORD) return null;
  const locked = failures.get(address);
  if (locked && locked.lockedUntil > now.getTime()) return null;

  const db = getDb();
  const [user] = await db.select().from(schema.users).where(and(eq(schema.users.email, address), isNull(schema.users.disabledAt)));
  // Aunque el correo no exista o la cuenta esté desactivada se hace el mismo trabajo, para que
  // el tiempo de respuesta no delate qué correos tienen cuenta.
  const valid = (await verifyPassword(password, user ? user.passwordHash : await dummyHash())) && !!user;
  if (!user || !valid) {
    // Se lee el contador aquí, después de las esperas: varias peticiones a la vez no pueden
    // partir del mismo valor antiguo y escribir todas 1.
    const state = failures.get(address);
    const count = (state && state.lockedUntil <= now.getTime() && state.count >= MAX_FAILURES ? 0 : (state?.count ?? 0)) + 1;
    failures.set(address, { count, lockedUntil: count >= MAX_FAILURES ? now.getTime() + LOCK_MS : 0 });
    return null;
  }
  failures.delete(address);

  const token = randomToken();
  const expiresAt = new Date(now.getTime() + SESSION_DAYS * DAY);
  await db
    .insert(schema.sessions)
    .values({ tokenHash: sha256(token), userId: user.id, createdAt: now, lastSeenAt: now, expiresAt });
  return { token, user: asAuthUser(user), expiresAt };
}

/** Persona de una sesión vigente, o null. Cada uso prolonga la sesión. */
export async function getSessionUser(token: string, now: Date = new Date()): Promise<AuthUser | null> {
  if (!token) return null;
  const db = getDb();
  const tokenHash = sha256(token);
  const [row] = await db
    .select({ ...userColumns, lastSeenAt: schema.sessions.lastSeenAt })
    .from(schema.sessions)
    .innerJoin(schema.users, eq(schema.users.id, schema.sessions.userId))
    .where(
      and(eq(schema.sessions.tokenHash, tokenHash), gt(schema.sessions.expiresAt, now), isNull(schema.users.disabledAt)),
    );
  if (!row) return null;
  // Se anota el uso como mucho una vez por hora para no escribir en cada petición.
  if (now.getTime() - row.lastSeenAt.getTime() > 60 * 60 * 1000) {
    await db
      .update(schema.sessions)
      .set({ lastSeenAt: now, expiresAt: new Date(now.getTime() + SESSION_DAYS * DAY) })
      .where(eq(schema.sessions.tokenHash, tokenHash));
  }
  return asAuthUser(row);
}

/**
 * Persona activa por su id, para el trabajo en segundo plano, que no tiene sesión. `null` si no
 * existe o está desactivada, sea colaborador o dueño. El dueño del propio ordenador (id 0) solo
 * existe con el inicio de sesión apagado.
 */
export async function getActiveUser(userId: number): Promise<AuthUser | null> {
  if (userId === LOCAL_USER.id) return authRequired() ? null : LOCAL_USER;
  if (!Number.isSafeInteger(userId) || userId < 0) return null;
  const [row] = await getDb()
    .select(userColumns)
    .from(schema.users)
    .where(and(eq(schema.users.id, userId), isNull(schema.users.disabledAt)));
  return row ? asAuthUser(row) : null;
}

/** Persona activa por su correo (sin distinguir mayúsculas), para el importador. `null` si no existe o está desactivada. */
export async function getActiveUserByEmail(email: string): Promise<AuthUser | null> {
  const normalized = normalizeEmail(email);
  if (!normalized || normalized.length > MAX_EMAIL) return null;
  const [row] = await getDb()
    .select(userColumns)
    .from(schema.users)
    .where(and(eq(schema.users.email, normalized), isNull(schema.users.disabledAt)));
  return row ? asAuthUser(row) : null;
}

export async function logout(token: string): Promise<void> {
  if (!token) return;
  await getDb().delete(schema.sessions).where(eq(schema.sessions.tokenHash, sha256(token)));
}

/**
 * Sesión corta de servicio (conector de Muse, 07/12/2026): el conector llama a las mismas rutas de la API que la web,
 * en nombre del dueño, para que se cumplan exactamente las mismas reglas. Nunca sale del servidor ni se enseña.
 */
export async function createServiceSession(userId: number, minutes = 30, now: Date = new Date()): Promise<{ token: string; expiresAt: Date }> {
  const token = randomToken();
  const expiresAt = new Date(now.getTime() + minutes * 60 * 1000);
  await getDb().insert(schema.sessions).values({ tokenHash: sha256(token), userId, createdAt: now, lastSeenAt: now, expiresAt });
  return { token, expiresAt };
}
