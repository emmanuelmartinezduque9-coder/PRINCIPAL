import { and, eq, sql } from "drizzle-orm";
import { scrapeCreatorsReady } from "@/connectors/scrapecreators/client";
import { getDb, schema } from "@/db/client";
import { LINK_FAILED } from "@/server/agent-tasks";
import { cubierto, ensureLinkMedia, fetchInCloud, linkMediaById, type FetchDeps } from "@/server/link-media";
import { entregarEnlacesGuardados } from "./referencia-muse";
import { failLinkReference, lockVideoReference } from "./upload";

const t = schema.agentTasks;
const v = schema.videos;

async function traer(id: number, tarea: number, url: string, deps: FetchDeps) {
  if (!cubierto(url)) return;
  const fila = await ensureLinkMedia(url);
  if (!fila) return;
  if (await fetchInCloud(fila, deps)) {
    await entregarEnlacesGuardados({ store: deps.store, tarea });
  } else if ((await linkMediaById(fila.id))?.error === LINK_FAILED) {
    await getDb().transaction(async tx => {
      const video = await lockVideoReference(tx, id);
      if (video?.linkTaskId !== tarea) return;
      const [cerrada] = await tx.update(t).set({ status: "failed", error: LINK_FAILED, updatedAt: new Date() })
        .where(and(eq(t.id, tarea), eq(t.status, "queued"))).returning({ id: t.id });
      if (cerrada) await failLinkReference(tx, id, tarea, LINK_FAILED);
    });
  }
}

/** La cola y los archivos sobreviven a los reinicios. Solo una pasada entre todos los procesos. */
export async function descargarEnlaces(deps: FetchDeps = {}) {
  if (!scrapeCreatorsReady()) return;
  await getDb().transaction(async tx => {
    const turno = await tx.execute(sql`select pg_try_advisory_xact_lock(hashtext('enlaces.descargas')) as libre`);
    if (!turno.rows[0]?.libre) return;
    const cola = await tx.select({ id: v.id, tarea: t.id, url: t.url }).from(t).innerJoin(v, eq(v.linkTaskId, t.id))
      .where(and(eq(t.kind, "link_download"), eq(t.status, "queued"))).orderBy(t.id);
    async function siguiente() {
      for (;;) {
        const fila = cola.shift();
        if (!fila) return;
        try { await traer(fila.id, fila.tarea, fila.url, deps); }
        catch { console.error("[enlaces] No se pudo completar la tarea", fila.tarea); }
      }
    }
    await Promise.all(Array.from({ length: 2 }, siguiente));
  });
}
