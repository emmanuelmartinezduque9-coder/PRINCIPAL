import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getDb, getPool, schema } from "@/db/client";
import { LocalStore } from "@/lib/object-store";
import type { HfJob, HiggsfieldPort } from "@/connectors/higgsfield";
import { saveCredential } from "@/server/credentials";
import { referenceInAnotherAccount } from "@/server/videos/referencia-cuenta";
import type { AuthUser } from "@/server/auth";
import { cleanAccountFor } from "@/server/videos/medios-cuenta";
import { CLEANING_WAIT, cleanReferenceForWan } from "@/server/videos/referencia-limpia";
import { createFakeHiggsfield } from "./helpers/fake-higgsfield";
import { makeProduct, makeUser } from "./helpers/fixtures";
import { truncateAll } from "./helpers/global-setup";

/**
 * Regla fija (Emmanuel, 16/12/2026): una cuenta nueva de Higgsfield recibe sola todos los materiales que usaban las
 * anteriores. Aquí, los que dependían de la cuenta vieja: el vídeo de referencia y la referencia limpia de Wan.
 */
let owner: AuthUser;
let productId: number;
beforeEach(async () => {
  await truncateAll();
  owner = await makeUser("dueno");
  productId = (await makeProduct(owner)).id;
  for (const slot of [2, 3]) await saveCredential(owner.id, `higgsfield:compartida:${slot}`, { accessToken: "a", refreshToken: "r", clientId: "c" }, { needsReconnect: false });
});

const HOUR = 3600_000;
const ago = (hours: number) => new Date(Date.now() - hours * HOUR);
async function video(createdAt: Date, media = "ref-vieja") {
  const [row] = await getDb().insert(schema.videos).values({ productId, createdBy: owner.id, title: "V", createdAt, referenceMediaId: media }).returning();
  return row;
}
const assign = (slot: number, updatedAt: Date) => getDb().insert(schema.higgsfieldAssignments).values({ userId: owner.id, ownerId: owner.id, slot, updatedAt });
const generation = (videoId: number, hfAccount: string, intentAt: Date) => getDb().insert(schema.generations)
  .values({ videoId, userId: owner.id, kind: "clip", round: 1, status: "not_sent", hfAccount, request: {}, count: 1, quotedCredits: 0, intentAt });

describe("el vídeo de referencia en la cuenta en uso", () => {
  it("sin cambio de cuenta vale la subida de la tarjeta", async () => {
    await assign(2, ago(10));
    expect(await referenceInAnotherAccount(await video(ago(5)))).toBe(false);
  });

  it("una copia hecha después del cambio hereda la subida antigua: se vuelve a subir", async () => {
    await video(ago(10));
    await assign(3, ago(5));
    expect(await referenceInAnotherAccount(await video(ago(1)))).toBe(true);
  });

  it("también al volver el dueño a su cuenta personal, que no deja fila de asignación", async () => {
    const row = await video(ago(10));
    expect(await referenceInAnotherAccount(row)).toBe(false);
    await generation(row.id, `${owner.id}:higgsfield:compartida:2`, ago(4));
    expect(await referenceInAnotherAccount(row)).toBe(true);
  });
});

describe("la referencia de Wan ya limpia, al cambiar de cuenta", () => {
  const fake = () => createFakeHiggsfield();
  function setup(old: HfJob | null) {
    const hf = fake();
    const store = new LocalStore(fs.mkdtempSync(path.join(os.tmpdir(), "materiales-")), Buffer.alloc(32, 1));
    const asked: string[] = [];
    const oldPort = { jobs: async (_user: number, ids: string[]) => { asked.push(...ids); return old ? [old] : []; } } as unknown as HiggsfieldPort;
    return { hf, store, asked, oldPort };
  }
  type Setup = ReturnType<typeof setup>;
  const clean = (s: Setup, row: Awaited<ReturnType<typeof video>>) => cleanReferenceForWan(
    { ...row, clipModel: "happy_wan_prime", kind: "replicar", segmentDurationMs: 6000, referenceStorageKey: "referencias/1.mp4" },
    {
      limpiezaNueva: true, store: s.store, higgsfield: s.hf.port, bands: async () => [{ top: 0.1, bottom: 0.2 }],
      account: () => cleanAccountFor(row, {
        higgsfield: s.hf.port, portFor: () => s.oldPort, reference: async () => "ref-nueva",
        fetchBytes: async () => ({ bytes: Buffer.from("limpia"), contentType: "video/mp4" }),
      }),
    },
  );
  const submits = (s: Setup) => s.hf.calls.filter((c) => c.method === "submitVideo");
  const uploads = (s: Setup) => s.hf.calls.filter((c) => c.method === "uploadMedia");

  /** Limpieza pagada en la cuenta 2; después la persona pasa a la 3. */
  async function cleanedThenSwitched(s: Setup) {
    await assign(2, ago(20));
    const row = await video(ago(10));
    // Limpiar usa Seedance: solo sale con el permiso expreso del dueño en ese vídeo (19/12/2026).
    await getPool().query("update videos set clip_model = 'seedance_2_5', seedance_confirmed = true where id = $1", [row.id]);
    await expect(clean(s, row)).rejects.toThrow(CLEANING_WAIT);
    expect(submits(s)).toHaveLength(1);
    await getPool().query("update higgsfield_assignments set slot = 3, updated_at = now()");
    return row;
  }

  it("trae a la cuenta nueva la limpieza ya pagada, sin pagar otra", async () => {
    const s = setup({ jobId: "x", status: "done", failure: null, error: null, urls: ["https://x.cloudfront.net/l.mp4"] });
    const row = await cleanedThenSwitched(s);
    const first = await clean(s, row);
    expect(first).toBeTruthy();
    expect(uploads(s)).toHaveLength(1);
    expect(await clean(s, row)).toBe(first);
    expect(submits(s)).toHaveLength(1);
    expect(s.asked).toHaveLength(1);
  });

  it("si aún se está limpiando en la otra cuenta, espera sin pagar otra", async () => {
    const s = setup({ jobId: "x", status: "pending", failure: null, error: null, urls: [] });
    const row = await cleanedThenSwitched(s);
    await expect(clean(s, row)).rejects.toThrow(CLEANING_WAIT);
    expect(submits(s)).toHaveLength(1);
  });

  it("si no se puede traer, limpia otra vez con la referencia subida a la cuenta nueva", async () => {
    const s = setup(null);
    const row = await cleanedThenSwitched(s);
    await expect(clean(s, row)).rejects.toThrow(CLEANING_WAIT);
    expect(submits(s)).toHaveLength(2);
    expect(JSON.stringify(submits(s)[1])).toContain("ref-nueva");
  });
});
