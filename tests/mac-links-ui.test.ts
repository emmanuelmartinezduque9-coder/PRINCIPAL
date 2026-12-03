import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SourceZone } from "@/components/batches/new-batch";
import { MAC_KEY, useMac, type MacStatus } from "@/components/videos/use-mac";

function References() {
  const mac = useMac();
  return createElement(SourceZone, {
    big: true, disabled: false, links: mac.available, offline: !mac.online,
    onFiles: () => {}, onLinks: () => {},
  });
}

function render(status: MacStatus) {
  const client = new QueryClient({ defaultOptions: { queries: { enabled: false, retry: false } } });
  client.setQueryData(MAC_KEY, status);
  return renderToStaticMarkup(createElement(QueryClientProvider, { client }, createElement(References)));
}

describe("enlaces con Mac compartido en Nuevo lote", () => {
  it("la colaboradora recibe solo online y ve el campo habilitado", () => {
    const html = render({ online: true });
    expect(html).toContain('aria-label="Pegar enlaces"');
    expect(html.match(/<textarea[^>]*>/)?.[0]).not.toContain("disabled");
    expect(html).not.toContain("tu Mac");
  });

  it("sin Mac disponible conserva la elección de archivos", () => {
    const html = render({ online: false });
    expect(html).not.toContain('aria-label="Pegar enlaces"');
    expect(html).toContain('type="file"');
  });
});
