import { describe, expect, it } from "vitest";
import { imageOrders, isPeopleOrder, missingImageOrders } from "@/server/videos/ordenes-imagen";
import type { CardPlan } from "@/server/videos/card-plan";

const plan = (orders: CardPlan["orders"]): CardPlan => ({ version: 1, orders, bodySource: "reference" });

// Vídeo 122 (29/11/2026): «los 3 hombres… sean musulmanes» no llegó al prompt de la imagen (gen 491, 548 y 549).
// Vídeo 116: «busca un avatar negra», tampoco (gen 485). El plan las marcó para el desglose y el clip, no para la imagen.
describe("las órdenes de personas de la tarjeta llegan al prompt de la imagen", () => {
  const plan122 = plan([
    { id: 1, text: "Los 3 hombres de la escena son musulmanes", phases: ["desglose", "clip"], verification: "Se ve que los tres hombres son musulmanes" },
    { id: 2, text: "Que el gancho se haga con Seedance 2.5", phases: ["clip"], verification: "El gancho es de Seedance" },
    { id: 3, text: "Montar con la canción elegida", phases: ["montaje", "audio"], verification: "Suena la canción" },
  ]);
  it("añade la orden de personas que el prompt no lleva", () => {
    const block = missingImageOrders("Use image 1 ONLY for the exact opening action: three men sit at a table.", plan122);
    expect(block).toContain("Los 3 hombres de la escena son musulmanes");
    expect(block).not.toContain("Seedance");
    expect(block).not.toContain("canción");
  });
  it("una orden de la fase imagen que ya está en el prompt no se repite", () => {
    const p = plan([{ id: 1, text: "Busca un avatar negra", phases: ["imagen"], verification: "La mujer es negra" }]);
    expect(missingImageOrders("… PLAN DE LA TARJETA\n1. Busca un avatar negra\n", p)).toBe("");
    expect(missingImageOrders("A woman holds the product.", p)).toContain("Busca un avatar negra");
  });
  it("reconoce órdenes de personas y deja fuera las de modelo, sitio o montaje", () => {
    expect(isPeopleOrder("busca un avatar negra")).toBe(true);
    expect(isPeopleOrder("la embarazada sin casco, que se vea la panza")).toBe(true);
    expect(isPeopleOrder("el delantal verde")).toBe(true);
    expect(isPeopleOrder("el resto con el modelo Wan")).toBe(false);
    expect(isPeopleOrder("cambia el supermercado por Lidl")).toBe(false);
    expect(imageOrders(plan122).map((o) => o.id)).toEqual([1]);
  });
  it("sin plan no añade nada", () => {
    expect(missingImageOrders("x", undefined)).toBe("");
  });
});
