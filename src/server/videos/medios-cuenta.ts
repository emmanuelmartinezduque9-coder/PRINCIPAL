import { eq, inArray } from "drizzle-orm";
import { getDb, schema } from "@/db/client";
import { accountKey, higgsfieldAccountFor, personalAccount, sharedAccount, slotOfKind, type HiggsfieldAccount } from "@/connectors/higgsfield/account";
import { createHiggsfieldPort } from "@/connectors/higgsfield/adapter";
import type { HfJob, HfMediaFile, HfMediaRef, HiggsfieldPort } from "@/connectors/higgsfield/port";
import { ensureMedia } from "@/server/higgsfield";
import { referenceInAnotherAccount } from "@/server/videos/referencia-cuenta";
import { mediaDownloadUrl } from "@/server/videos/archive";

/**
 * Un trabajo de Higgsfield (una imagen o un clip ya generados) solo se puede citar por su `job_id` desde la
 * cuenta en la que se generó. Al pasar sola a otra cuenta por falta de saldo (08/12/2026), los clips citaban
 * la imagen aprobada de la cuenta anterior y Higgsfield respondía «Medio de entrada no encontrado» (404).
 *
 * Al preparar cada envío: si una entrada es un trabajo de otra cuenta, se descarga y se sube a la actual.
 * La cuenta de cada generación se guarda en `generations.hf_account`. Las antiguas (sin ese dato) del dueño
 * se hicieron con su cuenta personal; las de colaboradores sin el dato se dejan como están.
 */
export interface PortableDeps {
  higgsfield?: HiggsfieldPort;
  fetchBytes?: (url: string) => Promise<{ bytes: Buffer; contentType: string } | null>;
}

async function realFetch(url: string): Promise<{ bytes: Buffer; contentType: string } | null> {
  try {
    const response = await fetch(url);
    if (!response.ok) return null;
    return { bytes: Buffer.from(await response.arrayBuffer()), contentType: response.headers.get("content-type") ?? "" };
  } catch {
    return null;
  }
}

/** La cuenta en la que se generó cada trabajo citado (solo los que se saben). */
async function originsOf(jobIds: string[]): Promise<Map<string, { account: string; url: string | null }>> {
  const out = new Map<string, { account: string; url: string | null }>();
  if (jobIds.length === 0) return out;
  const r = schema.generationResults, g = schema.generations, u = schema.users;
  const rows = await getDb()
    .select({ jobId: r.jobId, url: r.url, account: g.hfAccount, userId: g.userId, role: u.role })
    .from(r).innerJoin(g, eq(g.id, r.generationId)).leftJoin(u, eq(u.id, g.userId))
    .where(inArray(r.jobId, jobIds));
  for (const row of rows) {
    const account = row.account ?? (row.role === "dueno" ? `${row.userId}:higgsfield` : null);
    if (account) out.set(row.jobId, { account, url: row.url });
  }
  return out;
}

const looksVideo = (contentType: string, role: HfMediaRef["role"]) =>
  contentType.startsWith("video/") || (!contentType.startsWith("image/") && role === "video_references");

export async function portableRequest<T extends { medias: HfMediaRef[] }>(
  userId: number,
  currentAccount: string,
  request: T,
  deps: PortableDeps = {},
): Promise<T> {
  if (!Array.isArray(request.medias) || request.medias.length === 0) return request;
  const origins = await originsOf([...new Set(request.medias.map((m) => m.value))]);
  const foreign = request.medias.filter((m) => {
    const origin = origins.get(m.value);
    return origin && origin.account !== currentAccount;
  });
  if (foreign.length === 0) return request;

  const fetchBytes = deps.fetchBytes ?? realFetch;
  const replaced = new Map<string, string>();
  for (const media of foreign) {
    if (replaced.has(media.value)) continue;
    const origin = origins.get(media.value)!;
    const archived = await mediaDownloadUrl(media.value, `trabajo-${media.value}`).catch(() => null);
    let got = archived ? await fetchBytes(archived) : null;
    if (!got && origin.url) got = await fetchBytes(origin.url);
    if (!got) throw new Error(`No se pudo traer el trabajo ${media.value} de la otra cuenta de Higgsfield.`);
    const video = looksVideo(got.contentType, media.role);
    const file: HfMediaFile = {
      bytes: got.bytes,
      filename: `trabajo-${media.value}.${video ? "mp4" : "png"}`,
      contentType: got.contentType || (video ? "video/mp4" : "image/png"),
      type: video ? "video" : "image",
    };
    replaced.set(media.value, await ensureMedia(userId, file, { higgsfield: deps.higgsfield }));
  }
  console.log(`[higgsfield] ${replaced.size} trabajo(s) de otra cuenta subidos a ${currentAccount} para poder citarlos.`);
  return { ...request, medias: request.medias.map((m) => (replaced.has(m.value) ? { ...m, value: replaced.get(m.value)! } : m)) };
}

/** Lo que necesita la limpieza de rótulos (`referencia-limpia.ts`) para no perder su trabajo al cambiar de cuenta. */
export interface CleanAccount {
  /** La cuenta en uso. */
  key: string;
  /** La referencia se subió en otra cuenta: lo guardado sin cuenta es de la anterior. */
  changed: boolean;
  /** La referencia entera en la cuenta en uso. */
  reference: () => Promise<string>;
  /** Estado de un trabajo hecho en otra cuenta; `null` si ninguna lo encuentra. */
  job: (jobId: string, account?: string) => Promise<HfJob | null>;
  /** Sube a la cuenta en uso el vídeo de un trabajo de otra; `null` si no se puede traer. */
  bring: (jobId: string, url: string) => Promise<string | null>;
}

function accountOfKey(key: string): HiggsfieldAccount | null {
  const at = key.indexOf(":");
  const userId = Number(key.slice(0, at));
  const kind = key.slice(at + 1);
  if (at < 1 || !Number.isSafeInteger(userId)) return null;
  const slot = slotOfKind(kind);
  return slot ? sharedAccount(userId, slot) : kind === "higgsfield" ? personalAccount(userId) : null;
}

export async function cleanAccountFor(
  video: { createdBy: number; createdAt: Date; referenceMediaId: string | null },
  deps: PortableDeps & { reference: () => Promise<string>; portFor?: (account: HiggsfieldAccount) => HiggsfieldPort },
): Promise<CleanAccount> {
  const key = accountKey(await higgsfieldAccountFor(video.createdBy));
  const portFor = deps.portFor ?? ((account: HiggsfieldAccount) => createHiggsfieldPort({ account }));
  return {
    key,
    changed: await referenceInAnotherAccount(video),
    reference: deps.reference,
    async job(jobId, account) {
      // Las limpiezas antiguas no guardaron su cuenta: se mira en las que esta persona ha usado.
      const g = schema.generations;
      const used = account ? [account]
        : (await getDb().selectDistinct({ account: g.hfAccount }).from(g).where(eq(g.userId, video.createdBy))).flatMap((row) => row.account ?? []);
      for (const candidate of used) {
        const found = accountOfKey(candidate);
        if (!found) continue;
        const [job] = await portFor(found).jobs(found.userId, [jobId], 0).catch(() => []);
        if (job && job.failure !== "not_found") return job;
      }
      return null;
    },
    async bring(jobId, url) {
      const got = await (deps.fetchBytes ?? realFetch)(url);
      if (!got) return null;
      return ensureMedia(video.createdBy, { bytes: got.bytes, filename: `trabajo-${jobId}.mp4`, contentType: "video/mp4", type: "video" }, { higgsfield: deps.higgsfield });
    },
  };
}
