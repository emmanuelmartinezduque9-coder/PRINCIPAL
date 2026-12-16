import { and, asc, eq, gte, ne } from "drizzle-orm";
import { accountKey, higgsfieldAccountFor } from "@/connectors/higgsfield/account";
import { getDb, schema } from "@/db/client";
import { accountChangedSince } from "@/server/higgsfield";

/**
 * ¿La referencia de este vídeo se subió en otra cuenta de Higgsfield? Cuenta desde el primer vídeo que la usó (una copia
 * hereda la subida del original) y también ve la vuelta del dueño a su cuenta personal, que no deja fila de asignación.
 * Ante la duda, `true`: volver a subir es gratis y citar un medio de otra cuenta pierde la generación.
 */
export async function referenceInAnotherAccount(video: { createdBy: number; createdAt: Date; referenceMediaId: string | null }): Promise<boolean> {
  const v = schema.videos, g = schema.generations;
  let since = video.createdAt;
  if (video.referenceMediaId) {
    const [first] = await getDb().select({ createdAt: v.createdAt }).from(v).where(eq(v.referenceMediaId, video.referenceMediaId)).orderBy(asc(v.createdAt)).limit(1);
    if (first && first.createdAt.getTime() < since.getTime()) since = first.createdAt;
  }
  if (await accountChangedSince(video.createdBy, since)) return true;
  const current = accountKey(await higgsfieldAccountFor(video.createdBy));
  const [other] = await getDb().select({ id: g.id }).from(g)
    .where(and(eq(g.userId, video.createdBy), ne(g.hfAccount, current), gte(g.intentAt, since))).limit(1);
  return Boolean(other);
}
