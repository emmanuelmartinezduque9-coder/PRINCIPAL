import { beforeEach, describe, expect, it, vi } from "vitest";
import { getPool, setSetting } from "@/db/client";
import { makeProduct, makeUser } from "./helpers/fixtures";
import { truncateAll } from "./helpers/global-setup";
import { addVideoToBatch, createBatch } from "@/server/videos/batches";
import { decideRemedy, getVigilanteSummary, runVigilante } from "@/server/videos/vigilante";

vi.mock("@/server/videos/analysis", () => ({ requestAnalysis: vi.fn(async () => ({ analysisId: 123 })) }));
vi.mock("@/server/videos/edits", () => ({ startEdit: vi.fn(async () => ({ runId: 123 })) }));
vi.mock("@/server/agent", () => ({ requestLinkDownload: vi.fn(async () => ({ taskId: 123 })) }));
vi.mock("@/server/videos/lote", async importOriginal => ({
  ...await importOriginal<typeof import("@/server/videos/lote")>(),
  batchQuestions: vi.fn(async () => []), answerQuestion: vi.fn(async () => {}), kickBatchOfVideo: vi.fn(async () => {}),
}));
import { requestAnalysis } from "@/server/videos/analysis";
import { startEdit } from "@/server/videos/edits";
import { requestLinkDownload } from "@/server/agent";
import { answerQuestion, batchQuestions, kickBatchOfVideo } from "@/server/videos/lote";

describe("decisión pura del vigilante", () => {
  it("respeta el umbral y las esperas del dueño", () => {
    expect(decideRemedy({ idleMinutes: 20, analysisStatus: "failed" })).toBe("wait");
    expect(decideRemedy({ idleMinutes: 200, ownerWaiting: true, internalCheck: true })).toBe("wait");
  });
  it.each(["failed", "paused"])("recupera cualquier desglose %s con límite de 30 minutos", status => {
    expect(decideRemedy({ idleMinutes: 21, analysisStatus: status })).toBe("analysis");
    expect(decideRemedy({ idleMinutes: 21, analysisStatus: status, analysisRetryMinutes: 29 })).toBe("kick");
  });
  it.each(["queued", "running"])("no interrumpe %s antes de 30 minutos sin señales", status => {
    expect(decideRemedy({ idleMinutes: 21, analysisStatus: status, analysisIdleMinutes: 30 })).toBe("kick");
    expect(decideRemedy({ idleMinutes: 31, analysisStatus: status, analysisIdleMinutes: 31 })).toBe("analysis");
  });
  it("limita descargas y montajes", () => {
    expect(decideRemedy({ idleMinutes: 100, failedLink: true, downloadRetryMinutes: 59 })).toBe("kick");
    expect(decideRemedy({ idleMinutes: 100, failedLink: true, downloadRetryMinutes: 60 })).toBe("download");
    expect(decideRemedy({ idleMinutes: 100, failedEdit: true, editRetriesToday: 1 })).toBe("edit");
    expect(decideRemedy({ idleMinutes: 100, failedEdit: true, editRetriesToday: 2 })).toBe("kick");
    expect(decideRemedy({ idleMinutes: 100, internalCheck: true })).toBe("clear_check");
    expect(decideRemedy({ idleMinutes: 100, persona: true })).toBe("persona");
  });
});

const now = new Date("2026-12-04T12:00:00Z");
async function fixture() {
  const user = await makeUser("dueno");
  const product = await makeProduct(user);
  const batch = await createBatch(user, "Vigilante");
  const video = await addVideoToBatch(user, batch.id, { productId: product.id, avatarMode: "sin_sustitucion", avatarPhotoId: null });
  await getPool().query("update batches set status='clips' where id=$1", [batch.id]);
  await getPool().query("update videos set updated_at=$2 where id=$1", [video.id, new Date(now.getTime() - 40 * 60_000)]);
  return { user, batch, video };
}
describe("vigilante con PostgreSQL", () => {
  beforeEach(async () => { await truncateAll(); vi.clearAllMocks(); vi.mocked(batchQuestions).mockResolvedValue([]); });
  it("limpia comprobaciones, persiste el resumen y despierta el lote", async () => {
    const { video } = await fixture();
    await getPool().query("update videos set auto_stop='Comprobación interna: falta evidencia' where id=$1", [video.id]);
    await runVigilante(now);
    expect((await getPool().query("select auto_stop from videos where id=$1", [video.id])).rows[0].auto_stop).toBeNull();
    expect((await getVigilanteSummary())?.batches[0].stuckVideos[0]).toMatchObject({ videoId: video.id, minutesStopped: 40, remedy: "clear_check" });
    expect(kickBatchOfVideo).toHaveBeenCalledWith(video.id);
  });
  it("descarga una vez por hora incluso si falla la petición y sigue con el avance", async () => {
    const { video } = await fixture();
    await getPool().query("update videos set reference_status='failed',reference_source='link',reference_url='https://www.instagram.com/reel/test/' where id=$1", [video.id]);
    vi.mocked(requestLinkDownload).mockRejectedValueOnce(new Error("Mac desconectado"));
    await runVigilante(now); await runVigilante(new Date(now.getTime() + 5 * 60_000));
    expect(requestLinkDownload).toHaveBeenCalledTimes(1);
    expect(kickBatchOfVideo).toHaveBeenCalledTimes(2);
  });
  it("no toca vídeos saltados, terminados, recientes ni lotes pausados", async () => {
    const { video, batch } = await fixture();
    await getPool().query("update videos set auto_skipped=true where id=$1", [video.id]);
    expect((await runVigilante(now))?.batches[0].stuckVideos).toEqual([]);
    await getPool().query("update videos set auto_skipped=false,edit_status='hecho' where id=$1", [video.id]);
    expect((await runVigilante(now))?.batches[0].stuckVideos).toEqual([]);
    await getPool().query("update videos set edit_status=null,updated_at=$2 where id=$1", [video.id, now]);
    expect((await runVigilante(now))?.batches[0].stuckVideos).toEqual([]);
    await getPool().query("update batches set status='pausado' where id=$1", [batch.id]);
    expect((await runVigilante(now))?.batches).toEqual([]);
    expect(kickBatchOfVideo).not.toHaveBeenCalled();
  });
  it("elige la primera opción bib y respeta una pregunta obligatoria", async () => {
    const { video } = await fixture();
    vi.mocked(batchQuestions).mockResolvedValue([{ videoId: video.id, key: "c1:persona:nina", kind: "persona", text: "Persona", options: [{ value: "bib:2", label: "Niña" }], freeText: false, href: null }]);
    await runVigilante(now);
    expect(answerQuestion).toHaveBeenCalledWith(expect.anything(), expect.anything(), { videoId: video.id, key: "c1:persona:nina", value: "bib:2" });
    vi.mocked(batchQuestions).mockResolvedValue([{ videoId: video.id, key: "song", kind: "cancion", text: "Canción", options: [], freeText: false, href: null }]);
    expect((await runVigilante(now))?.batches[0].stuckVideos).toEqual([]);
  });
  it("aplica el backoff persistente del desglose", async () => {
    const { video } = await fixture();
    await getPool().query("insert into video_analyses(video_id,version,status,updated_at,created_by) select id,1,'paused',$2,created_by from videos where id=$1", [video.id, new Date(now.getTime()-40*60_000)]);
    await runVigilante(now);
    expect(requestAnalysis).toHaveBeenCalledTimes(1);
    await runVigilante(new Date(now.getTime()+21*60_000));
    expect(requestAnalysis).toHaveBeenCalledTimes(1);
  });
  it("cuenta avances de generaciones y respeta imágenes pendientes o rechazadas", async () => {
    const { video, user } = await fixture();
    const recent = new Date(now.getTime() - 5 * 60_000);
    await getPool().query("insert into generations(video_id,kind,round,user_id,request,count,quoted_credits,status,intent_at,finished_at) values($1,'frame',1,$2,'{}',1,0,'done',$3,$3)", [video.id, user.id, recent]);
    expect((await runVigilante(now))?.batches[0].stuckVideos).toEqual([]);
    await getPool().query("update generations set intent_at=$2,finished_at=$2 where video_id=$1", [video.id, new Date(now.getTime()-40*60_000)]);
    expect((await runVigilante(now))?.batches[0].stuckVideos).toEqual([]);
    await getPool().query("update generations set reject_reason='Quiero corregir la cara' where video_id=$1", [video.id]);
    expect((await runVigilante(now))?.batches[0].stuckVideos).toEqual([]);
    expect(kickBatchOfVideo).not.toHaveBeenCalled();
  });
  it("limita a dos montajes por día", async () => {
    const { video, user } = await fixture();
    await getPool().query("insert into edit_runs(video_id,status,spec,requested_by,created_at) values($1,'failed','{}',$2,$3)", [video.id,user.id,new Date(now.getTime()-40*60_000)]);
    await setSetting(`vigilante.video.${video.id}`, { edits: ["2026-12-04T01:00:00Z"] });
    await runVigilante(now); await runVigilante(now);
    expect(startEdit).toHaveBeenCalledTimes(1);
    await runVigilante(new Date("2026-12-05T12:00:00Z"));
    expect(startEdit).toHaveBeenCalledTimes(2);
  });
});
