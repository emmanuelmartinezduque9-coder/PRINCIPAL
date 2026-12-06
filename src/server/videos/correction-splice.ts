import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { getDb, schema } from "@/db/client";
import { getObjectStore } from "@/lib/object-store";
import { ensureMedia } from "@/server/higgsfield";
import { makeImageFile, makePreviewVideo, probeVideo, spliceClips } from "@/server/media/ffmpeg";
import { correctionSplicePlan, type CorrectionRange } from "./correccion-tramo";
import type { GenDeps } from "./generations";

/** Se guarda con la petición; no forma parte de los parámetros del proveedor. */
export interface CorrectionSplice extends CorrectionRange {
  durationMs: number;
  sourceGenerationId: number;
  sourceResultId: number;
  sourceJobId: string;
  sourceUrl: string;
}

/** El resultado publicable es el empalme. El trabajo pagado conserva su identidad en generations.jobIds. */
export async function finalizeCorrectionSplice(
  generation: { id: number; userId: number; request: unknown },
  replacement: { jobId: string; url: string },
  deps: GenDeps,
): Promise<{ jobId: string; url: string; thumb: Buffer } | null> {
  const plan = (generation.request as { correctionSplice?: CorrectionSplice }).correctionSplice;
  if (!plan) return null;
  const store = getObjectStore();
  if (!store) throw new Error("Falta el almacén del empalme; se conserva la generación sin volver a pagar.");
  const { storedOriginalKey } = await import("./archive");
  const { openClipStream } = await import("./clip");
  const { pipeline } = await import("node:stream/promises");
  const { Readable } = await import("node:stream");
  const { createWriteStream } = await import("node:fs");
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "correction-splice-"));
  try {
    const previous = path.join(dir, "previous.mp4");
    const fresh = path.join(dir, "replacement.mp4");
    const output = path.join(dir, "joined.mp4");
    const load = async (jobId: string, url: string, target: string) => {
      const key = await storedOriginalKey(jobId);
      if (key) await store.download(key, target);
      else {
        const { body } = await openClipStream(url, { fetch: deps.fetch });
        await pipeline(Readable.fromWeb(body as import("node:stream/web").ReadableStream), createWriteStream(target));
      }
    };
    await load(plan.sourceJobId, plan.sourceUrl, previous);
    await load(replacement.jobId, replacement.url, fresh);
    await spliceClips(correctionSplicePlan(plan, plan.durationMs).map(part => ({
      path: part.source === "previous" ? previous : fresh, startMs: part.startMs, durationMs: part.durationMs,
    })), output);
    // ensureMedia es idempotente por contenido: finalizar otra vez no genera ni cobra otro clip.
    const jobId = await ensureMedia(generation.userId, { bytes: await fs.readFile(output), filename: `correccion-${generation.id}.mp4`, contentType: "video/mp4", type: "video" }, deps);
    const prefix = `medios/${jobId}`;
    const thumbPath = path.join(dir, "thumb.jpg");
    const previewPath = path.join(dir, "preview.mp4");
    await makeImageFile(output, thumbPath, "video", 540);
    await makePreviewVideo(output, previewPath);
    await store.putFile(`${prefix}/original.mp4`, output, { contentType: "video/mp4" });
    await store.putFile(`${prefix}/miniatura.jpg`, thumbPath, { contentType: "image/jpeg" });
    await store.putFile(`${prefix}/vista.mp4`, previewPath, { contentType: "video/mp4" });
    const info = await probeVideo(output);
    const saved = { kind: "video", sourceUrl: replacement.url, status: "done", originalKey: `${prefix}/original.mp4`, thumbKey: `${prefix}/miniatura.jpg`, previewKey: `${prefix}/vista.mp4`, mime: "video/mp4", size: (await fs.stat(output)).size, durationMs: info.durationMs, width: info.width, height: info.height, storedAt: new Date() };
    await getDb().insert(schema.storedMedia).values({ jobId, ...saved }).onConflictDoUpdate({ target: schema.storedMedia.jobId, set: saved });
    return { jobId, url: replacement.url, thumb: await fs.readFile(thumbPath) };
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
}
