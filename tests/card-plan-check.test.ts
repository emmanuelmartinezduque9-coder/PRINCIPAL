import { describe, expect, it } from "vitest";
import { cardRepairDecision, validateCardCheck } from "@/server/videos/card-plan-check";
import { cardRejectionReason } from "@/server/videos/card-plan-recovery";
import { SYSTEM_REJECT_PREFIX } from "@/server/videos/generations";
import type { CardPlan } from "@/server/videos/card-plan";

const plan: CardPlan = { version: 1, bodySource: "generated", orders: [
  { id: 1, text: "Gancho Mercedes", phases: ["imagen", "clip"], verification: "Mercedes visible en el gancho" },
  { id: 2, text: "Tres paisajes: amarillo, azul, rojo", phases: ["clip", "montaje"], verification: "Tres clips con los colores en ese orden" },
] };
const checked = { orders: [
  { id: 1, fulfilled: true, evidence: "Mercedes visible al inicio", repairPhase: "imagen" },
  { id: 2, fulfilled: false, evidence: "Se ven 20 clips de biblioteca en vez de los tres paisajes", repairPhase: "clip" },
] };

describe("comprobación final de cada orden de la tarjeta", () => {
  it("rechaza un montaje incorrecto y rehace únicamente la fase afectada", () => {
    const check = validateCardCheck(plan, checked);
    expect(cardRepairDecision(check, 0, 2)).toEqual({ kind: "repair", phase: "clip", reason: "#2: Se ven 20 clips de biblioteca en vez de los tres paisajes" });
  });
  it("no convierte ids omitidos o duplicados en cumplimiento", () => {
    expect(() => validateCardCheck(plan, { orders: checked.orders.slice(0, 1) })).toThrow();
    expect(() => validateCardCheck(plan, { orders: [checked.orders[0], checked.orders[0]] })).toThrow();
    expect(() => validateCardCheck(plan, { orders: [checked.orders[0], { ...checked.orders[1], id: 40 }] })).toThrow();
  });
  it("no permite reparar una fase ajena a la orden", () => {
    expect(() => validateCardCheck(plan, { orders: [checked.orders[0], { ...checked.orders[1], repairPhase: "audio" }] })).toThrow();
  });
  it("agotadas las rondas hace una sola pregunta concreta y no aprueba", () => {
    const decision = cardRepairDecision(validateCardCheck(plan, checked), 2, 2);
    expect(decision.kind).toBe("question");
    if (decision.kind === "question") expect(decision.question).toContain("orden #2");
  });
  it("solo entrega cuando todas las órdenes tienen evidencia de cumplimiento", () => {
    expect(cardRepairDecision(validateCardCheck(plan, { orders: checked.orders.map((order) => ({ ...order, fulfilled: true })) }), 2, 2)).toEqual({ kind: "pass" });
  });
  it("las regeneraciones por incumplimiento gastan sus rondas, sin excepción manual ni rechazo gratuito", () => {
    expect(cardRejectionReason("El rojo no aparece\nen el último plano")).not.toMatch(/[\r\n]/);
    expect(cardRejectionReason("El rojo no aparece").startsWith(SYSTEM_REJECT_PREFIX)).toBe(false);
  });
});
