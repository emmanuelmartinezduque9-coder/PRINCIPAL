type Fallo = "sin_saldo" | "clave" | "no_disponible" | "temporal" | "solo_adultos";
export const SOLO_ADULTOS = "Instagram lo marca como solo para adultos y no deja leerlo: sube el vídeo como archivo.";
export class ErrorScrapeCreators extends Error {
  constructor(readonly motivo: Fallo) {
    super({ clave: "La clave de ScrapeCreators no es válida.", sin_saldo: "ScrapeCreators se ha quedado sin saldo.", no_disponible: "Enlace no disponible", solo_adultos: SOLO_ADULTOS, temporal: "ScrapeCreators no responde. Inténtalo más tarde." }[motivo]);
  }
}

export const scrapeCreatorsReady = () => !!process.env.SCRAPECREATORS_API_KEY?.trim();
export function redDe(url: string) {
  if (!URL.canParse(url)) return null;
  const host = new URL(url).hostname;
  if (/(^|\.)instagram\.com$/.test(host)) return "instagram";
  if (/(^|\.)tiktok\.com$/.test(host)) return "tiktok";
  if (/(^|\.)(facebook\.com|fb\.watch)$/.test(host)) return "facebook";
  return null;
}
export function enlaceLimpio(url: string) {
  const u = new URL(url);
  const red = redDe(url);
  if (!red) return url;
  u.hash = "";
  if (red === "facebook") {
    for (const nombre of ["fbclid", "mibextid", "rdid", "share_url"]) u.searchParams.delete(nombre);
  } else u.search = "";
  return u.href;
}

type Objeto = Record<string, unknown>;
const objeto = (x: unknown): Objeto | null => x && typeof x === "object" && !Array.isArray(x) ? x as Objeto : null;
const lista = (x: unknown): unknown[] => Array.isArray(x) ? x : [];
const texto = (x: unknown) => typeof x === "string" ? x : null;
const numero = (x: unknown) => typeof x === "number" && Number.isSafeInteger(x) && x >= 0 ? x : null;
function enlace(x: unknown) {
  if (typeof x !== "string" || !URL.canParse(x)) return null;
  const u = new URL(x);
  return u.protocol === "https:" && !u.username && !u.password ? u.href : null;
}
const primero = (x: unknown) => enlace(lista(objeto(x)?.url_list)[0]);
function inesperado(): never { throw new ErrorScrapeCreators("temporal"); }

async function pedir(ruta: string, params: Record<string, string>, enviar: typeof fetch): Promise<Objeto> {
  const clave = process.env.SCRAPECREATORS_API_KEY?.trim();
  if (!clave) throw new ErrorScrapeCreators("clave");
  const url = new URL(ruta, "https://api.scrapecreators.com");
  url.search = new URLSearchParams(params).toString();
  for (let intento = 0; ; intento++) {
    const signal = AbortSignal.timeout(45_000);
    try {
      const res = await enviar(url.href, { method: "GET", headers: { "x-api-key": clave }, signal, redirect: "error", cache: "no-store" });
      if (!intento && [500, 503].includes(res.status)) {
        await res.body?.cancel().catch(() => {});
        continue;
      }
      // Un 403 también llega con la clave bien puesta: la cuenta o el reel es solo para adultos. En los reels solo lo dice `message` (18/12/2026).
      if (res.status === 403) {
        const aviso = objeto(await res.clone().json().catch(() => null));
        if (aviso?.age_restricted === true || /age.restricted/i.test(String(aviso?.message ?? ""))) throw new ErrorScrapeCreators("solo_adultos");
      }
      if (!res.ok) throw new ErrorScrapeCreators(res.status === 402 ? "sin_saldo" : [401, 403].includes(res.status) ? "clave" : res.status === 404 ? "no_disponible" : "temporal");
      const datos = objeto(await res.json());
      if (!datos || datos.success === false) inesperado();
      return datos;
    } catch (error) {
      if (error instanceof ErrorScrapeCreators) throw error;
      if (!intento && (signal.aborted || (error instanceof Error && ["TimeoutError", "AbortError"].includes(error.name)))) continue;
      inesperado();
    }
  }
}

export async function videoDe(original: string, enviar = fetch) {
  const red = redDe(original);
  if (!red) throw new ErrorScrapeCreators("no_disponible");
  const url = enlaceLimpio(original);
  if (red === "instagram") {
    const datos = await pedir("/v1/instagram/post", { url, include_play_count: "false" }, enviar);
    const medio = objeto(objeto(datos.data)?.xdt_shortcode_media) ?? inesperado();
    const hijos = lista(objeto(medio.edge_sidecar_to_children)?.edges).map(x => objeto(objeto(x)?.node));
    for (const nodo of [medio, ...hijos]) {
      const video = enlace(nodo?.video_url);
      if (video) return { url: video, portada: enlace(nodo?.thumbnail_src) ?? enlace(nodo?.display_url) ?? enlace(medio.thumbnail_src) ?? enlace(medio.display_url) };
    }
    if (medio.is_video === true || medio.video_url != null) inesperado();
    throw new ErrorScrapeCreators("no_disponible");
  }
  if (red === "tiktok") {
    const datos = await pedir("/v2/tiktok/video", { url }, enviar);
    const video = objeto(objeto(datos.aweme_detail)?.video) ?? inesperado();
    return { url: primero(video.download_no_watermark_addr) ?? primero(video.play_addr) ?? inesperado(), portada: primero(video.cover) };
  }
  const datos = await pedir("/v1/facebook/post", { url }, enviar);
  const video = objeto(datos.video) ?? inesperado();
  return { url: enlace(video.hd_url) ?? enlace(video.sd_url) ?? inesperado(), portada: enlace(video.thumbnail) };
}

export async function reelsDe(red: "instagram" | "tiktok", usuario: string, enviar = fetch) {
  const ig = red === "instagram";
  const datos = await pedir(ig ? "/v1/instagram/user/reels" : "/v3/tiktok/profile/videos", { handle: usuario }, enviar);
  const items = ig ? datos.items : datos.aweme_list;
  if (!Array.isArray(items)) inesperado();
  const reels = lista(items).slice(0, 30).flatMap(item => {
    const medio = objeto(ig ? objeto(item)?.media : item);
    if (!medio) return [];
    const id = texto(ig ? medio.code : medio.aweme_id);
    if (!id || !(ig ? /^[\w-]+$/ : /^\d+$/).test(id)) return [];
    const cifras = ig ? medio : objeto(medio.statistics);
    const segundos = numero(ig ? medio.taken_at : medio.create_time);
    const descripcion = texto(ig ? objeto(medio.caption)?.text ?? medio.caption : medio.desc);
    return [{
      url: ig ? `https://www.instagram.com/reel/${id}/` : `https://www.tiktok.com/@${usuario}/video/${id}`,
      fecha: segundos && segundos < 8640000000000 ? new Date(segundos * 1000).toISOString() : null,
      texto: descripcion, descripcion, vistas: numero(cifras?.play_count), comentarios: numero(cifras?.comment_count),
      megusta: numero(ig ? cifras?.like_count : cifras?.digg_count),
      miniatura: ig ? enlace(objeto(lista(objeto(medio.image_versions2)?.candidates)[0])?.url) : primero(objeto(medio.video)?.cover),
    }];
  });
  if (items.length && !reels.length) inesperado();
  return reels;
}

export async function perfilDe(usuario: string, enviar = fetch) {
  const datos = await pedir("/v1/instagram/profile", { handle: usuario }, enviar);
  const perfil = objeto(objeto(datos.data)?.user) ?? inesperado();
  const seguidores = numero(objeto(perfil.edge_followed_by)?.count);
  const enlaces = [perfil.external_url, ...lista(perfil.bio_links).map(x => objeto(x)?.url)].map(enlace).filter(x => x !== null);
  return {
    cabecera: [texto(perfil.full_name), seguidores === null ? null : `${seguidores} seguidores`].filter(Boolean).join(" · "),
    descripcion: texto(perfil.biography), enlaces: [...new Set(enlaces)],
  };
}

export async function saldo(enviar = fetch) {
  return numero((await pedir("/v1/account/credit-balance", {}, enviar)).creditCount) ?? inesperado();
}
