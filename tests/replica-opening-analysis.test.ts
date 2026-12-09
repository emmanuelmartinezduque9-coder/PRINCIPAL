import { describe, expect, it } from "vitest";
import { analysisInstructions, GENERATED_BODY } from "@/server/videos/analysis";
import { briefOf } from "@/server/videos/brief";

describe("desglose del vídeo 329: modelos por tramo", () => {
  it("conserva el gancho Seedance, el tramo Motion Transfer y el cierre independiente", () => {
    const text = analysisInstructions(briefOf({
      kind: "replicar", clipModel: "hf_mult_motion_control", avatarMode: "automatico",
      note: "quiero que el gancho y el ultimo clip lo generes con seedance para que en vez de ser una mujer embarazada sea una mujer con un niño en las manos y su pareja, y que esten en el supermercado LIDL; el resto con genjutsu motion transfer",
      adaptation: null, productNotes: null, answers: null, hookSeconds: 4,
    }));
    expect(text).toContain('part="opening" con requestedModel="seedance_2_5"');
    expect(text).toContain("replicarHastaS es el inicio exacto del cierre, no el final del gancho");
    expect(text).toContain("imagen inicial aprobada");
    expect(text).toContain("SOLO body 6,042–12,583 con Motion Transfer");
    expect(text).not.toContain("genera la réplica 0–replicarHastaS");
    expect(text).toContain("el cierre va en generatedBody");
    expect(text).toContain("Nunca rebajes una orden expresa de modelo a un riesgo");
    expect(text).toContain("UNA pregunta concreta (regla 5)");
    expect(text).not.toContain("devuelve siempre questions vacío");
    expect(GENERATED_BODY).not.toContain("Regla del dueño: UN clip por modelo y vídeo");
  });
});
