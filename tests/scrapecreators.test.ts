import { downloadMp4 } from "@/server/descarga-mp4";
import { definitivo } from "@/server/espera-instagram";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { perfilDe, reelsDe, saldo, scrapeCreatorsReady, videoDe } from "@/connectors/scrapecreators/client";

const reel = "https://www.instagram.com/reel/abc/?igsh=secreto";
const url = "https://cdn.test/video.mp4";
const portada = "https://cdn.test/portada.jpg";
const respuesta = (datos: unknown) => vi.fn<typeof fetch>(async () => Response.json(datos));

describe("ScrapeCreators", () => {
  beforeEach(() => { vi.stubEnv("SCRAPECREATORS_API_KEY", "solo-prueba"); });
  afterEach(() => { vi.unstubAllEnvs(); });

  it("sin clave no hace peticiones", async () => {
    vi.stubEnv("SCRAPECREATORS_API_KEY", "");
    expect(scrapeCreatorsReady()).toBe(false);
    const enviar = respuesta({});
    await expect(videoDe(reel, enviar)).rejects.toMatchObject({ motivo: "clave" });
    expect(enviar).not.toHaveBeenCalled();
  });

  it("primer vídeo del carrusel sin identificar al remitente", async () => {
    const edges = [{ node: {} }, { node: { video_url: url } }, { node: { video_url: portada } }];
    const enviar = respuesta({ data: { xdt_shortcode_media: { thumbnail_src: portada, edge_sidecar_to_children: { edges } } } });
    expect(await videoDe(reel, enviar)).toEqual({ url, portada });
    const [destino, opciones] = enviar.mock.calls[0];
    expect(new URL(String(destino)).searchParams.get("url")).toBe(reel.split("?")[0]);
    expect(String(destino)).toContain("include_play_count=false");
    expect(opciones?.headers).toEqual({ "x-api-key": "solo-prueba" });
  });

  it("distingue una foto de una respuesta dañada", async () => {
    await expect(videoDe(reel, respuesta({ data: { xdt_shortcode_media: { is_video: false } } }))).rejects.toMatchObject({ motivo: "no_disponible" });
    await expect(videoDe(reel, respuesta({ data: null }))).rejects.toMatchObject({ motivo: "temporal" });
  });

  it("TikTok usa la versión sin marca y admite la de reproducción", async () => {
    for (const campo of ["download_no_watermark_addr", "play_addr"]) {
      const enviar = respuesta({ aweme_detail: { video: { [campo]: { url_list: [url] }, cover: { url_list: [portada] } } } });
      expect(await videoDe("https://vm.tiktok.com/a/?share=x", enviar)).toEqual({ url, portada });
      expect(String(enviar.mock.calls[0][0])).not.toContain("share");
    }
  });

  it("Facebook conserva la identidad del vídeo", async () => {
    const enviar = respuesta({ video: { sd_url: url, thumbnail: portada } });
    expect(await videoDe("https://facebook.com/watch?v=1&fbclid=a&id=2&rdid=t&story_fbid=3&mibextid=x&share_url=y", enviar)).toEqual({ url, portada });
    expect(new URL(String(enviar.mock.calls[0][0])).searchParams.get("url")).toBe("https://facebook.com/watch?v=1&id=2&story_fbid=3");
  });

  it.each([[401, "clave"], [403, "clave"], [402, "sin_saldo"], [404, "no_disponible"], [429, "temporal"], [500, "temporal"], [503, "temporal"]] as const)("HTTP %i", async (status, motivo) => {
    const enviar = vi.fn(async () => new Response("solo-prueba", { status }));
    await expect(videoDe(reel, enviar)).rejects.toMatchObject({ motivo, message: expect.not.stringContaining("solo-prueba") });
    expect(enviar).toHaveBeenCalledTimes(status >= 500 ? 2 : 1);
  });

  it("una cuenta solo para adultos no es un fallo de la clave (hisgrace.official_)", async () => {
    const enviar = vi.fn(async () => Response.json({ success: true, age_restricted: true, error: "forbidden" }, { status: 403 }));
    const error = await reelsDe("instagram", "hisgrace.official_", enviar).catch(e => e);
    expect(error).toMatchObject({ motivo: "solo_adultos" });
    expect(definitivo(error.message)).toBe(true);
  });

  it("un reel solo para adultos se reconoce por su mensaje real (Dg5u_FRJrvc)", async () => {
    const enviar = vi.fn(async () => Response.json({ success: true, error: "forbidden", errorStatus: 403, message: "Shoot it looks like the post is age restricted :(" }, { status: 403 }));
    await expect(videoDe(reel, enviar)).rejects.toMatchObject({ motivo: "solo_adultos" });
  });

  it("reintenta una espera agotada y oculta los errores de red", async () => {
    const enviar = vi.fn<typeof fetch>()
      .mockRejectedValueOnce(new DOMException("solo-prueba", "TimeoutError"))
      .mockResolvedValueOnce(Response.json({ creditCount: 7 }));
    expect(await saldo(enviar)).toBe(7);
    expect(enviar).toHaveBeenCalledTimes(2);
    await expect(saldo(async () => { throw new Error("solo-prueba"); })).rejects.toMatchObject({
      motivo: "temporal", message: expect.not.stringContaining("solo-prueba"),
    });
  });

  it("YouTube no usa el proveedor", async () => {
    const enviar = respuesta({});
    await expect(videoDe("https://youtu.be/abc", enviar)).rejects.toMatchObject({ motivo: "no_disponible" });
    expect(enviar).not.toHaveBeenCalled();
  });

  it("una página, fechas en segundos, cifras y cabecera opcionales", async () => {
    const enviar = respuesta({ items: Array(40).fill({ media: { code: "abc", taken_at: 1, caption: null, like_count: 0 } }) });
    const reels = await reelsDe("instagram", "uno", enviar);
    expect(reels).toHaveLength(30);
    expect(reels[0]).toMatchObject({ fecha: "1970-01-01T00:00:01.000Z", megusta: 0, descripcion: null });
    expect(enviar).toHaveBeenCalledTimes(1);
    expect(await reelsDe("tiktok", "dos", respuesta({ aweme_list: [{ aweme_id: "123", statistics: { digg_count: 42 } }] }))).toMatchObject([{ megusta: 42 }]);
    expect(await perfilDe("uno", respuesta({ data: { user: { full_name: "Uno", bio_links: [null, { url: portada }] } } }))).toMatchObject({ cabecera: "Uno", enlaces: [portada] });
    expect(await saldo(respuesta({ creditCount: 0 }))).toBe(0);
  });
});

describe("descarga del MP4", () => {
  it("comprueba cada salto y corta al entrar en la red privada", async () => {
    const enviar = vi.fn(async () => Response.redirect("https://127.0.0.1/fichero"));
    await expect(downloadMp4(url, { fetch: enviar, isPrivate: async host => host === "127.0.0.1" }, 4)).rejects.toThrow("no se puede abrir");
    expect(enviar).toHaveBeenCalledTimes(1);
    await expect(downloadMp4("https://[::1]/", { fetch: enviar }, 4)).rejects.toThrow("no se puede abrir");
  });
  it("aplica el límite aunque falte el tamaño anunciado", async () => {
    const deps = { fetch: async () => new Response("12345"), isPrivate: async () => false };
    await expect(downloadMp4(url, deps, 4)).rejects.toThrow("pesa demasiado");
    expect((await downloadMp4(url, deps, 5)).length).toBe(5);
  });
});
