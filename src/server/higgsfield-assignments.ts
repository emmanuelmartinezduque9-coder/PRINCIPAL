import { forgetUploads } from "./higgsfield";
import { and, eq } from "drizzle-orm";
import { hasPendingGenerations } from "@/server/videos/pending-generations";
import { getDb, schema } from "@/db/client";
import { isSharedSlot, sharedAccount, sharedSlotsOf, type SharedSlot } from "@/connectors/higgsfield/account";
import { credentialStatus } from "@/server/credentials";
import type { AuthUser } from "@/server/auth";
import { HttpError } from "@/server/http";

export function requireOwner(user: AuthUser): void {
  if (user.role !== "dueno") throw new HttpError(403, "Solo el dueño puede hacer esto.");
}

export async function sharedSlots(owner: AuthUser) {
  requireOwner(owner);
  return Promise.all((await sharedSlotsOf(owner.id)).map(async slot => {
    const account = sharedAccount(owner.id, slot);
    const { connected, meta } = await credentialStatus(account.userId, account.kind);
    return { slot, connected: connected && !meta.needsReconnect, email: typeof meta.email === "string" ? meta.email : null };
  }));
}

/** La persona y sus subidas cambian juntas. Los trabajos pendientes conservan su cuenta. */
export async function assignHiggsfield(owner: AuthUser, userId: number, slot: SharedSlot | null): Promise<void> {
  requireOwner(owner);
  if (slot !== null && !isSharedSlot(slot)) throw new HttpError(400, "Elige una cuenta válida.");
  await getDb().transaction(async tx => {
    const [user] = await tx.select().from(schema.users).where(eq(schema.users.id, userId)).for("update");
    if (!user) throw new HttpError(404, "Persona no encontrada.");
    if (user.role === "dueno") throw new HttpError(400, "El dueño usa su cuenta personal.");
    const table = schema.higgsfieldAssignments;
    const [previous] = await tx.select().from(table).where(eq(table.userId, userId));
    if ((!previous && slot === null) || (previous?.ownerId === owner.id && previous?.slot === slot)) return;
    const busy = await hasPendingGenerations(tx, userId);
    if (busy) throw new HttpError(409, "Tiene vídeos generándose; espera a que terminen");
    if (slot !== null) {
      const account = sharedAccount(owner.id, slot);
      const [credential] = await tx.select({ meta: schema.credentials.meta }).from(schema.credentials)
        .where(and(eq(schema.credentials.userId, owner.id), eq(schema.credentials.kind, account.kind))).for("share");
      if (!credential || (credential.meta as Record<string, unknown>).needsReconnect) throw new HttpError(409, "Conecta primero esa cuenta de Higgsfield.");
      await tx.insert(table).values({ userId, ownerId: owner.id, slot }).onConflictDoUpdate({ target: table.userId, set: { ownerId: owner.id, slot, updatedAt: new Date() } });
    } else {
      await tx.delete(table).where(eq(table.userId, userId));
    }
    await forgetUploads(userId, tx);
  });
}
