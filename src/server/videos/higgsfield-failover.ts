import { and, asc, eq, gt, inArray, isNull, or } from "drizzle-orm";
import { getDb, schema } from "@/db/client";
import {
  accountKey,
  higgsfieldAccountFor,
  personalAccount,
  sharedAccount,
  sharedSlotsOf,
  type HiggsfieldAccount,
} from "@/connectors/higgsfield/account";
import { createHiggsfieldPort } from "@/connectors/higgsfield/adapter";
import { credentialStatus } from "@/server/credentials";
import { forgetUploads } from "@/server/higgsfield";

/**
 * Cambio solo de cuenta de Higgsfield al quedarse sin saldo (orden de Emmanuel, 08/12/2026):
 * «cuando se acaben los créditos de una cuenta automáticamente use los de la otra».
 *
 * Cuando Higgsfield rechaza un envío por saldo, se busca entre las cuentas conectadas del dueño
 * (su personal y todas las compartidas) la que más créditos tenga y se pasa a ella a quien
 * envió. El envío rechazado queda `not_sent` y el lote lo vuelve a pedir ya con la cuenta nueva.
 * Solo si ninguna tiene saldo se para con la pregunta de saldo.
 *
 * También vale para un colaborador con su propia cuenta: pasa a los huecos compartidos del dueño, nunca a su
 * cuenta personal.
 *
 * Si quien envió tiene trabajos ya enviados a Higgsfield, no se cambia todavía (se consultan con la
 * cuenta con la que se enviaron): se reintenta en el siguiente envío, sin parar el lote.
 */
export const MIN_CREDITS_TO_SWITCH = 50;
export const ACCOUNT_SWITCHED = "Se pasó a otra cuenta de Higgsfield con saldo; se vuelve a pedir con ella.";

export type FailoverResult =
  | { outcome: "switched"; from: HiggsfieldAccount; to: HiggsfieldAccount; credits: number }
  | { outcome: "busy" }
  | { outcome: "none" };

export interface FailoverDeps {
  /** Créditos de una cuenta; `null` si no se pueden leer. */
  balanceOf?: (account: HiggsfieldAccount) => Promise<number | null>;
}

async function realBalance(account: HiggsfieldAccount): Promise<number | null> {
  try {
    const balance = await createHiggsfieldPort({ account }).balance(account.userId);
    return typeof balance?.credits === "number" ? balance.credits : null;
  } catch {
    return null;
  }
}

async function usable(account: HiggsfieldAccount): Promise<boolean> {
  const { connected, meta } = await credentialStatus(account.userId, account.kind);
  return connected && !(meta as Record<string, unknown>).needsReconnect;
}

/** Las cuentas del dueño a las que puede pasar esta persona, sin la que usa ahora. */
async function candidatesFor(userId: number, current: HiggsfieldAccount): Promise<{ ownerId: number; accounts: HiggsfieldAccount[] } | null> {
  const db = getDb();
  const [user] = await db.select({ role: schema.users.role }).from(schema.users).where(eq(schema.users.id, userId));
  if (!user) return null;
  let ownerId: number;
  let accounts: HiggsfieldAccount[];
  if (user.role === "dueno") {
    ownerId = userId;
    accounts = [personalAccount(userId), ...(await sharedSlotsOf(userId)).map((slot) => sharedAccount(userId, slot))];
  } else {
    // Un colaborador con su propia cuenta sin saldo también pasa solo a los huecos compartidos del dueño: la app no se
    // para por falta de créditos (orden de Emmanuel, 08/12/2026, lote 70 de Julian con 1 crédito en su cuenta).
    // Nunca pasa a la cuenta personal del dueño.
    if (current.slot) {
      ownerId = current.userId;
    } else {
      const [owner] = await db.select({ id: schema.users.id }).from(schema.users)
        .where(and(eq(schema.users.role, "dueno"), isNull(schema.users.disabledAt))).orderBy(asc(schema.users.id)).limit(1);
      if (!owner) return null;
      ownerId = owner.id;
    }
    accounts = (await sharedSlotsOf(ownerId)).map((slot) => sharedAccount(ownerId, slot));
  }
  const others = accounts.filter((a) => accountKey(a) !== accountKey(current));
  const connected: HiggsfieldAccount[] = [];
  for (const account of others) if (await usable(account)) connected.push(account);
  return { ownerId, accounts: connected };
}

export async function switchAccountForCredits(userId: number, deps: FailoverDeps = {}): Promise<FailoverResult> {
  const balanceOf = deps.balanceOf ?? realBalance;
  const current = await higgsfieldAccountFor(userId);
  const found = await candidatesFor(userId, current);
  if (!found) return { outcome: "none" };

  let best: { account: HiggsfieldAccount; credits: number } | null = null;
  for (const account of found.accounts) {
    const credits = await balanceOf(account);
    if (credits === null || credits < MIN_CREDITS_TO_SWITCH) continue;
    if (!best || credits > best.credits) best = { account, credits };
  }
  if (!best) return { outcome: "none" };
  const target = best;

  const switched = await getDb().transaction(async (tx) => {
    await tx.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.id, userId)).for("update");
    // Solo cuenta lo que ya llegó a Higgsfield (o puede haber llegado). Los envíos aún en cola (`intent`) no han
    // salido: se descartan y el lote los vuelve a pedir con la cuenta nueva (sus subidas eran de la anterior).
    const g = schema.generations;
    const [sent] = await tx.select({ id: g.id }).from(g).where(and(eq(g.userId, userId), or(
      inArray(g.status, ["submitting", "submitted", "unknown"]),
      gt(g.recheckUntil, new Date()),
    ))).limit(1);
    if (sent) return false;
    await tx.update(g).set({ status: "not_sent", error: ACCOUNT_SWITCHED, finishedAt: new Date() })
      .where(and(eq(g.userId, userId), eq(g.status, "intent")));
    const table = schema.higgsfieldAssignments;
    if (target.account.slot) {
      await tx.insert(table).values({ userId, ownerId: found.ownerId, slot: target.account.slot })
        .onConflictDoUpdate({ target: table.userId, set: { ownerId: found.ownerId, slot: target.account.slot, updatedAt: new Date() } });
    } else {
      // Vuelta del dueño a su cuenta personal: sin fila propia.
      await tx.delete(table).where(and(eq(table.userId, userId), eq(table.ownerId, userId)));
    }
    // Las subidas son de la cuenta anterior: se vuelven a subir a la nueva.
    await forgetUploads(userId, tx);
    return true;
  });
  if (!switched) return { outcome: "busy" };
  console.log(`[higgsfield] Sin saldo en ${current.kind} de la persona ${userId}: pasa sola a ${target.account.kind} (${target.credits} créditos).`);
  return { outcome: "switched", from: current, to: target.account, credits: target.credits };
}
