import { describe, expect, it } from "vitest";
import { fitPrompt, WAN_PROMPT_LIMIT } from "@/server/videos/prompt-limit";
import { MAX_BLOCKED_RETRIES, missingMedia, repeatedRejection, retryable } from "@/server/videos/lote";
import { BLOCKED, NEVER_ARRIVED } from "@/server/videos/generations";

const person = (n: number) => `Use image [${n}] only as the identity of person p${n}. Clothing fits this person's role and place in the scene (office clothes in an office, for example); never carry over a helmet or a costume from the avatar photo unless this role needs it. Keep every person's face distinct from every other person; preserve each source shot's action, location, camera and timing.`;
const plan = ["PLAN DE LA TARJETA — ÓRDENES OBLIGATORIAS (clip). Prevalecen sobre cualquier regla genérica.", ...Array.from({ length: 40 }, (_, i) => `${i + 1}. Orden número ${i + 1} de la tarjeta, que hay que cumplir en el clip entero.\nComprobar: verificación larga de la orden ${i + 1} para la revisión posterior del resultado.`)].join("\n");

describe("prompt de Wan bajo el límite (MuffelGrün vídeo 18)", () => {
  it("no toca un prompt que ya cabe", () => {
    expect(fitPrompt("corto")).toBe("corto");
  });

  it("quita el plan repetido y las frases repetidas del reparto sin perder órdenes", () => {
    const body = `OWNER CORRECTION: la caja verde.\n\n${Array.from({ length: 12 }, (_, i) => person(i + 1)).join(" ")}\n\n${plan}\n\n${"Segment s1, 0–2s: toma inicial con el producto. ".repeat(40)}\n\n${plan}\n\n${plan}`;
    const big = body + "\n\n" + "x".repeat(0);
    const padded = big.length > WAN_PROMPT_LIMIT ? big : `${big}\n\n${plan}\n\n${plan}\n\n${plan}\n\n${plan}`;
    expect(padded.length).toBeGreaterThan(WAN_PROMPT_LIMIT);
    const fitted = fitPrompt(padded);
    expect(fitted.length).toBeLessThanOrEqual(WAN_PROMPT_LIMIT);
    expect(fitted.startsWith("OWNER CORRECTION: la caja verde.")).toBe(true);
    for (let i = 1; i <= 12; i++) expect(fitted).toContain(`Use image [${i}] only as the identity of person p${i}.`);
    for (let i = 1; i <= 40; i++) expect(fitted).toContain(`${i}. Orden número ${i} de la tarjeta`);
  });

  it("como último recurso corta por el final y conserva el principio", () => {
    const text = `OWNER CORRECTION: primero.\n\n${Array.from({ length: 3000 }, (_, i) => `Frase distinta número ${i} con su contenido propio.`).join(" ")}`;
    const fitted = fitPrompt(text);
    expect(fitted.length).toBeLessThanOrEqual(WAN_PROMPT_LIMIT);
    expect(fitted.startsWith("OWNER CORRECTION: primero.")).toBe(true);
  });
});

describe("el mismo rechazo de Higgsfield no se repite sin fin", () => {
  const rejected = { status: "not_sent", error: "Higgsfield no ha aceptado la petición: 422 string_too_long" } as const;
  it("para tras tres rechazos idénticos seguidos", () => {
    expect(repeatedRejection([rejected, rejected])).toBe(false);
    expect(repeatedRejection([rejected, rejected, rejected])).toBe(true);
  });
  it("no para con rechazos distintos ni con los de saldo", () => {
    expect(repeatedRejection([rejected, { ...rejected, error: "Higgsfield no ha aceptado la petición: otro" }, rejected])).toBe(false);
    const credits = { status: "not_sent", error: "No tienes créditos suficientes" } as const;
    expect(repeatedRejection([credits, credits, credits])).toBe(false);
  });
});

// Auditoría del 08/12/2026, vídeo 123 (lote 15): 400 envíos en 3 días con «Medio de entrada no encontrado». Ese error se
// guarda como «no llegó a recibir» (NEVER_ARRIVED) con la respuesta de Higgsfield en `raw`, y nada lo frenaba.
describe("el mismo error de Higgsfield guardado como «no llegó a recibir» también se frena", () => {
  const raw = { texto: "Error: Input media not found (404)" };
  const gen = (id: number, extra: Record<string, unknown> = {}) => ({ id, status: "not_sent", error: NEVER_ARRIVED, raw, rejectReason: null, ownerOverride: false, recheckUntil: null, ...extra }) as never;
  it("tres veces con la misma respuesta: para; sin respuesta (cortes de red) o con respuestas distintas: no", () => {
    expect(repeatedRejection([gen(1), gen(2), gen(3)])).toBe(true);
    expect(repeatedRejection([gen(1, { raw: null }), gen(2, { raw: null }), gen(3, { raw: null })])).toBe(false);
    expect(repeatedRejection([gen(1), gen(2, { raw: { texto: "otro" } }), gen(3)])).toBe(false);
    expect(missingMedia(gen(3))).toBe(true);
    expect(missingMedia(gen(3, { raw: { texto: "string_too_long" } }))).toBe(false);
  });
  it("tras volver a subir los medios, la racha empieza de nuevo y el lote lo repite una vez más", () => {
    const list = [gen(1), gen(2), gen(3)];
    expect(retryable(list, { ownerAnswers: [] } as never)).toBe(false);
    expect(retryable(list, { ownerAnswers: [{ key: "sys:medios-resubidos", answer: "3", question: "", inBrief: false }] } as never)).toBe(true);
    expect(retryable([...list, gen(4), gen(5), gen(6)], { ownerAnswers: [{ key: "sys:medios-resubidos", answer: "3", question: "", inBrief: false }] } as never)).toBe(false);
  });
  it("los bloqueos del filtro tienen tope: 10 maneras distintas y después una pregunta (antes, sin fin en «Desde cero» e imágenes)", () => {
    const blocked = (id: number) => ({ id, status: "failed", error: BLOCKED, rejectReason: null, ownerOverride: false, recheckUntil: null }) as never;
    const ten = Array.from({ length: MAX_BLOCKED_RETRIES }, (_, i) => blocked(i + 1));
    expect(retryable(ten, { ownerAnswers: [] } as never)).toBe(true);
    expect(retryable([...ten, blocked(11)], { ownerAnswers: [] } as never)).toBe(false);
    // Al volver a incluir el vídeo, los bloqueos de antes ya no cuentan.
    expect(retryable([...ten, blocked(11)], { ownerAnswers: [{ key: "sys:bloqueos-desde", answer: "10", question: "", inBrief: false }] } as never)).toBe(true);
  });
});
