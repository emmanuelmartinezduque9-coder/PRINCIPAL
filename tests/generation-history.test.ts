import { beforeEach, describe, expect, it } from "vitest";
import { getDb, schema } from "@/db/client";
import { generationView } from "@/server/videos/generations";
import { createVideo } from "@/server/videos/videos";
import { makeProduct, makeUser } from "./helpers/fixtures";
import { truncateAll } from "./helpers/global-setup";

describe("resultados anteriores de correcciones", () => {
  beforeEach(truncateAll);
  it("conserva el clip sustituido por el revisor y una imagen auxiliar con su motivo", async () => {
    const user = await makeUser("dueno");
    const product = await makeProduct(user);
    const video = await createVideo(user, product.id, {});
    async function generated(kind: string, round: number, reason: string | null, request = {}) {
      const [generation] = await getDb().insert(schema.generations).values({ videoId: video.id, userId: user.id, kind, round, status: "done", rejectReason: reason, request, count: 1, quotedCredits: 0 }).returning();
      const [result] = await getDb().insert(schema.generationResults).values({ generationId: generation.id, index: 0, jobId: `history-${generation.id}`, ok: true, url: `https://example.com/${generation.id}.mp4` }).returning();
      return { generation, result };
    }
    const first = await generated("clip", 1, "Corrección automática: revisor: En el segundo 3: quitar el casco");
    const latest = await generated("clip", 2, null);
    const image = await generated("frame:99", 1, null, { _correctionOpening: { reason: "quitar el casco", startMs: 0, endMs: 6042 } });
    const clip = await generationView(video, "clip", user.id);
    expect(clip.current?.id).toBe(latest.generation.id);
    expect(clip.history).toEqual([expect.objectContaining({ id: first.generation.id, rejectReason: expect.stringContaining("revisor"), results: [expect.objectContaining({ id: first.result.id })] })]);
    const frame = await generationView(video, "frame", user.id);
    expect(frame.history).toEqual([expect.objectContaining({ id: image.generation.id, kind: "frame:99", rejectReason: "quitar el casco", results: [expect.objectContaining({ id: image.result.id })] })]);
  });
});
