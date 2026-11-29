import { afterEach, expect, it, vi } from "vitest";
import dns from "node:dns/promises";
import { fetchPublic } from "@/server/product-intake";
import { UrlDownloadPending } from "@/server/url-download";

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.useRealTimers(); });
it("429 en la nube: reintenta y pide exactamente el mismo JSON al Mac", async () => {
  vi.useFakeTimers();
  vi.spyOn(dns, "lookup").mockResolvedValue([{ address: "8.8.8.8", family: 4 }] as never);
  const cloud = vi.fn().mockResolvedValue(new Response(null, { status: 429 }));
  vi.stubGlobal("fetch", cloud);
  const bytes = Buffer.from('{"product":{"images":[{"src":"https://cdn.shopify.com/a.png"}]}}');
  const mac = vi.fn().mockResolvedValue(bytes);
  const url = "https://tienda.example/products/a.json";
  const pending = fetchPublic(url, 3000000, { ownerId: 12, downloadJsonFromMac: mac });
  await vi.runAllTimersAsync();
  expect(await pending).toEqual({ bytes, type: "application/json" });
  expect(cloud).toHaveBeenCalledTimes(3);
  expect(mac).toHaveBeenCalledExactlyOnceWith(url, 12);
});
it("403 con Mac pendiente: conserva la espera en lugar de perder las fotos", async () => {
  vi.useFakeTimers();
  vi.spyOn(dns, "lookup").mockResolvedValue([{ address: "8.8.8.8", family: 4 }] as never);
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { status: 403 })));
  const pending = expect(fetchPublic("https://tienda.example/products/a.json", 3000000, { ownerId: 12, downloadJsonFromMac: async () => { throw new UrlDownloadPending(); } })).rejects.toBeInstanceOf(UrlDownloadPending);
  await vi.runAllTimersAsync();
  await pending;
});
