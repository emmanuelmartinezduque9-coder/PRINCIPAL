import fs from "node:fs";
import path from "node:path";
import { agruparCobros, sumaCobros } from "@/lib/gastos-grupos";
import { sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { getDb, schema } from "@/db/client";
import {
  cargoDe,
  detalleGastosVideo,
  marcarAvisados,
  rangoDe,
  resumenGastos,
  revisarAvisos,
  emparejarCobros,
  esDelModelo,
  ajustarAlSaldo, repartirPorRecargas,
  sumarMovimientos,
  tipoDeGeneracion,
} from "@/server/videos/gastos-higgsfield";
import { truncateAll } from "./helpers/global-setup";
import { makeProduct, makeUser } from "./helpers/fixtures";

describe("gastos de Higgsfield: cómo cuenta cada fila", () => {
  it("credits_spent manda; sin él, enviado o desconocido es presupuestado y hecho cuenta lo presupuestado", () => {
    expect(cargoDe("failed", 7, 20)).toEqual({ gastado: 7, presupuestado: 0 });
    expect(cargoDe("submitted", null, 20)).toEqual({ gastado: 0, presupuestado: 20 });
    expect(cargoDe("unknown", null, 20)).toEqual({ gastado: 0, presupuestado: 20 });
    expect(cargoDe("done", null, 20)).toEqual({ gastado: 20, presupuestado: 0 });
    expect(cargoDe("failed", null, 20)).toEqual({ gastado: 0, presupuestado: 0 });
    expect(cargoDe("not_sent", null, 20)).toEqual({ gastado: 0, presupuestado: 0 });
  });

  it("el tipo sale del kind con o sin sufijo", () => {
    expect(["frame", "frame:2", "clip", "clip:3", "upscale", "upscale:1"].map(tipoDeGeneracion)).toEqual(["imagen", "imagen", "video", "video", "mejora", "mejora"]);
  });

  it("por cuenta suma los cobros del periodo y aparte lo devuelto", () => {
    const at = (iso: string) => new Date(iso);
    const r = sumarMovimientos(
      [
        { model: "Nano Banana 2.1", credits: -2, action: "spend", at: at("2026-12-16T00:45:00Z") },
        { model: "Topaz Video", credits: -5, action: "spend", at: at("2026-12-16T00:04:00Z") },
        { model: "Nano Banana 2.1", credits: -2, action: "spend", at: at("2026-12-10T00:00:00Z") },
        { model: "Topaz Video", credits: 5, action: "refund", at: at("2026-12-16T00:05:00Z") },
        { model: "—", credits: 1000, action: "grant", at: at("2026-12-16T00:06:00Z") },
      ],
      { desde: at("2026-12-15T23:00:00Z"), hasta: at("2026-12-16T23:00:00Z") },
    );
    expect(r).toEqual({ gastado: 7, devuelto: 5, movimientos: 2, porModelo: [{ modelo: "Topaz Video", creditos: 5 }, { modelo: "Nano Banana 2.1", creditos: 2 }] });
  });

  it("cada generación se queda con un cobro de su modelo, el más cercano a su envío (vídeo 43: 8, no 410)", () => {
    const t = (ms: number) => new Date(Date.UTC(2026, 11, 18, 0, 59, 33) + ms);
    const cobros = [
      { key: "a", model: "Muse Video 2.0", credits: 5, at: t(447) },
      { key: "b", model: "Muse Video 2.0", credits: 7, at: t(673) },
      { key: "c", model: "Muse Video 2.0", credits: 8, at: t(859) },
      { key: "s", model: "Seedance 2.5", credits: 390, at: t(12_000) },
      { key: "g", model: "Higgsfield Genjutsu - Motion Transfer", credits: 60, at: t(20_000) },
    ];
    const envio = (id: number, modelo: string, ms: number) => ({ id, modelo, trabajos: 1, ancla: t(ms), desde: t(ms - 5000), hasta: t(ms + 30_000) });
    const r = emparejarCobros(
      [envio(1, "muse_video_2_0", 450), envio(2, "muse_video_2_0", 680), envio(3, "muse_video_2_0", 860), envio(4, "hf_mult_motion_control", 19_900)],
      cobros,
      new Set(),
    );
    expect([...r].sort((x, y) => x[0] - y[0])).toEqual([
      [1, { creditos: 5, claves: ["a"] }],
      [2, { creditos: 7, claves: ["b"] }],
      [3, { creditos: 8, claves: ["c"] }],
      [4, { creditos: 60, claves: ["g"] }],
    ]);
    expect(esDelModelo("happy_wan_prime", "Happy Wan Prime Video")).toBe(true);
    expect(esDelModelo("wan3_0_prime", "Wan 3.0 Prime Video")).toBe(true);
    expect(esDelModelo("nano_banana_2_1", "Nano Banana 2.1")).toBe(true);
    expect(esDelModelo("seedance_2_5", "Muse Video 2.0")).toBe(false);
  });

  it("reparte el gasto entre recargas: primero la más antigua, devoluciones a su recarga y el reset caduca el plan", () => {
    const d = (dia: number, h = 0) => new Date(Date.UTC(2026, 10, dia, h));
    const r = repartirPorRecargas([
      { model: "Nano Banana 2.1", credits: -4, action: "spend", at: d(1) },
      { model: "Subscription Credits", credits: 100, action: "grant", at: d(2) },
      { model: "Seedance 2.5", credits: -60, action: "spend", at: d(3) },
      { model: "Seedance 2.5", credits: 10, action: "refund", at: d(3, 1) },
      { model: "Credit Package", credits: 50, action: "grant", at: d(4) },
      { model: "Muse Video 2.0", credits: -70, action: "spend", at: d(5) },
      { model: "Subscription Credits Reset", credits: -5, action: "deduct", at: d(6) },
      { model: "Subscription Credits", credits: 200, action: "grant", at: d(6) },
    ]);
    expect(r.map((x) => [x.tipo, x.creditos, x.gastado, x.devuelto, x.restante, x.caducado, x.cobros])).toEqual([
      ["Créditos del plan", 200, 0, 0, 200, 0, 0],
      ["Recarga comprada", 50, 20, 0, 30, 0, 1],
      ["Créditos del plan", 100, 110, 10, 0, 0, 2],
      [null, 0, 4, 0, 0, 0, 1],
    ]);
    // El cobro de 70 salió de dos recargas: cada lista enseña su parte y suma lo mismo que su resumen.
    expect(r[1].detalle.map((c) => [c.credits, c.total])).toEqual([[20, 70]]);
    for (const x of r) expect(x.detalle.reduce((n, c) => n + c.credits, 0)).toBe(x.gastado);
  });

  it("manda el saldo real de Higgsfield: con saldo 0 la recarga pasa al historial y lo que falta queda a la vista", () => {
    const rec = [{ tipo: "Recarga comprada", restante: 40 }, { tipo: "Créditos del plan", restante: 10 }, { tipo: null, restante: 0 }];
    expect(ajustarAlSaldo(rec, 0).map((x) => [x.restante, x.sinExplicar])).toEqual([[0, 40], [0, 10], [0, 0]]);
    expect(ajustarAlSaldo(rec, 35).map((x) => [x.restante, x.sinExplicar])).toEqual([[35, 5], [0, 10], [0, 0]]);
    for (const saldo of [50, 49.2, 60, null]) expect(ajustarAlSaldo(rec, saldo).map((x) => [x.restante, x.sinExplicar])).toEqual([[40, 0], [10, 0], [0, 0]]);
  });

  it("agrupa los cobros por vídeo y los grupos suman lo mismo que la lista", () => {
    const c = (creditos: number, videoId: number | null, deLaApp = true, producto: string | null = null) => ({ fecha: "2026-12-18T10:00:00.000Z", modelo: "x", creditos, total: null, videoId, producto, kind: null, prompt: null, deLaApp, enlace: null });
    const cobros = [c(252, 1), c(2, 2), c(6, 1), c(8.5, null, false), c(10, null, true, "EisWerk"), c(3, null)];
    const g = agruparCobros(cobros, []);
    expect(g.map((x) => [x.id, x.total, x.cobros.length])).toEqual([["video-1", 258, 2], ["producto-EisWerk", 10, 1], ["fuera", 8.5, 1], ["suelto", 3, 1], ["video-2", 2, 1]]);
    expect(g.reduce((n, x) => n + x.total, 0)).toBe(sumaCobros(cobros));
  });

  it("los periodos van en hora de Madrid", () => {
    const ahora = new Date("2026-12-18T10:00:00Z");
    expect(rangoDe("hoy", ahora).desde.toISOString()).toBe("2026-12-17T23:00:00.000Z");
    expect(rangoDe("7d", ahora).desde.toISOString()).toBe("2026-12-11T23:00:00.000Z");
    expect(rangoDe("mes", ahora).desde.toISOString()).toBe("2026-11-30T23:00:00.000Z");
    const r = rangoDe("rango", ahora, "2026-12-01", "2026-12-02");
    expect([r.desde.toISOString(), r.hasta.toISOString()]).toEqual(["2026-11-30T23:00:00.000Z", "2026-12-02T23:00:00.000Z"]);
    expect(() => rangoDe("rango", ahora, "2026-12-05", "2026-12-01")).toThrow();
  });
});

async function escenario() {
  const db = getDb();
  const dueno = await makeUser("dueno", { name: "Emmanuel" });
  const colaborador = await makeUser("colaborador", { name: "Ana" });
  const product = await makeProduct(dueno, { name: "EisWerk" });
  const [lote] = await db.insert(schema.batches).values({ name: "Lote prueba", createdBy: dueno.id }).returning();
  const [barato] = await db.insert(schema.videos).values({ productId: product.id, createdBy: dueno.id, title: "Vídeo barato", batchId: lote.id }).returning();
  const [caro] = await db.insert(schema.videos).values({ productId: product.id, createdBy: dueno.id, title: "Vídeo caro" }).returning();
  const gen = (videoId: number, kind: string, round: number, status: string, quotedCredits: number, creditsSpent: number | null) => ({
    videoId,
    kind,
    round,
    status,
    userId: dueno.id,
    request: { model: kind.startsWith("clip") ? "happy_wan_prime" : "nano_banana_pro" },
    count: 1,
    quotedCredits,
    creditsSpent,
  });
  const [frame] = await db.insert(schema.generations).values(gen(barato.id, "frame", 1, "done", 6, 5)).returning();
  await db.insert(schema.generationResults).values({ generationId: frame.id, index: 0, jobId: "0d0e0f10-1111-4222-8333-444455556666", url: "https://d8j0ntlcm91z4.cloudfront.net/u/hf_job-1.png", ok: true, thumbMime: "image/jpeg", thumb: Buffer.from([1, 2, 3]) });
  await db.insert(schema.generations).values([
    gen(barato.id, "clip", 1, "submitted", 40, null), // presupuestado
    gen(barato.id, "upscale", 1, "failed", 9, null), // no cuenta
    gen(caro.id, "frame:2", 1, "done", 8, null), // cuenta lo presupuestado
    gen(caro.id, "clip", 1, "done", 90, 95),
  ]);
  await db.insert(schema.dubs).values({ videoId: caro.id, userId: dueno.id, sourceSha256: "x", status: "done", quotedCredits: 12, creditsSpent: 10 });
  return { dueno, colaborador, product, barato, caro };
}

describe("gastos de Higgsfield con la base de datos", () => {
  beforeEach(truncateAll);

  it("suma por tipo, separa lo presupuestado y marca los vídeos de más de 100", async () => {
    const { dueno, barato, caro } = await escenario();
    const r = await resumenGastos(dueno, rangoDe("hoy"));
    expect(r.porTipo).toEqual({ imagen: 13, video: 95, mejora: 0, doblaje: 10, mockup: 0, marca: 0 });
    expect(r.total).toBe(118);
    expect(r.presupuestado).toBe(40);
    const porId = new Map(r.videos.map((v) => [v.videoId, v]));
    expect(porId.get(caro.id)).toMatchObject({ creditos: 113, excede: true, persona: "Emmanuel", producto: "EisWerk" });
    expect(porId.get(barato.id)).toMatchObject({ creditos: 5, presupuestado: 40, excede: false, lote: "Lote prueba" });
  });

  it("el detalle trae cada generación con su modelo, estado, créditos y miniatura", async () => {
    const { dueno, barato } = await escenario();
    const gens = await detalleGastosVideo(dueno, barato.id);
    expect(gens.map((g) => [g.kind, g.modelo, g.estado, g.creditos, g.presupuestado, g.miniaturas.length])).toEqual([
      ["frame", "nano_banana_pro", "done", 5, 0, 1],
      ["clip", "happy_wan_prime", "submitted", 0, 40, 0],
      ["upscale", "nano_banana_pro", "failed", 0, 0, 0],
    ]);
    expect(gens[0].enlaces).toEqual([{ url: "https://higgsfield.ai/share/0d0e0f10-1111-4222-8333-444455556666", jobId: "0d0e0f10-1111-4222-8333-444455556666" }]);
  });

  it("solo el dueño lo ve", async () => {
    const { colaborador, barato } = await escenario();
    await expect(resumenGastos(colaborador, rangoDe("hoy"))).rejects.toThrow(/dueño/);
    await expect(detalleGastosVideo(colaborador, barato.id)).rejects.toThrow(/dueño/);
  });

  it("avisa una sola vez por vídeo", async () => {
    const { dueno, caro } = await escenario();
    expect((await revisarAvisos()).map((a) => a.videoId)).toEqual([caro.id]);
    expect((await revisarAvisos()).map((a) => a.videoId)).toEqual([caro.id]); // recargar no duplica
    await marcarAvisados(dueno, [caro.id]);
    expect(await revisarAvisos()).toEqual([]);
    // Aunque siga gastando, no vuelve a avisar.
    await getDb().insert(schema.generations).values({ videoId: caro.id, kind: "upscale", round: 1, status: "done", userId: dueno.id, request: {}, count: 1, quotedCredits: 30, creditsSpent: 30 });
    expect(await revisarAvisos()).toEqual([]);
  });

  it("al activarlo, los vídeos antiguos de más de 100 quedan como avisados (sin avalancha)", async () => {
    const { caro } = await escenario();
    const migracion = fs.readFileSync(path.join(__dirname, "../drizzle/0097_avisos_gasto_higgsfield.sql"), "utf8");
    const insert = migracion.slice(migracion.indexOf("INSERT INTO"));
    await getDb().execute(sql.raw(insert));
    const filas = await getDb().select().from(schema.higgsfieldSpendAlerts);
    expect(filas.map((f) => [f.videoId, f.baseline, f.notifiedAt !== null])).toEqual([[caro.id, true, true]]);
    expect(await revisarAvisos()).toEqual([]);
  });
});
