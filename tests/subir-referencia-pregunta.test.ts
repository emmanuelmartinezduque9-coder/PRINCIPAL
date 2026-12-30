import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { UploadReference } from "@/components/batches/batch-questions";
import { ReferenceUploadsProvider } from "@/components/videos/upload-provider";

it("la pregunta de la referencia deja subir el vídeo allí mismo (Emmanuel, 30/12/2026)", () => {
  const html = renderToStaticMarkup(
    createElement(QueryClientProvider, { client: new QueryClient() },
      createElement(ReferenceUploadsProvider, null, createElement(UploadReference, { videoId: 7 }))),
  );
  expect(html).toContain("Subir vídeo");
  expect(html).toContain("data-dropzone");
  expect(html).toContain("arrastra el vídeo hasta aquí");
  expect(html.match(/<input[^>]*>/)?.[0]).toMatch(/type="file".*video\/mp4/);
  expect(html.match(/<button[^>]*>/)?.[0]).not.toContain('disabled=""');
});
