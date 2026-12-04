import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it } from "vitest";
import { ConceptPicker } from "@/components/batches/concept-picker";
import { AdaptationPicker, RegeneratePicker } from "@/components/batches/regenerate-picker";

describe("acciones de una tarjeta de producto vacía", () => {
  for (const { name, label, render } of [
    { name: "ConceptPicker", label: "Usar concepto validado", render: (disabled: boolean) => createElement(ConceptPicker, { productId: null, products: [], disabled, onPick: () => {} }) },
    { name: "HookConceptPicker", label: "Desde biblioteca de ganchos validados", render: (disabled: boolean) => createElement(ConceptPicker, { productId: 1, products: [], disabled, hookOnly: true, onPick: () => {} }) },
    { name: "RegeneratePicker", label: "Regenerar un vídeo", render: (disabled: boolean) => createElement(RegeneratePicker, { productId: null, products: [], disabled, onPick: () => {} }) },
    { name: "AdaptationPicker", label: "Adaptar a otra cuenta", render: (disabled: boolean) => createElement(AdaptationPicker, { productId: null, products: [], disabled, onPick: () => {} }) },
  ]) {
    it(`${name}: permite abrir sin producto y solo se bloquea mientras está ocupado`, () => {
      for (const disabled of [false, true]) {
        const html = renderToStaticMarkup(createElement(QueryClientProvider, { client: new QueryClient() },
          render(disabled)));
        expect(html).toContain(label);
        expect(/<button[^>]*\sdisabled=""/.test(html)).toBe(disabled);
      }
    });
  }
});
