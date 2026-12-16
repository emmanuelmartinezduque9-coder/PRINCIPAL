import { and, eq, isNull, like } from "drizzle-orm";
import { getDb, schema } from "@/db/client";
import { credentialStatus } from "@/server/credentials";
import { HIGGSFIELD_KIND, HiggsfieldNotConnectedError } from "./port";

/** Número de una cuenta compartida del dueño: 1, 2, 3… sin tope (orden de Emmanuel, 16/12/2026). */
export type SharedSlot = number;
const SHARED_PREFIX = "higgsfield:compartida:";
export interface HiggsfieldAccount {
  userId: number;
  kind: "higgsfield" | `higgsfield:compartida:${number}`;
  slot?: SharedSlot;
}
export const personalAccount = (userId: number): HiggsfieldAccount => ({ userId, kind: HIGGSFIELD_KIND });
export const sharedAccount = (userId: number, slot: SharedSlot): HiggsfieldAccount => ({ userId, kind: `higgsfield:compartida:${slot}`, slot });
export const isSharedSlot = (value: unknown): value is SharedSlot => typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 9999;
/** El número de una cuenta compartida a partir de su tipo; `null` en la personal. */
export function slotOfKind(kind: string): SharedSlot | null {
  const slot = kind.startsWith(SHARED_PREFIX) ? Number(kind.slice(SHARED_PREFIX.length)) : NaN;
  return isSharedSlot(slot) ? slot : null;
}
export const accountKey = (account: HiggsfieldAccount) => `${account.userId}:${account.kind}`;
export const SHARED_DISCONNECTED = "El dueño desconectó tu cuenta de Higgsfield";

/** Las cuentas compartidas que existen: las conectadas y las que aún tienen personas asignadas. */
export async function sharedSlotsOf(ownerId: number): Promise<SharedSlot[]> {
  const db = getDb();
  const c = schema.credentials, a = schema.higgsfieldAssignments;
  const stored = await db.select({ kind: c.kind }).from(c).where(and(eq(c.userId, ownerId), like(c.kind, `${SHARED_PREFIX}%`)));
  const assigned = await db.select({ slot: a.slot }).from(a).where(eq(a.ownerId, ownerId));
  const slots = new Set([...stored.map((row) => slotOfKind(row.kind)), ...assigned.map((row) => row.slot)].filter(isSharedSlot));
  return [...slots].sort((x, y) => x - y);
}

/**
 * Número para una cuenta nueva: siempre uno que no se haya usado, tampoco en trabajos ya enviados (guardan con qué
 * cuenta salieron) ni en otra conexión a medias.
 */
export async function nextSharedSlot(ownerId: number, pendingKinds: string[] = []): Promise<SharedSlot> {
  const g = schema.generations;
  const prefix = `${ownerId}:`;
  const used = await getDb().selectDistinct({ account: g.hfAccount }).from(g).where(like(g.hfAccount, `${prefix}${SHARED_PREFIX}%`));
  const slots = [
    ...await sharedSlotsOf(ownerId),
    ...[...pendingKinds, ...used.map((row) => (row.account ?? "").slice(prefix.length))].map(slotOfKind).filter(isSharedSlot),
  ];
  return Math.max(0, ...slots) + 1;
}

/** La asignación se conserva aunque el dueño desconecte el hueco. */
export async function higgsfieldAccountFor(userId: number): Promise<HiggsfieldAccount> {
  const db = getDb();
  const [user] = await db.select({ role: schema.users.role }).from(schema.users).where(eq(schema.users.id, userId));
  const [assignment] = await db.select().from(schema.higgsfieldAssignments).where(eq(schema.higgsfieldAssignments.userId, userId));
  // El dueño usa su cuenta personal salvo que la app haya pasado sola a uno de sus huecos al quedarse sin saldo
  // (fila propia: él mismo como titular). Orden de Emmanuel, 08/12/2026.
  if (user?.role === "dueno") return assignment?.ownerId === userId ? sharedAccount(userId, assignment.slot) : personalAccount(userId);
  return assignment ? sharedAccount(assignment.ownerId, assignment.slot) : personalAccount(userId);
}

export async function resolvedHiggsfieldStatus(userId: number) {
  const account = await higgsfieldAccountFor(userId);
  const status = await credentialStatus(account.userId, account.kind);
  return { ...status, account };
}

export async function requireHiggsfieldAccount(userId: number): Promise<HiggsfieldAccount> {
  const { account, connected } = await resolvedHiggsfieldStatus(userId);
  if (!connected && account.slot) throw new HiggsfieldNotConnectedError(SHARED_DISCONNECTED);
  return account;
}

/** Personas activas que tienen conexión propia o un hueco asignado. */
export async function higgsfieldUsers(): Promise<number[]> {
  const rows = await getDb().select({ id: schema.users.id }).from(schema.users).where(isNull(schema.users.disabledAt));
  const result: number[] = [];
  for (const { id } of rows) {
    const { connected, account } = await resolvedHiggsfieldStatus(id);
    if (connected || account.slot) result.push(id);
  }
  return result;
}
