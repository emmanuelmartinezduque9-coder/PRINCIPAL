import { and, eq, gt, inArray, like, or } from "drizzle-orm";
import { getDb, schema } from "@/db/client";
import type { CredentialExecutor } from "@/server/credentials";

/** ¿Tiene esta persona generaciones aún en curso en Higgsfield? (son de la cuenta con la que se enviaron) */
export async function hasPendingGenerations(tx: Pick<CredentialExecutor, "select">, userId: number): Promise<boolean> {
  const g = schema.generations;
  const [busy] = await tx.select({ id: g.id }).from(g).where(and(eq(g.userId, userId), or(
    inArray(g.status, ["intent", "submitting", "submitted", "unknown"]),
    gt(g.recheckUntil, new Date()),
  ))).limit(1);
  return Boolean(busy);
}

/** Tipos de cuenta de Higgsfield de este titular con trabajos enviados (para no reutilizar el número de una borrada). */
export async function accountKindsWithGenerations(ownerId: number): Promise<string[]> {
  const g = schema.generations;
  const prefix = `${ownerId}:`;
  const rows = await getDb().selectDistinct({ account: g.hfAccount }).from(g).where(like(g.hfAccount, `${prefix}%`));
  return rows.flatMap((row) => (row.account ? [row.account.slice(prefix.length)] : []));
}
