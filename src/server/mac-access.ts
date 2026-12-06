import { and, asc, eq, isNotNull, isNull } from "drizzle-orm";
import { getDb, schema } from "@/db/client";
import { authRequired, getActiveUser, LOCAL_USER } from "@/server/auth";

/** La ejecución se comparte; createdBy y los permisos de productos nunca cambian. */
export async function executionMacOwner(userId: number): Promise<number | null> {
  if (!Number.isSafeInteger(userId) || userId < 0) return null;
  const user = userId === LOCAL_USER.id && !authRequired() ? LOCAL_USER : await getActiveUser(userId);
  if (!user) return null;
  const db = getDb();
  if (user.role === "dueno") {
    const [own] = await db.select({ id: schema.agents.id }).from(schema.agents)
      .where(and(eq(schema.agents.createdBy, userId), isNull(schema.agents.revokedAt))).limit(1);
    return own ? userId : null;
  }
  // La app tiene una organización. La invitación usada conserva quién dio acceso; con
  // cuentas antiguas sin invitador solo se puede deducir si hay un único dueño activo.
  const [invite] = await db.select({ ownerId: schema.invites.invitedBy }).from(schema.invites)
    .where(and(eq(schema.invites.email, user.email), isNotNull(schema.invites.usedAt), isNotNull(schema.invites.invitedBy)))
    .orderBy(asc(schema.invites.createdAt)).limit(1);
  let ownerId = invite?.ownerId ?? null;
  if (ownerId === null) {
    const owners = await db.select({ id: schema.users.id }).from(schema.users)
      .where(and(eq(schema.users.role, "dueno"), isNull(schema.users.disabledAt)));
    if (owners.length !== 1) return null;
    ownerId = owners[0].id;
  }
  if ((await getActiveUser(ownerId))?.role !== "dueno") return null;
  const [mac] = await db.select({ id: schema.agents.id }).from(schema.agents)
    .where(and(eq(schema.agents.createdBy, ownerId), isNull(schema.agents.revokedAt))).limit(1);
  return mac ? ownerId : null;
}

/** Usuarios activos cuyas tareas puede ejecutar este Mac; no concede acceso a sus datos. */
export async function macRequesters(ownerId: number): Promise<number[]> {
  const rows = await getDb().select({ id: schema.users.id }).from(schema.users).where(isNull(schema.users.disabledAt));
  const resolved = await Promise.all(rows.map(async ({ id }) => ({ id, owner: await executionMacOwner(id) })));
  const ids = resolved.filter((row) => row.owner === ownerId).map((row) => row.id);
  if (ownerId === LOCAL_USER.id && !authRequired()) ids.push(ownerId);
  return ids;
}
