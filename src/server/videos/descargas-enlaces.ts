import { and, eq, sql } from "drizzle-orm";
import { SOLO_ADULTOS, scrapeCreatorsReady } from "@/connectors/scrapecreators/client";
import { getDb, schema } from "@/db/client";
import { LINK_FAILED } from "@/server/agent-tasks";
import { definitivo } from "@/server/espera-instagram";
import { cubierto, ensureLinkMedia, fetchInCloud, linkMediaById, type FetchDeps } from "@/server/link-media";
import { entregarEnlacesGuardados } from "./referencia-muse";
import { failLinkReference, lockVideoReference } from "./upload";

const t = schema.agentTasks;
const v = schema.videos;
/** Motivos que no cambian por esperar: el vídeo se cierra y los enseña. */
const DEFINITIVOS = [LINK_FAILED, SOLO_ADULTOS];
/** Un fallo pasajero de la nube no deja el vídeo solo en manos del Mac: pasado este rato, la nube lo vuelve a intentar. */
export const REINTENTO_NUBE_MS = 6 * 3600_000;

async function traer(id: number, tarea: number, url: string, deps: FetchDeps) {
  if (!cubierto(url)) return;
  let fila = await ensureLinkMedia(url);
  if (!fila) return;
  const ahora = deps.now?.() ?? new Date();
  if (fila.status !== "ready" && fila.cloudTriedAt && ahora.getTime() - fila.cloudTriedAt.getTime() > REINTENTO_NUBE_MS
    && !DEFINITIVOS.includes(fila.error ?? "") && !definitivo(fila.error)) {
    const m = schema.linkMedia;
    await getDb().update(m).set({ status: "pending", cloudTriedAt: null, error: null, updatedAt: ahora }).where(eq(m.id, fila.id));
    fila = (await linkMediaById(fila.id)) ?? fila;
  }
  if (await fetchInCloud(fila, deps)) {
    await entregarEnlacesGuardados({ store: deps.store, tarea });
  } else {
    const motivo = (await linkMediaById(fila.id))?.error;
    if (!motivo || !DEFINITIVOS.includes(motivo)) return;
    await getDb().transaction(async tx => {
      const video = await lockVideoReference(tx, id);
      if (video?.linkTaskId !== tarea) return;
      const [cerrada] = await tx.update(t).set({ status: "failed", error: motivo, updatedAt: new Date() })
        .where(and(eq(t.id, tarea), eq(t.status, "queued"))).returning({ id: t.id });
      if (cerrada) await failLinkReference(tx, id, tarea, motivo);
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
