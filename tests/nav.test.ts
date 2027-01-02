import { describe, expect, it } from "vitest";
import { navFor } from "@/components/shell/app-shell";

const labels = (role: Parameters<typeof navFor>[0]) => navFor(role).map((item) => item.label);

describe("menú lateral según el papel", () => {
  it("el dueño ve Productos, Lotes, Pedir un vídeo, Conceptos virales, Biblioteca, Móviles, Canciones, Avatares, Mejoras, Comprobación, Cerebro, Gasto, Gastos Higgsfield, Reglas, Personas y Ajustes, en ese orden", () => {
    expect(labels("dueno")).toEqual(["Productos", "Lotes", "Conceptos", "Pilares", "Pedir un vídeo", "Conceptos virales", "Biblioteca", "Móviles", "Canciones", "Avatares", "Mejoras", "Comprobación", "Cerebro", "Gasto", "Gastos Higgsfield", "Reglas", "Personas", "Ajustes"]);
  });

  it("el colaborador ve Productos, Lotes, Pedir un vídeo, Conceptos virales, Biblioteca (sus clips de Higgsfield), Móviles, Canciones y Avatares (comunes), Mejoras (sus reportes), Comprobación, Cerebro, Reglas y Ajustes (su propia conexión)", () => {
    expect(labels("colaborador")).toEqual(["Productos", "Lotes", "Conceptos", "Pilares", "Pedir un vídeo", "Conceptos virales", "Biblioteca", "Móviles", "Canciones", "Avatares", "Mejoras", "Comprobación", "Cerebro", "Reglas", "Ajustes"]);
  });

  it("mientras no se sabe quién es, solo se ofrece lo que es de todos", () => {
    expect(labels(undefined)).toEqual(["Productos", "Lotes", "Conceptos", "Pilares", "Pedir un vídeo", "Conceptos virales", "Biblioteca", "Móviles", "Canciones", "Avatares", "Mejoras", "Comprobación", "Cerebro", "Reglas", "Ajustes"]);
  });
});
