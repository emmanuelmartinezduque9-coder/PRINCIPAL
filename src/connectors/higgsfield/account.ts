import { eq, isNull } from "drizzle-orm";
import { getDb, schema } from "@/db/client";
import { credentialStatus } from "@/server/credentials";
import { HIGGSFIELD_KIND, HiggsfieldNotConnectedError } from "./port";

export type SharedSlot = 1 | 2;
export interface HiggsfieldAccount {
  userId: number;
  kind: "higgsfield" | "higgsfield:compartida:1" | "higgsfield:compartida:2";
  slot?: SharedSlot;
}
export const personalAccount = (userId: number): HiggsfieldAccount => ({ userId, kind: HIGGSFIELD_KIND });
export const sharedAccount = (userId: number, slot: SharedSlot): HiggsfieldAccount => ({ userId, kind: `higgsfield:compartida:${slot}`, slot });
export const accountKey = (account: HiggsfieldAccount) => `${account.userId}:${account.kind}`;
export const SHARED_DISCONNECTED = "El dueño desconectó tu cuenta de Higgsfield";

/** La asignación se conserva aunque el dueño desconecte el hueco. */
export async function higgsfieldAccountFor(userId: number): Promise<HiggsfieldAccount> {
  const db = getDb();
  const [user] = await db.select({ role: schema.users.role }).from(schema.users).where(eq(schema.users.id, userId));
  const [assignment] = await db.select().from(schema.higgsfieldAssignments).where(eq(schema.higgsfieldAssignments.userId, userId));
  // El dueño usa su cuenta personal salvo que la app haya pasado sola a uno de sus huecos al quedarse sin saldo
  // (fila propia: él mismo como titular). Orden de Emmanuel, 08/12/2026.
  if (user?.role === "dueno") return assignment?.ownerId === userId ? sharedAccount(userId, assignment.slot as SharedSlot) : personalAccount(userId);
  return assignment ? sharedAccount(assignment.ownerId, assignment.slot as SharedSlot) : personalAccount(userId);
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
