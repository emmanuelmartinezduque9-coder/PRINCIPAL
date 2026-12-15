import { describe, expect, it } from "vitest";
import { resolveShareLink } from "../agente-mac/lib.mjs";

const redirect = (location: string | null) => async () => new Response(null, { status: location ? 302 : 200, headers: location ? { location } : {} });

// Vídeo 59 del lote 41 (04/12/2026): «facebook.com/share/r/…» no lo abre yt-dlp.
describe("enlaces cortos de compartir de Facebook", () => {
  it("resuelve /share/r/ al reel directo y quita el rastreo", async () => {
    const url = await resolveShareLink("https://www.facebook.com/share/r/1FxJH9Hi1e/", redirect("https://www.facebook.com/reel/2192384464969795?rdid=x&share_url=y"));
    expect(url).toBe("https://www.facebook.com/reel/2192384464969795");
  });
  it("conserva ?v= de /watch", async () => {
    expect(await resolveShareLink("https://fb.watch/abc/", redirect("https://www.facebook.com/watch/?v=123&x=1"))).toBe("https://www.facebook.com/watch/?v=123");
  });
  it("no sigue saltos fuera de facebook.com ni a páginas que no son vídeo", async () => {
    expect(await resolveShareLink("https://www.facebook.com/share/r/x/", redirect("https://evil.example/reel/1"))).toBe("https://www.facebook.com/share/r/x/");
    expect(await resolveShareLink("https://www.facebook.com/share/r/x/", redirect("http://192.168.1.1/reel/1"))).toBe("https://www.facebook.com/share/r/x/");
    expect(await resolveShareLink("https://www.facebook.com/share/r/x/", redirect("https://www.facebook.com/login/"))).toBe("https://www.facebook.com/share/r/x/");
  });
  it("no toca enlaces que no son de compartir ni pide nada", async () => {
    let called = false;
    const spy = async () => { called = true; return new Response(null); };
    expect(await resolveShareLink("https://www.instagram.com/reel/DgSxlUxAqYP/", spy)).toBe("https://www.instagram.com/reel/DgSxlUxAqYP/");
    expect(await resolveShareLink("https://www.facebook.com/reel/1/", spy)).toBe("https://www.facebook.com/reel/1/");
    expect(called).toBe(false);
  });
  it("si falla la petición, deja el enlace como estaba", async () => {
    expect(await resolveShareLink("https://www.facebook.com/share/v/x/", async () => { throw new Error("red"); })).toBe("https://www.facebook.com/share/v/x/");
  });
});

// 12–13/12/2026: «instagram.com/share/…» falló 80 veces con «No suitable extractor».
describe("enlaces de compartir de Instagram", () => {
  it("resuelve /share/ al reel directo sin rastreo", async () => {
    expect(await resolveShareLink("https://www.instagram.com/share/_4Psy1AYt", redirect("https://www.instagram.com/reel/DgjNz_XOKVa/?knvt=aXV5"))).toBe("https://www.instagram.com/reel/DgjNz_XOKVa/");
    expect(await resolveShareLink("https://www.instagram.com/share/reel/abc", redirect("https://www.instagram.com/p/Xy_1/"))).toBe("https://www.instagram.com/p/Xy_1/");
  });
  it("si Instagram manda a iniciar sesión u otro sitio, deja el enlace como estaba", async () => {
    expect(await resolveShareLink("https://www.instagram.com/share/x", redirect("https://www.instagram.com/accounts/login/?next=x"))).toBe("https://www.instagram.com/share/x");
    expect(await resolveShareLink("https://www.instagram.com/share/x", redirect("https://evil.example/reel/1/"))).toBe("https://www.instagram.com/share/x");
  });
});
