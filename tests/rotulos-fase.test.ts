import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import { captionsByPhase, REFERENCE_EDIT_INSTRUCTIONS, type ReferenceCue } from "@/server/videos/edicion-referencia";

const problem: ReferenceCue = { startS: 0, source: "Das Problem… 😑⛔", text: "Das Problem… 😑⛔", es: "El problema", cta: false, phase: "problem", reason: "Presenta el problema" };
const narrative = { transitionS: 4, reason: "En 4 s aparece por primera vez la caja del producto", solutionText: "Die Lösung ✨", solutionEs: "La solución" };

describe("rótulos por fase narrativa", () => {
  it("cierra el problema en la primera caja/producto y empieza la solución escrita por el paso de textos", () => {
    const cues = captionsByPhase([problem], narrative, 12);
    expect(cues.map((c, i) => ({ text: c.text, from: c.startS, to: cues[i + 1]?.startS ?? 12 }))).toEqual([
      { text: problem.text, from: 0, to: 4 },
      { text: "Die Lösung ✨", from: 4, to: 12 },
    ]);
    expect(cues[1].reason).toBe(narrative.reason);
    expect(REFERENCE_EDIT_INSTRUCTIONS).toContain("sin promesas inventadas");
  });
  it("adapta el texto que ya cambia en la referencia y descarta posteriores problemas", () => {
    const own: ReferenceCue = { ...problem, startS: 4, text: "Jetzt leuchtet es ✨", phase: "solution" };
    const cues = captionsByPhase([problem, own, { ...problem, startS: 8 }], narrative, 12);
    expect(cues).toEqual([problem, own]);
  });
  it("un rótulo other en la frontera no sustituye la solución", () => {
    const cues = captionsByPhase([problem, { ...problem, startS: 4, phase: "other", text: "…" }], narrative, 12);
    expect(cues.map((c) => c.text)).toEqual([problem.text, narrative.solutionText]);
  });
  it("si el producto aparece en cero, solo muestra la solución", () => {
    const cues = captionsByPhase([problem], { ...narrative, transitionS: 0 }, 12);
    expect(cues).toHaveLength(1);
    expect(cues[0]).toMatchObject({ startS: 0, phase: "solution" });
  });
  it("el montador respeta la frontera sin desplazarla al siguiente corte y conserva el motivo", () => {
    const cues = captionsByPhase([problem], narrative, 12);
    const script = `import json, sys
sys.path.insert(0, 'montador')
from montar_auto import rotulos_replica
rows = json.loads(sys.argv[1])
# El corte más cercano está DESPUÉS de la aparición (4,2 s).
print(json.dumps(rotulos_replica({'duracion_s':12,'rotulos':rows}, 288, [(0,101),(150,337)], 'proporcional')))
`;
    const rows = cues.map((c) => ({ desde_s: c.startS, texto: c.text, cta: c.cta, fase: c.phase, motivo: c.reason }));
    const rendered = JSON.parse(execFileSync("python3", ["-B", "-c", script, JSON.stringify(rows)], { encoding: "utf8" }));
    expect(rendered[0].end).toBe(4);
    expect(rendered[1].start).toBe(4);
    expect(rendered[1].fase).toBe("solution");
    expect(rendered[1].motivo_fase).toBe(narrative.reason);
  });
  it("gancho y cuerpo conserva solución y textos sucesivos, sin problemas sobre el producto", () => {
    const script = `import json, sys
sys.path.insert(0, 'montador')
from montar_auto import construir_plan
from montador import text_timing, PATRON
rows = [dict(desde_s=0,texto='problem',fase='problem'),dict(desde_s=3,texto='late problem',fase='problem'),dict(desde_s=4,texto='solution',fase='solution'),dict(desde_s=6,texto='detail',fase='solution')]
spec = dict(kind='solo_gancho',videoId=1,edicionReferencia=dict(duracion_s=12,rotulos=rows,narrativa=dict(transitionS=4)))
plan, _ = construir_plan(spec, [('hook','hook.mp4'),('body','body.mp4')], '/tmp', 'font', gancho=(0,48))
print(json.dumps(text_timing(plan['texts'], [2,5],12,PATRON)))
`;
    const rendered = JSON.parse(execFileSync("python3", ["-B", "-c", script], { encoding: "utf8" }));
    expect(rendered.map((c: { text: string; start: number; end: number }) => [c.text, c.start, c.end])).toEqual([
      ["problem", 0, 2], ["solution", 2, 4], ["detail", 4, 12],
    ]);
  });
  it("no crea promesas ni rótulos para conceptos sin contraste", () => {
    expect(captionsByPhase([problem], null, 12)).toEqual([problem]);
    expect(() => captionsByPhase([problem], { ...narrative, solutionText: "" }, 12)).toThrow("Falta el rótulo");
  });
});
