import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { LocalStore } from "@/lib/object-store";
import type { HfJob, HiggsfieldPort } from "@/connectors/higgsfield";
import { videoParams } from "@/connectors/higgsfield/adapter";
import { HttpError } from "@/server/http";
import { CLEANING_WAIT, cleanReferenceForWan, cleanRequest, LIMPIEZA_NUEVA_CON_SEEDANCE } from "@/server/videos/referencia-limpia";

/**
 * Lotes 121 y 128 de TaschenKniff (14/12/2026): Wan copiaba el rótulo quemado de la referencia y el nuestro salía
 * encima, doble. Antes de Wan, la referencia con rótulos se limpia con Seedance `video_edit` (una vez, sin franjas).
 */

// Los casos históricos que encienden la limpieza simulan una autorización expresa.
vi.mock("@/db/client", async importOriginal => ({
  ...await importOriginal<typeof import("@/db/client")>(),
  getDb: () => ({ select: () => ({ from: () => ({ where: async () => [{ confirmed: true, model: "seedance_2_5" }] }) }) }),
}));

let store: LocalStore;
let job: HfJob;
const submitted: unknown[] = [];
const port = {
  submitVideo: vi.fn(async (_u: number, request: unknown) => { submitted.push(request); return { jobIds: ["limpia-1"], rejected: [], creditsSpent: 40 }; }),
  jobs: vi.fn(async () => [job]),
} as unknown as HiggsfieldPort;
const wan = { id: 452, createdBy: 1, kind: "replicar", clipModel: "happy_wan_prime", segmentDurationMs: 14905, referenceMediaId: "ref-452", referenceStorageKey: "referencias/452.mp4" };
const deps = (bands: number) => ({ limpiezaNueva: true, store, higgsfield: port, bands: async () => Array.from({ length: bands }, () => ({ top: 0.1, bottom: 0.2 })) });
const waits = async (p: Promise<unknown>) => { await expect(p).rejects.toSatisfy((e: unknown) => e instanceof HttpError && e.status === 409 && e.message.startsWith(CLEANING_WAIT)); };

beforeEach(() => {
  store = new LocalStore(fs.mkdtempSync(path.join(os.tmpdir(), "referencia-limpia-")), Buffer.alloc(32, 1));
  submitted.length = 0;
  vi.clearAllMocks();
  job = { jobId: "limpia-1", status: "pending", failure: null, error: null, urls: [] };
});

describe("referencia de Wan sin rótulos", () => {
  it("apagada por Emmanuel (18/12/2026): con rótulos no se manda ninguna limpieza con Seedance y va la referencia tal cual", async () => {
    expect(LIMPIEZA_NUEVA_CON_SEEDANCE).toBe(false);
    const { limpiezaNueva: _l, ...sinPermiso } = deps(3);
    expect(await cleanReferenceForWan(wan, sinPermiso)).toBeNull();
    expect(submitted).toHaveLength(0);
  });

  it("la petición es la de la limpieza a mano: Seedance video_edit, 1080p, sin audio, la referencia como vídeo", () => {
    expect(videoParams(cleanRequest("ref-452"))).toMatchObject({ model: "seedance_2_5", mode: "video_edit", resolution: "1080p", generate_audio: false,
      medias: [{ role: "video_references", value: "ref-452" }] });
    expect(cleanRequest("x").prompt).toMatch(/Erase every piece of overlaid edit text/);
  });

  it("con rótulos: manda una sola limpieza, espera sin bloquear y después usa siempre el trabajo limpio", async () => {
    await waits(cleanReferenceForWan(wan, deps(2)));
    await waits(cleanReferenceForWan(wan, deps(2)));
    expect(submitted).toHaveLength(1);
    job = { ...job, status: "done", urls: ["https://x.cloudfront.net/l.mp4"] };
    expect(await cleanReferenceForWan(wan, deps(2))).toBe("limpia-1");
    // La copia del lote con la misma referencia no vuelve a pagar.
    expect(await cleanReferenceForWan({ ...wan, id: 469, referenceStorageKey: null }, { limpiezaNueva: true, store, higgsfield: port, onScreenText: async () => [] })).toBe("limpia-1");
    expect(submitted).toHaveLength(1);
  });

  it("sin rótulos, con otro modelo o si falla: la referencia de siempre y nada se para", async () => {
    expect(await cleanReferenceForWan(wan, deps(0))).toBeNull();
    expect(await cleanReferenceForWan({ ...wan, referenceMediaId: "otra", clipModel: "hf_mult_motion_control" }, deps(3))).toBeNull();
    await waits(cleanReferenceForWan({ ...wan, referenceMediaId: "falla" }, deps(1)));
    job = { ...job, status: "failed", failure: "failed" };
    expect(await cleanReferenceForWan({ ...wan, referenceMediaId: "falla" }, deps(1))).toBeNull();
    expect(await cleanReferenceForWan({ ...wan, referenceMediaId: "falla" }, deps(1))).toBeNull();
    expect(submitted).toHaveLength(1);
  });

  it("una copia sin la referencia guardada mira el texto en pantalla del desglose", async () => {
    await waits(cleanReferenceForWan({ ...wan, referenceMediaId: "copia", referenceStorageKey: null }, { limpiezaNueva: true, store, higgsfield: port, onScreenText: async () => ["Nie wieder Tüten 🛍️"] }));
    expect(submitted).toHaveLength(1);
  });
});
