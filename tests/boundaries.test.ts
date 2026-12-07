import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/** Límites de la arquitectura que se comprueban leyendo el código fuente. */

const ROOT = path.resolve(__dirname, "..");
const SRC = path.join(ROOT, "src");

function sourceFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (entry.name.startsWith("._")) return []; // copias de macOS en discos exFAT
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(full);
    return /\.(ts|tsx|js|jsx|mts|cts)$/.test(entry.name) ? [full] : [];
  });
}

const files = sourceFiles(SRC).map((file) => ({
  rel: path.relative(ROOT, file).split(path.sep).join("/"),
  text: fs.readFileSync(file, "utf8"),
}));

/** Formas de llegar a las tablas de productos sin pasar por la capa de acceso. */
const PRODUCT_TABLE_PATTERNS = [
  /schema\.products\b/,
  /schema\.productAssignments\b/,
  /\bproduct_assignments\b/,
  /import\s*\{[^}]*\b(products|productAssignments)\b[^}]*\}\s*from\s*["'][^"']*db\/schema["']/,
];
const PRODUCT_LAYER = new Set(["src/server/access.ts", "src/server/products.ts"]);

/** Importar el cliente de la base de datos, con alias o con ruta relativa, estático o dinámico. */
const DB_CLIENT_IMPORT = /(from\s*|import\s*\(\s*|require\s*\(\s*)["'][^"']*db\/client["']/;
// Salud comprueba que la base de datos responde: necesita abrirla.
const DB_CLIENT_EXEMPT = new Set(["src/app/api/health/route.ts"]);

/** El SDK de Anthropic, se importe como se importe (también sus subrutas). */
const ANTHROPIC_SDK = /@anthropic-ai\/sdk/;
const LLM_LAYER = "src/llm/";

/** La tabla de pasos de los trabajos y la cola: solo `src/jobs/` las usa. */
const JOB_STEPS_TABLE = [/schema\.jobSteps\b/, /\bjob_steps\b/];
const PG_BOSS = /["']pg-boss["']/;
const JOBS_LAYER = "src/jobs/";

/** El SDK de MCP (cualquier paquete `@modelcontextprotocol/*`): solo el conector de Higgsfield. */
const MCP_SDK = /@modelcontextprotocol\//;
const HIGGSFIELD_LAYER = "src/connectors/higgsfield/";

describe("límites del código", () => {
  it("encuentra el código fuente (la comprobación no pasa por no mirar nada)", () => {
    expect(files.some((f) => f.rel === "src/server/access.ts")).toBe(true);
    const access = files.find((f) => f.rel === "src/server/access.ts")!;
    expect(PRODUCT_TABLE_PATTERNS.some((p) => p.test(access.text))).toBe(true);
    expect(DB_CLIENT_IMPORT.test('import { getDb } from "@/db/client";')).toBe(true);
    expect(DB_CLIENT_IMPORT.test('const { getDb } = await import("../../db/client");')).toBe(true);
    const gateway = files.find((f) => f.rel === "src/llm/gateway.ts");
    expect(gateway && ANTHROPIC_SDK.test(gateway.text)).toBe(true);
  });

  it("solo access.ts y products.ts tocan las tablas de productos", () => {
    const offenders = files
      .filter((f) => !f.rel.startsWith("src/db/") && !PRODUCT_LAYER.has(f.rel))
      .filter((f) => PRODUCT_TABLE_PATTERNS.some((p) => p.test(f.text)))
      .map((f) => f.rel);
    expect(offenders).toEqual([]);
  });

  it("las rutas y pantallas no abren la base de datos por su cuenta", () => {
    const offenders = files
      .filter((f) => f.rel.startsWith("src/app/") || f.rel.startsWith("src/components/"))
      .filter((f) => !DB_CLIENT_EXEMPT.has(f.rel))
      .filter((f) => DB_CLIENT_IMPORT.test(f.text))
      .map((f) => f.rel);
    expect(offenders).toEqual([]);
  });

  it("solo src/jobs toca la tabla de pasos e importa la cola", () => {
    const steps = files.find((f) => f.rel === "src/jobs/steps.ts");
    expect(steps && JOB_STEPS_TABLE.some((p) => p.test(steps.text))).toBe(true);
    const boss = files.find((f) => f.rel === "src/jobs/boss.ts");
    expect(boss && PG_BOSS.test(boss.text)).toBe(true);

    const offenders = files
      .filter((f) => !f.rel.startsWith(JOBS_LAYER) && !f.rel.startsWith("src/db/"))
      .filter((f) => PG_BOSS.test(f.text) || JOB_STEPS_TABLE.some((p) => p.test(f.text)))
      .map((f) => f.rel);
    expect(offenders).toEqual([]);
  });

  it("dentro de src, solo src/server/media lanza procesos", () => {
    const CHILD_PROCESS = /["'](node:)?child_process["']/;
    expect(CHILD_PROCESS.test('import { spawn } from "node:child_process";')).toBe(true);
    expect(files.some((f) => f.rel === "src/server/media/ffmpeg.ts" && CHILD_PROCESS.test(f.text))).toBe(true);
    const offenders = files
      .filter((f) => !f.rel.startsWith("src/server/media/"))
      .filter((f) => CHILD_PROCESS.test(f.text))
      .map((f) => f.rel);
    expect(offenders).toEqual([]);
  });

  it("solo src/llm importa el SDK de Anthropic", () => {
    const offenders = files
      .filter((f) => !f.rel.startsWith(LLM_LAYER))
      .filter((f) => ANTHROPIC_SDK.test(f.text))
      .map((f) => f.rel);
    expect(offenders).toEqual([]);
  });

  it("solo src/connectors/higgsfield (cliente) y src/server/muse/mcp.ts (conector de Muse) importan el SDK de MCP", () => {
    expect(MCP_SDK.test('import { Client } from "@modelcontextprotocol/client";')).toBe(true);
    expect(files.some((f) => f.rel === "src/connectors/higgsfield/mcp.ts" && MCP_SDK.test(f.text))).toBe(true);
    const offenders = files
      .filter((f) => !f.rel.startsWith(HIGGSFIELD_LAYER) && f.rel !== "src/server/muse/mcp.ts")
      .filter((f) => MCP_SDK.test(f.text))
      .map((f) => f.rel);
    expect(offenders).toEqual([]);
  });

  it("solo las tablas de vídeo se tocan desde src/server/videos", () => {
    const VIDEO_TABLES = [
      /schema\.(videos|videoFrames|uploadSessions|videoAnalyses|generations|generationResults|batches|batchProducts|libraryClips|productBodies)\b/,
      /\b(video_frames|upload_sessions|video_analyses|generation_results|batch_products|library_clips|product_bodies)\b/,
    ];
    expect(VIDEO_TABLES.some((p) => p.test("getDb().update(schema.generations)"))).toBe(true);
    expect(VIDEO_TABLES.some((p) => p.test("select thumb from generation_results"))).toBe(true);
    expect(VIDEO_TABLES.some((p) => p.test("getDb().select().from(schema.videoFrames)"))).toBe(true);
    expect(VIDEO_TABLES.some((p) => p.test("getDb().update(schema.videoAnalyses)"))).toBe(true);
    expect(VIDEO_TABLES.some((p) => p.test("select * from video_analyses"))).toBe(true);
    expect(VIDEO_TABLES.some((p) => p.test("getDb().delete(schema.batchProducts)"))).toBe(true);
    expect(VIDEO_TABLES.some((p) => p.test("select notes from batch_products"))).toBe(true);
    // La biblioteca de clips y los cuerpos de producto también son tablas de vídeo.
    expect(VIDEO_TABLES.some((p) => p.test("getDb().insert(schema.libraryClips)"))).toBe(true);
    expect(VIDEO_TABLES.some((p) => p.test("getDb().delete(schema.productBodies)"))).toBe(true);
    expect(VIDEO_TABLES.some((p) => p.test("update library_clips lc set video_id = 1"))).toBe(true);
    expect(VIDEO_TABLES.some((p) => p.test("select 1 from product_bodies b"))).toBe(true);
    expect(files.some((f) => f.rel === "src/server/videos/library.ts" && VIDEO_TABLES.some((p) => p.test(f.text)))).toBe(true);
    expect(files.some((f) => f.rel === "src/server/videos/bodies.ts" && VIDEO_TABLES.some((p) => p.test(f.text)))).toBe(true);
    expect(files.some((f) => f.rel === "src/server/videos/videos.ts" && VIDEO_TABLES.some((p) => p.test(f.text)))).toBe(true);
    const offenders = files
      .filter((f) => !f.rel.startsWith("src/server/videos/") && !f.rel.startsWith("src/db/"))
      .filter((f) => VIDEO_TABLES.some((p) => p.test(f.text)))
      .map((f) => f.rel);
    expect(offenders).toEqual([]);
  });

  it("solo src/server/higgsfield.ts toca la tabla de medios subidos", () => {
    const MEDIA_TABLE = [/schema\.higgsfieldMedia\b/, /\bhiggsfield_media\b/];
    expect(files.some((f) => f.rel === "src/server/higgsfield.ts" && MEDIA_TABLE.some((p) => p.test(f.text)))).toBe(true);
    const offenders = files
      .filter((f) => f.rel !== "src/server/higgsfield.ts" && !f.rel.startsWith("src/db/"))
      .filter((f) => MEDIA_TABLE.some((p) => p.test(f.text)))
      .map((f) => f.rel);
    expect(offenders).toEqual([]);
  });

  it("solo src/server/songs.ts toca la tabla de canciones", () => {
    const SONGS_TABLE = [/schema\.songs\b/, /\b(from|into|update|join)\s+"?songs\b/i];
    expect(SONGS_TABLE.some((p) => p.test("select size from songs where id = 1"))).toBe(true);
    expect(files.some((f) => f.rel === "src/server/songs.ts" && SONGS_TABLE.some((p) => p.test(f.text)))).toBe(true);
    const offenders = files
      .filter((f) => f.rel !== "src/server/songs.ts" && !f.rel.startsWith("src/db/"))
      .filter((f) => SONGS_TABLE.some((p) => p.test(f.text)))
      .map((f) => f.rel);
    expect(offenders).toEqual([]);
  });

  it("solo src/server/avatars.ts toca la biblioteca de avatares", () => {
    const AVATARS_TABLE = [/schema\.avatars\b/, /\b(from|into|update|join)\s+"?avatars\b/i];
    expect(AVATARS_TABLE.some((p) => p.test("select data from avatars where id = 1"))).toBe(true);
    expect(files.some((f) => f.rel === "src/server/avatars.ts" && AVATARS_TABLE.some((p) => p.test(f.text)))).toBe(true);
    const offenders = files
      .filter((f) => f.rel !== "src/server/avatars.ts" && !f.rel.startsWith("src/db/"))
      .filter((f) => AVATARS_TABLE.some((p) => p.test(f.text)))
      .map((f) => f.rel);
    expect(offenders).toEqual([]);
  });

  it("solo src/server/variants.ts toca las variantes de producto", () => {
    const VARIANTS_TABLE = [/schema\.productVariants\b/, /\bproduct_variants\b/];
    expect(files.some((f) => f.rel === "src/server/variants.ts" && VARIANTS_TABLE.some((p) => p.test(f.text)))).toBe(true);
    const offenders = files
      .filter((f) => f.rel !== "src/server/variants.ts" && !f.rel.startsWith("src/db/"))
      .filter((f) => VARIANTS_TABLE.some((p) => p.test(f.text)))
      .map((f) => f.rel);
    expect(offenders).toEqual([]);
  });

  it("dentro del conector, solo mcp.ts importa el SDK de MCP", () => {
    const offenders = files
      .filter((f) => f.rel.startsWith(HIGGSFIELD_LAYER) && f.rel !== "src/connectors/higgsfield/mcp.ts")
      .filter((f) => MCP_SDK.test(f.text))
      .map((f) => f.rel);
    expect(offenders).toEqual([]);
  });
});
