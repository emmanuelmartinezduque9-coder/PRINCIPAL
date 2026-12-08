import { describe, expect, it } from "vitest";
import { fitPrompt, WAN_PROMPT_LIMIT } from "@/server/videos/prompt-limit";
import { repeatedRejection } from "@/server/videos/lote";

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
