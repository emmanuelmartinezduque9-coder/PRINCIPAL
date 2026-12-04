import { eq, sql } from "drizzle-orm";
import { getDb, schema } from "@/db/client";
import { jobKey } from "@/jobs/steps";
import { defineJob, defineSchedule } from "@/jobs/registry";
import { enqueueJob } from "@/jobs/boss";
import type { JobContext } from "@/jobs/steps";
import { queueMissingCompetitorStyles, refreshCompetitorStyle, type FunctionalScope } from "@/server/videos/estilo-competencia";
const NAME = "video.estilo-competencia";
type Data = { fingerprint:string; candidates:{url:string;views:number|null}[]; scope?: FunctionalScope };
defineJob<Data>(NAME, async (data,ctx)=>{ await refreshCompetitorStyle(ctx,data.fingerprint,data.candidates, undefined, data.scope); }, "Analizar estilo de competencia");
export async function queueCompetitorStyle(ctx:JobContext,fingerprint:string,candidates:Data["candidates"], scope: FunctionalScope = {}) {
  // El análisis pertenece al producto y la variante; ninguna tarjeta crea otro trabajo.
  const data = {fingerprint,candidates,scope: { variantId: scope.variantId ?? null }};
  const key = jobKey(NAME,ctx.userId,ctx.productId,data);
  await getDb().transaction(async tx => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${key}))`);
    const [previous] = await tx.select().from(schema.jobSteps).where(eq(schema.jobSteps.key,key));
    if (previous && (["queued","running","paused_cap"].includes(previous.status) || Date.now()-previous.updatedAt.getTime()<15*60_000)) return;
    await enqueueJob(NAME,ctx,data);
  });
}

/** Una sola vez por producto: cada hora se piden los que falten hasta tenerlos todos (orden de Emmanuel, 01/12/2026). */
defineSchedule("video.estilo-competencia.pasada", "17 * * * *", async () => { await queueMissingCompetitorStyles(); });
