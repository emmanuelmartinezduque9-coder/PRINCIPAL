import { describe, expect, it } from "vitest";
import { redoProgress, redoText } from "@/lib/redo-progress";

describe("avance de una corrección del dueño", () => {
  it("sin corrección no hay aviso", () => {
    expect(redoProgress(null, [], null)).toBeNull();
  });

  it("toma 1 (el gancho): clip, calidad y montaje, paso a paso", () => {
    const redo = { kind: "clip" as const, clipIndices: [0] };
    const p1 = redoProgress(redo, [], null)!;
    expect(redoText(p1)).toBe("Corrigiendo la toma 1 · Generando el clip nuevo (1 de 3)");
    expect(redoProgress(redo, [{ kind: "clip", status: "submitted" }], null)!.step).toBe(1);
    expect(redoProgress(redo, [{ kind: "clip", status: "done" }], null)!.stepLabel).toBe("Mejorando la calidad");
    const p3 = redoProgress(redo, [{ kind: "clip", status: "done" }, { kind: "upscale", status: "done" }], "en_marcha")!;
    expect(redoText(p3)).toBe("Corrigiendo la toma 1 · Volviendo a montar el vídeo (3 de 3)");
    expect(p3.stalled).toBe(false);
  });

  it("un clip fallido o un montaje fallido se marcan como parados", () => {
    expect(redoProgress({ kind: "clip" }, [{ kind: "clip", status: "failed" }], null)!.stalled).toBe(true);
    expect(redoProgress({ kind: "clip" }, [{ kind: "clip", status: "done" }, { kind: "upscale", status: "done" }], "fallido")!.stalled).toBe(true);
  });

  it("imagen de una escena y varias tomas", () => {
    expect(redoText(redoProgress({ kind: "frame", sceneIndex: 1 }, [{ kind: "frame:1", status: "submitted" }], null)!))
      .toBe("Corrigiendo la imagen de la escena 2 · Generando la imagen nueva (2 de 2)");
    expect(redoProgress({ kind: "frame" }, [], null)!.stepLabel).toBe("Preparando las referencias");
    const many = redoProgress({ kind: "clip", clipIndices: [0, 2] }, [{ kind: "clip", status: "done" }], null)!;
    expect(many.what).toBe("las tomas 1 y 3");
    expect(many.step).toBe(1);
  });
});
