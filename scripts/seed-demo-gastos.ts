/**
 * Datos SIMULADOS para ver «Gastos Higgsfield» (SOLO en este ordenador; nunca genera nada ni toca la nube):
 *
 *   PRINCIPAL_DATA_DIR=<carpeta temporal> npx tsx scripts/seed-demo-gastos.ts <carpeta con .jpg>
 *
 * Crea dos productos, un lote y cinco vídeos con rondas de imagen, clip, mejora y doblaje (gastados,
 * presupuestados sin cobrar y fallidos), un mockup y dos imágenes de marca, con las miniaturas dadas.
 */
import fs from "node:fs";
import path from "node:path";
import { getDb, getPool, schema } from "../src/db/client";
import { runMigrations } from "../src/db/migrate";
import { seed } from "../src/db/seed";
import { isCloud } from "../src/lib/cloud-env";
import { startEmbeddedPg } from "./pg";

async function main() {
  if (isCloud(process.env)) throw new Error("Este script es solo para el propio ordenador.");
  const dir = process.argv[2];
  if (!dir) throw new Error("Pásale una carpeta con miniaturas .jpg");
  const jpgs = fs.readdirSync(dir).filter((f) => f.endsWith(".jpg")).map((f) => fs.readFileSync(path.join(dir, f)));
  let url = process.env.DATABASE_URL;
  let stop = async () => {};
  if (!url) {
    const pg = await startEmbeddedPg();
    url = pg.url;
    stop = pg.stop;
  }
  process.env.DATABASE_URL = url;
  await runMigrations(url);
  await seed(url);
  const db = getDb();
  try {
    const ahora = Date.now();
    const hace = (h: number) => new Date(ahora - h * 3_600_000);
    const [ana] = await db.insert(schema.users).values({ email: "ana@prueba.local", name: "Ana (prueba)", passwordHash: "x", role: "colaborador" }).returning();
    const [emma] = await db.insert(schema.users).values({ email: "emma@prueba.local", name: "Emmanuel (prueba)", passwordHash: "x", role: "dueno" }).returning();
    const [eis] = await db.insert(schema.products).values({ name: "EisWerk (prueba)", createdBy: 0, summary: "Eismaschine" }).returning();
    const [tasche] = await db.insert(schema.products).values({ name: "TaschenKniff (prueba)", createdBy: 0, summary: "Faltbare Tasche" }).returning();
    const [lote] = await db.insert(schema.batches).values({ name: "Lote de prueba · gastos", createdBy: emma.id }).returning();
    let n = 0;
    const thumb = () => jpgs[n++ % jpgs.length];

    async function video(title: string, productId: number, persona: number, gens: Array<[kind: string, round: number, status: string, quoted: number, spent: number | null, model: string, horas: number]>) {
      const [v] = await db.insert(schema.videos).values({ productId, createdBy: persona, title, batchId: lote.id }).returning();
      for (const [kind, round, status, quoted, spent, model, horas] of gens) {
        const [g] = await db
          .insert(schema.generations)
          .values({ videoId: v.id, kind, round, status, userId: persona, request: { model }, count: 1, quotedCredits: quoted, creditsSpent: spent, intentAt: hace(horas), finishedAt: status === "done" ? hace(horas - 0.2) : null })
          .returning();
        if (status === "done") await db.insert(schema.generationResults).values({ generationId: g.id, index: 0, jobId: `demo-${g.id}`, ok: true, thumbMime: "image/jpeg", thumb: thumb() });
      }
      return v;
    }

    await video("Vídeo 150 · niña regalo", eis.id, emma.id, [
      ["frame", 1, "done", 6, 6, "nano_banana_pro", 3],
      ["frame:2", 1, "done", 6, 6, "nano_banana_pro", 3],
      ["frame:3", 1, "done", 6, 6, "nano_banana_pro", 3],
      ["clip", 1, "done", 45, 45, "happy_wan_prime", 2],
      ["clip:2", 1, "done", 30, 30, "happy_wan_prime", 2],
      ["upscale", 1, "done", 12, 12, "topaz", 1.5],
    ]);
    const caro = await video("Vídeo 143 · Aldi Oreo", eis.id, emma.id, [
      ["frame", 1, "done", 6, 6, "nano_banana_pro", 30],
      ["frame", 2, "done", 6, 6, "nano_banana_pro", 29],
      ["clip", 1, "done", 60, 64, "muse_video_2_0", 28],
      ["clip", 2, "failed", 60, null, "muse_video_2_0", 27],
      ["clip", 3, "done", 60, 58, "muse_video_2_0", 26],
      ["upscale", 1, "done", 12, 12, "topaz", 25],
    ]);
    await db.insert(schema.dubs).values({ videoId: caro.id, userId: emma.id, sourceSha256: "demo", status: "done", quotedCredits: 20, creditsSpent: 18, createdAt: hace(24), updatedAt: hace(23.8) });
    await video("Vídeo 151 · TaschenKniff súper", tasche.id, ana.id, [
      ["frame", 1, "done", 6, 6, "nano_banana_pro", 1],
      ["clip", 1, "submitted", 50, null, "seedance_2_5", 0.5],
    ]);
    await video("Vídeo 152 · TaschenKniff estadio", tasche.id, ana.id, [
      ["frame", 1, "done", 6, null, "nano_banana_pro", 0.8],
      ["clip", 1, "unknown", 40, null, "wan3_0_prime", 0.4],
    ]);
    await video("Vídeo 153 · bloqueado", eis.id, emma.id, [["frame", 1, "not_sent", 6, null, "nano_banana_pro", 0.2]]);

    const foto = async (productId: number, role: string) => {
      const data = thumb();
      const [p] = await db.insert(schema.productPhotos).values({ productId, mime: "image/jpeg", size: data.length, data, role, createdBy: 0 }).returning();
      return p.id;
    };
    await db.insert(schema.productIntakes).values({ productId: tasche.id, createdBy: ana.id, url: "https://ejemplo.local/tasche", kind: "web", country: "DE", status: "listo", mockupStatus: "hecho", mockupCredits: 8, mockupPhotoId: await foto(tasche.id, "articulo"), createdAt: hace(5) } as typeof schema.productIntakes.$inferInsert);
    await db.insert(schema.productBrandAssets).values({ productId: eis.id, kind: "marca", status: "hecho", credits: 10, photoId: await foto(eis.id, "marca"), updatedAt: hace(6) });
    await db.insert(schema.productBrandAssets).values({ productId: eis.id, kind: "caja", status: "hecho", credits: 10, photoId: await foto(eis.id, "otro"), updatedAt: hace(4) });
    console.log("Datos de prueba listos: /gastos-higgsfield");
  } finally {
    await getPool().end();
    await stop();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
