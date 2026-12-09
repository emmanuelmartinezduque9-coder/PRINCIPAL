import { describe, expect, it } from "vitest";
import { analysisStaleness, type BriefSource } from "@/server/videos/brief";
import { sameDesdeCeroCard } from "@/server/videos/desde-cero-analysis-policy";
import { retryable } from "@/server/videos/lote";
import { NEVER_ARRIVED } from "@/server/videos/generations";
import type { schema } from "@/db/client";

const card = {
  kind: "desde_cero", referenceMediaId: "ref", avatarMode: "nadie", note: null,
  adaptation: "Siete escenas", hookSeconds: 3, productNotes: null, answers: null, clipModel: "wan3_0_prime",
} satisfies BriefSource & { referenceMediaId: string };

describe("identidad durable del encargo desde cero", () => {
  it("una corrección interna no invalida un desglose hecho ni reinicia el contador", () => {
    const internal = { ...card, answers: "Pregunta: Aviso interno de la aplicación (no es del dueño)\nRespuesta: Revisa el modelo." };
    expect(sameDesdeCeroCard(card, internal)).toBe(true);
    expect(analysisStaleness(card, internal)).toBeNull();
  });
  it.each(["adaptation", "note", "productNotes", "referenceMediaId"] as const)("cambiar %s sí crea un encargo nuevo", key => {
    expect(sameDesdeCeroCard(card, { ...card, [key]: "Otro encargo" })).toBe(false);
  });
  it("una respuesta real del dueño cambia el encargo, aunque haya reparaciones internas", () => {
    const answer = "Pregunta: ¿Quién sale?\nRespuesta: Mi abuela";
    const internal = "Pregunta: Aviso interno de la aplicación (no es del dueño)\nRespuesta: Revisa el prompt.";
    expect(sameDesdeCeroCard(card, { ...card, answers: answer })).toBe(false);
    expect(sameDesdeCeroCard({ ...card, answers: answer }, { ...card, answers: `${answer}\n\n${internal}` })).toBe(true);
  });
  it("las réplicas conservan su contrato de caducidad", () => {
    const replica = { ...card, kind: "replicar" };
    expect(analysisStaleness(replica, { ...replica, answers: "Pregunta: Aviso interno de la aplicación\nRespuesta: Reescribe" })).toBe("brief");
  });
});


it("tres envíos confirmados ausentes paran solo desde cero, aunque no haya raw de error", () => {
  const rows = [1, 2, 3].map(id => ({ id, status: "not_sent", error: NEVER_ARRIVED, rejectReason: null })) as (typeof schema.generations.$inferSelect)[];
  const video = { kind: "desde_cero", ownerAnswers: [] };
  expect(retryable(rows.slice(0, 2), video)).toBe(true);
  expect(retryable(rows, video)).toBe(false);
  expect(retryable(rows, { ...video, kind: "replicar" })).toBe(true);
});
