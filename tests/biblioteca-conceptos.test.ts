import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { familyOf, hash, initialFamilies, masterSections, validateCatalog, type Catalog } from "../src/server/concept-library/catalog";

const catalog = JSON.parse(fs.readFileSync("reglas/biblioteca-conceptos.json", "utf8")) as Catalog;
describe("biblioteca real: integridad documental", () => {
  it("contiene todas las familias iniciales y sus prompts completos", () => {
    expect(() => validateCatalog(catalog)).not.toThrow();
    for (const family of initialFamilies) {
      expect(catalog.versions.some((v) => v.family === family && !v.sourceAccount)).toBe(true);
    }
    const countdown = catalog.versions.find((v) => v.name === "1,2,3" && !v.sourceAccount)!;
    expect(countdown.originalPrompt).toContain("Mal sehen, wie es geworden ist.");
    expect(countdown.originalPrompt).toContain("Only after finishing the entire sentence");
    expect(countdown.originalPrompt).toContain("third identical up-and-down movement");
  });
  it("agrupa las variantes explícitas de 1,2,3, sin sustituir sus textos", () => {
    expect(familyOf("1,2,3 DISCOMAGIA (italiano)")).toBe("1,2,3");
    const variants = catalog.versions.filter((v) => v.family === "1,2,3" && !v.sourceAccount);
    expect(variants.length).toBeGreaterThanOrEqual(3);
    expect(new Set(variants.map((v) => v.promptHash)).size).toBe(variants.length);
    expect(variants.some((v) => v.originalPrompt.includes("Vediamo come è venuto."))).toBe(true);
  });
  it("no convierte trabajos, registros ni nombres aprobados en revisión de resultados", () => {
    const privateVersions = catalog.versions.filter((v) => v.sourceAccount);
    expect(privateVersions.length).toBeGreaterThan(0);
    expect(privateVersions.every((v) => v.validation.state === "pending" || v.validation.evidence.length > 0)).toBe(true);
    expect(catalog.versions.filter((v) => v.validation.state === "documented_template").every((v) => v.validation.scope === "prompt")).toBe(true);
    expect(catalog.versions.flatMap((v) => v.examples).every((e) => !e.accessible)).toBe(true);
    expect(catalog.omissions).toHaveLength(27);
  });
  it("detecta alteraciones del prompt y mantiene compatibles solo las demostraciones especializadas", () => {
    const changed = structuredClone(catalog);
    changed.versions[0].originalPrompt += "otra escena";
    expect(() => validateCatalog(changed)).toThrow("Prompt alterado");
    const disco = catalog.versions.find((v) => v.family === "DISCO NEVERA")!;
    expect(disco.compatibility).toMatchObject({ mode: "specialized", products: ["DISCOMAGIA"] });
    expect(catalog.versions.filter((v) => /^RECETA/.test(v.family)).every((v) => v.compatibility.mode === "specialized")).toBe(true);
  });
  it("preserva espacios y saltos originales, sin incluir el separador Markdown", () => {
    const input = "# Biblioteca\n## A\n\n  Literal  \n\n---\n\n## B\nTexto\n";
    expect(masterSections(input).map((s) => s.prompt)).toEqual(["\n  Literal  \n", "Texto\n"]);
    expect(hash("Texto\n")).not.toBe(hash("Texto"));
  });
});

describe("importador de fuentes sin proveedor", () => {
  it("produce el mismo catálogo al repetir, rechaza hashes alterados y no interpreta nombres como prompts", async () => {
    const { mkdtemp, mkdir, writeFile, rm } = await import("node:fs/promises");
    const { tmpdir } = await import("node:os");
    const { join } = await import("node:path");
    const { readSourceCatalog } = await import("../src/server/concept-library/import-sources");
    const root = await mkdtemp(join(tmpdir(), "biblioteca-fixture-"));
    try {
      await mkdir(join(root, "CEREBRO/prompts/conceptos/_versiones"), { recursive: true });
      await writeFile(join(root, "CEREBRO/prompts/BIBLIOTECA_PROMPTS.md"), initialFamilies.map((name) => `## ${name}\nLiteral de prueba para ${name}\n`).join("\n"));
      const filename = "a".repeat(64) + ".md";
      const target = join(root, "CEREBRO/prompts/conceptos/_versiones", filename);
      const writeMetadata = async (m: object) => writeFile(target, "```json\n" + JSON.stringify(m) + "\n```\n");
      await writeMetadata({ estado_prompt: "sin_texto_literal_en_registro", prompt: "DEJAR CAER CAFE" });
      const first = await readSourceCatalog(root);
      expect(first.omissions).toHaveLength(1);
      expect(first.versions).toHaveLength(initialFamilies.length);
      expect(await readSourceCatalog(root)).toEqual(first);
      await writeMetadata({ estado_prompt: "literal_en_registro", prompt: "Texto íntegro", prompt_sha256: "b".repeat(64) });
      await expect(readSourceCatalog(root)).rejects.toThrow("Hash incorrecto");
      await writeMetadata({ estado_prompt: "literal_en_registro", prompt_archivo: "../fuera.txt" });
      await expect(readSourceCatalog(root)).rejects.toThrow("Ruta fuera de fuentes");
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
