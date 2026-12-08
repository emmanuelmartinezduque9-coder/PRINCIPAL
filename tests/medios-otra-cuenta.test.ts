import { beforeEach, describe, expect, it } from "vitest";
import { getDb, schema } from "@/db/client";
import { createFakeHiggsfield } from "@/connectors/higgsfield/fake";
import { portableRequest } from "@/server/videos/medios-cuenta";
import type { AuthUser } from "@/server/auth";
import { makeProduct, makeUser } from "./helpers/fixtures";
import { truncateAll } from "./helpers/global-setup";

// Caso real (08/12/2026, lote 62): tras pasar sola a la cuenta 2 por saldo, los clips citaban la imagen aprobada
// por su job_id de la cuenta personal y Higgsfield respondía «Medio de entrada no encontrado» (404).
let owner: AuthUser;
const fetched: string[] = [];
const fetchBytes = async (url: string) => { fetched.push(url); return { bytes: Buffer.from(`bytes de ${url}`), contentType: "image/png" }; };

async function frameJob(jobId: string, hfAccount: string | null) {
  const product = await makeProduct(owner);
  const [video] = await getDb().insert(schema.videos).values({ productId: product.id, createdBy: owner.id, title: "V" }).returning();
  const [gen] = await getDb().insert(schema.generations).values({ videoId: video.id, userId: owner.id, hfAccount, kind: "frame", round: 1, status: "done", request: {}, count: 1, quotedCredits: 0 }).returning();
  await getDb().insert(schema.generationResults).values({ generationId: gen.id, index: 0, jobId, ok: true, url: `https://cdn.test/${jobId}.png` });
}

beforeEach(async () => {
  await truncateAll();
  fetched.length = 0;
  owner = await makeUser("dueno");
});

describe("trabajos citados de otra cuenta de Higgsfield", () => {
  it("la imagen aprobada en la cuenta personal se sube a la cuenta 2 antes de citarla", async () => {
    await frameJob("406a96be-44b7-4d0e-8202-8373727bfb20", null);
    const hf = createFakeHiggsfield().port;
    const request = { model: "m", medias: [
      { role: "image_references" as const, value: "406a96be-44b7-4d0e-8202-8373727bfb20" },
      { role: "video_references" as const, value: "subida-ya-de-esta-cuenta" },
    ] };
    const out = await portableRequest(owner.id, `${owner.id}:higgsfield:compartida:2`, request, { fetchBytes, higgsfield: hf });
    expect(out.medias[0].value).not.toBe("406a96be-44b7-4d0e-8202-8373727bfb20");
    expect(out.medias[0].role).toBe("image_references");
    expect(out.medias[1].value).toBe("subida-ya-de-esta-cuenta");
    expect(fetched).toEqual(["https://cdn.test/406a96be-44b7-4d0e-8202-8373727bfb20.png"]);
  });

  it("en la misma cuenta se cita tal cual, sin descargar nada", async () => {
    await frameJob("aaaaaaaa-0000-0000-0000-000000000001", `${owner.id}:higgsfield:compartida:2`);
    const request = { model: "m", medias: [{ role: "start_image" as const, value: "aaaaaaaa-0000-0000-0000-000000000001" }] };
    const out = await portableRequest(owner.id, `${owner.id}:higgsfield:compartida:2`, request, { fetchBytes, higgsfield: createFakeHiggsfield().port });
    expect(out).toBe(request);
    expect(fetched).toEqual([]);
  });

  it("una imagen antigua del dueño sin cuenta guardada cuenta como de su cuenta personal", async () => {
    await frameJob("bbbbbbbb-0000-0000-0000-000000000002", null);
    const request = { model: "m", medias: [{ role: "start_image" as const, value: "bbbbbbbb-0000-0000-0000-000000000002" }] };
    const out = await portableRequest(owner.id, `${owner.id}:higgsfield`, request, { fetchBytes, higgsfield: createFakeHiggsfield().port });
    expect(out).toBe(request);
  });
});
