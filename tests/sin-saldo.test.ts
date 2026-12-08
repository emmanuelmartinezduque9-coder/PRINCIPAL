import { describe, expect, it } from "vitest";
import { isCreditRejection } from "@/server/videos/generations";

// Caso real (vídeo 298, 08/12/2026): Higgsfield responde «Out of credits …» por trabajo y la app lo
// tomaba por un envío que no llegó: reintentaba sin fin en vez de pararse con la pregunta de saldo.
describe("falta de saldo en Higgsfield", () => {
  it("reconoce «Out of credits» como falta de saldo", () => {
    expect(isCreditRejection("Out of credits on ultra (annual) plan in Private workspace.")).toBe(true);
  });
  it("sigue reconociendo los textos de antes", () => {
    expect(isCreditRejection("insufficient credits")).toBe(true);
    expect(isCreditRejection("request failed (402)")).toBe(true);
  });
  it("no confunde otros errores con falta de saldo", () => {
    expect(isCreditRejection("cost params failed validation")).toBe(false);
  });
});
