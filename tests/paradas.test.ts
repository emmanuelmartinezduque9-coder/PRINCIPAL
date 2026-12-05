import fs from "node:fs";
import path from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { STOP_TYPES, stopPatch, readStop, releaseStopPatch, completedRedoPatch, classifyRecovery, stopQuestion } from "@/server/videos/paradas";
import { isOwnerQuestion } from "@/server/videos/lote";
import { resolveSegments, segmentModel, type NarrativeSegment } from "@/server/videos/segment-plan";

function files(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const full = path.join(dir, entry.name);
    return entry.name.startsWith("._") ? [] : entry.isDirectory() ? files(full) : /\.[cm]?[jt]sx?$/.test(full) ? [full] : [];
  });
}
function forbiddenWrites(source: string) {
  const ast = ts.createSourceFile("source.tsx", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const found: string[] = [];
  function visit(node: ts.Node) {
    if (ts.isPropertyAssignment(node)) {
      const name = node.name.getText(ast).replace(/["']/g, "");
      let expression = node.initializer;
      while (ts.isAsExpression(expression) || ts.isParenthesizedExpression(expression) || ts.isSatisfiesExpression(expression) || ts.isTypeAssertionExpression(expression)) expression = expression.expression;
      const value = expression.getText(ast);
      // autoStop en select/schema es una lectura o declaración, no una escritura.
      if ((name === "autoSkipped" && value === "true") || (name === "ownerRedo" && value === "null") ||
        (name === "autoStop" && !value.includes("schema.videos.autoStop") && !value.startsWith("text("))) found.push(name);
    }
    if (ts.isShorthandPropertyAssignment(node) && node.name.text === "autoStop") found.push("autoStop");
    if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
      const left = node.left.getText(ast);
      for (const name of ["autoStop", "autoSkipped", "ownerRedo"]) {
        if (new RegExp(`(?:\\.${name}|\\[["']${name}["']\\])$`).test(left) && (name === "autoStop" || node.right.getText(ast) === (name === "autoSkipped" ? "true" : "null"))) found.push(name);
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(ast);
  return found;
}
describe("puerta única de paradas", () => {
  it("no permite escrituras fuera de paradas.ts, ni siquiera limpiar paradas por otra vía", () => {
    const root = path.resolve(__dirname, "../src");
    const sources = files(root);
    expect(sources.length).toBeGreaterThan(100);
    const bad = sources.filter(file => !file.endsWith("/server/videos/paradas.ts")).flatMap(file => forbiddenWrites(fs.readFileSync(file, "utf8")).map(name => `${path.relative(root, file)}: ${name}`));
    expect(bad).toEqual([]);
  });
  it("el detector reconoce escritura, salto y cierre, pero permite lecturas", () => {
    expect(forbiddenWrites('db.update(table).set({ autoStop: null, autoSkipped: true, ownerRedo: null })')).toEqual(["autoStop", "autoSkipped", "ownerRedo"]);
    expect(forbiddenWrites('video.autoStop = "espera"')).toEqual(["autoStop"]);
    expect(forbiddenWrites('db.set({ autoSkipped: true as const })')).toEqual(["autoSkipped"]);
    expect(forbiddenWrites('video.ownerRedo = null')).toEqual(["ownerRedo"]);
    expect(forbiddenWrites('db.select({ autoStop: schema.videos.autoStop })')).toEqual([]);
  });
  it.each(STOP_TYPES)("%s siempre tiene texto y un tipo visible en Preguntas del lote", type => {
    const patch = stopPatch(type, "Una pregunta concreta");
    const stop = readStop(patch.autoStop)!;
    expect(stop).toEqual({ type, text: "Una pregunta concreta" });
    expect(isOwnerQuestion(stopQuestion(stop))).toBe(true);
    expect(stopQuestion(stop).kind).toBe("cumplimiento");
    expect(patch.autoSkipped === true).toBe(type === "salto_dueno");
  });
  it("rechaza motivos inventados, vacíos y paradas antiguas sin tipo", () => {
    expect(() => stopPatch("riesgo" as never, "Revisa el prompt")).toThrow();
    expect(() => stopPatch("saldo", " ")).toThrow();
    expect(readStop("Comprobación interna: revisa el prompt")).toBeNull();
    expect(readStop('parada:{"type":"riesgo","text":"espera"}')).toBeNull();
    expect(releaseStopPatch()).toEqual({ autoStop: null });
  });
});
describe("casos del dueño del 05/12", () => {
  it.each([
    ["Las indicaciones del vídeo cambiaron; repite el desglose.", undefined, "analysis"],
    ["Haz primero el desglose.", undefined, "analysis"],
    ["La selección y el segmento se contradicen", "SEGMENT_MODEL_CONFLICT", "model"],
    ["Texto inválido", "prompt", "analysis"],
    ["ip_detected", undefined, "rewrite_block"],
    ["Higgsfield bloqueó la imagen por su filtro", undefined, "rewrite_block"],
    ["ECONNRESET", undefined, "retry"],
  ])("%s se recupera solo", (message, code, expected) => {
    expect(classifyRecovery(message!, code)).toBe(expected);
  });
  it("desde cero guardado con Genjutsu manda Seedance", () => {
    expect(segmentModel({ kind: "desde_cero", choice: "hf_mult_motion_control", requestedModel: "seedance_2_5", part: "whole", bodySource: "generated" }).model).toBe("seedance_2_5");
  });
  it("en producción la instrucción literal de la tarjeta manda sobre el selector guardado", () => {
    const segment = { startS: 0, endS: 5, part: "whole", requestedModel: "seedance_2_5" } as NarrativeSegment;
    expect(resolveSegments([segment], { kind: "replicar", choice: "hf_mult_motion_control", bodySource: "reference" })[0].effectiveModel).toBe("seedance_2_5");
  });
  it("una espera, trabajo anterior o respuesta aún posible no cierra ownerRedo", () => {
    const pending = { afterId: 10 };
    for (const status of ["intent", "submitting", "submitted", "unknown", "not_sent"]) expect(() => completedRedoPatch(pending, { id: 11, status })).toThrow();
    expect(() => completedRedoPatch(pending, { id: 10, status: "done" })).toThrow();
    expect(() => completedRedoPatch(pending, { id: 11, status: "failed", recheckUntil: new Date(Date.now() + 60_000) })).toThrow();
    expect(pending).toEqual({ afterId: 10 });
    expect(completedRedoPatch(pending, { id: 11, status: "done" })).toEqual({ ownerRedo: null });
  });
});
