import { describe, expect, it } from "vitest";
import { mergeVerdict, repairLine, reviewContext, REVIEW_INSTRUCTIONS, type Finding, type Measurements } from "@/server/videos/revisor";
import { internalRepairText, INTERNAL_NOTICE } from "@/server/videos/paradas";
import { resolveSegments, segmentAudioProblem, type NarrativeSegment } from "@/server/videos/segment-plan";
import { answersText } from "@/server/videos/brief";

const measures: Measurements = { durationS: 9.376, cuts: [2950, 4133], audio: true, silencio: false, frases: [] };
const expected = { durationS: 9.367, language: "de", speechRequired: false };

describe("el revisor ve las correcciones del dueño (vídeo 284)", () => {
  const owned = [
    { id: 1800, kind: "frame", rejectReason: "pon el puto logo de eiswerk en el puto camión" },
    { id: 1801, kind: "clip", rejectReason: "Corrección automática: revisor: el camión lleva rótulos" },
    { id: 1802, kind: "clip:1", rejectReason: "Corrección automática: del dueño: que el gancho sea más rápido" },
    { id: 1803, kind: "frame", rejectReason: "Plan de la tarjeta: falta la caja" },
    { id: 1820, kind: "frame", rejectReason: null },
  ];
  it("le pasa sus rechazos, no los del sistema", () => {
    const ctx = reviewContext({ owned, edit: {}, measures, expected, deterministic: [], notes: [] });
    expect(ctx.correcciones_del_dueno).toEqual([
      { fase: "imagen", generacion: "frame", correccion: "pon el puto logo de eiswerk en el puto camión" },
      { fase: "clip", generacion: "clip:1", correccion: "que el gancho sea más rápido" },
    ]);
  });
  it("la instrucción dice que su corrección manda y no es un fallo", () => {
    expect(REVIEW_INSTRUCTIONS).toMatch(/correcciones_del_dueno manda sobre el plan/);
    expect(REVIEW_INSTRUCTIONS).toMatch(/no es un fallo/);
  });
});

describe("el revisor mide la duración, no la deduce de la hoja (vídeos 123 y 269)", () => {
  it("le pasa la duración y los cortes medidos y el mapa del montador", () => {
    const ctx = reviewContext({ owned: [], edit: { selfCheck: { mapa: { duracionS: 9.37, planos: [{ n: 1, desdeS: 0, hastaS: 2.95 }] } } }, measures, expected, deterministic: [], notes: [] });
    expect(ctx.medido.duracionS).toBe(9.376);
    expect(ctx.medido.cortesS).toEqual([2.95, 4.133]);
    expect(ctx.medido.planosDelMontaje).toHaveLength(1);
  });
  it("un fallo de duración de la visión sin fallo medido se descarta y no cuenta como no conformidad", () => {
    const vision = { cumple: false, fallos: [{ tipo: "duracion" as const, detalle: "El último fotograma es el de 8,0 s: dura unos 8 s", segundo: 8, repararEn: "montaje" as const, correccion: "Volver a montar" }] };
    expect(mergeVerdict([], vision)).toEqual({ cumple: true, fallos: [] });
  });
  it("un fallo de duración medido se mantiene (286: 14,75 s frente a 10,7)", () => {
    const measured: Finding = { tipo: "duracion", detalle: "Dura 14.8 s; se pidieron 10.7 s", segundo: null, repararEn: "montaje", correccion: "Montar todas las tomas" };
    const out = mergeVerdict([measured], { cumple: false, fallos: [] });
    expect(out.cumple).toBe(false);
    expect(out.fallos.map((f) => f.tipo)).toEqual(["duracion"]);
  });
  it("con el audio original tal cual, la letra de la canción no es un fallo; el silencio medido sí (vídeo 517)", () => {
    const lyric: Finding = { tipo: "audio", detalle: "Frase en inglés: «Walking around»", segundo: 6.77, repararEn: "montaje", correccion: "Sustituir la pista" };
    expect(mergeVerdict([], { cumple: false, fallos: [lyric] }, { originalAudio: true })).toEqual({ cumple: true, fallos: [] });
    expect(mergeVerdict([], { cumple: false, fallos: [lyric] }).cumple).toBe(false);
    const silence: Finding = { tipo: "audio", detalle: "Falta la pista de audio", segundo: null, repararEn: "montaje", correccion: "Restaurar" };
    expect(mergeVerdict([silence], { cumple: true, fallos: [] }, { originalAudio: true }).fallos).toEqual([silence]);
    expect(REVIEW_INSTRUCTIONS).toContain("nunca propongas cambiarla");
  });
  it("los demás fallos de la visión siguen contando", () => {
    const text: Finding = { tipo: "texto_en_pantalla", detalle: "Letras dobles bajo nuestro rótulo", segundo: 1, repararEn: "clip", correccion: "Quitar el rótulo de la referencia" };
    expect(mergeVerdict([], { cumple: false, fallos: [text] })).toEqual({ cumple: false, fallos: [text] });
  });
});

describe("el revisor busca texto incrustado y letras dobles (vídeo 304)", () => {
  it("la instrucción pide marcar letras dobles o con fantasma aunque digan lo mismo que el nuestro", () => {
    expect(REVIEW_INSTRUCTIONS).toMatch(/letras dobles/);
    expect(REVIEW_INSTRUCTIONS).toMatch(/aunque digan lo mismo que el nuestro/);
    expect(REVIEW_INSTRUCTIONS).toMatch(/texto_en_pantalla/);
  });
  it("hacia el clip no copia el texto literal en la corrección (vídeo 258)", () => {
    const f: Finding = { tipo: "texto_en_pantalla", detalle: "Se lee «Zeig das NiChT einer Mädchen- Mama…» quemado", segundo: 13, repararEn: "clip", correccion: "Quitar \"Comment GIFT if you need one\" del clip" };
    const line = repairLine(f, "clip");
    expect(line).not.toContain("Zeig das");
    expect(line).not.toContain("GIFT");
    expect(line).toContain("En el segundo 13");
    expect(repairLine(f, "montaje")).toContain("Zeig das");
  });
});

describe("preguntas que no tocan", () => {
  const segment = (over: Partial<NarrativeSegment>): NarrativeSegment => ({
    id: "S1", function: "gancho con diálogo", startS: 0, endS: 3, requirementIds: [1], requirements: ["habla en alemán"], requestedModel: null,
    references: [], evidence: [], dependencies: [], visibleResult: "", verification: "", prompt: "", part: "opening",
    audio: { dialogue: [{ speaker: "mujer", silent: false, language: "de", text: "Hallo" }], ambience: "", music: "" }, ...over,
  });
  it("en desde cero con Seedance o Wan nunca se pregunta por Motion Transfer (vídeo 233)", () => {
    for (const choice of [null, "auto", "hf_mult_motion_control", "seedance_2_5", "wan3_0_prime"]) {
      const resolved = resolveSegments([segment({ requestedModel: "hf_mult_motion_control" })], { kind: "desde_cero", choice, bodySource: "generated" });
      expect(segmentAudioProblem(resolved)).toBeNull();
    }
  });
  it("una pregunta del sistema nunca se guarda como respuesta del dueño (vídeo 301)", () => {
    const text = internalRepairText("El segmento «gancho» exige diálogo y Motion Transfer no genera voz. ¿Lo hago con Seedance?");
    expect(text.startsWith(INTERNAL_NOTICE)).toBe(true);
    expect(text).not.toMatch(/[¿?]/);
    expect(text).not.toContain("Lo hago con Seedance");
    expect(text).toContain("Motion Transfer no genera voz");
    const brief = answersText([{ key: "sys:reparacion-interna", question: "Aviso interno de la aplicación (no es del dueño)", answer: text, inBrief: true }]);
    expect(brief).toContain("no es una respuesta ni una orden del dueño");
  });
  it("si el motivo era solo una pregunta se conserva el contenido sin signos", () => {
    expect(internalRepairText("¿Qué cambio concreto quieres?")).toBe(`${INTERNAL_NOTICE}Qué cambio concreto quieres. Resuélvelo sin cambiar nada de lo que pidió el dueño en la tarjeta ni en sus respuestas.`);
  });
});
