import { and, eq, gt, inArray, or } from "drizzle-orm";
import { schema } from "@/db/client";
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
