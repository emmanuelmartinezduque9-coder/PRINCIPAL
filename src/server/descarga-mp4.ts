import dns from "node:dns/promises";
import net from "node:net";
import { HttpError } from "@/server/http";

type FetchFn = (url: string, init: RequestInit) => Promise<Response>;
export interface OpcionesDescarga {
  fetch?: FetchFn;
  /** Solo en pruebas: si una dirección es de la red interna. */
  isPrivate?: (host: string) => Promise<boolean>;
}

function privateIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split(".").map(Number);
    return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || a >= 224;
  }
  const low = ip.toLowerCase();
  if (low.startsWith("::ffff:")) return true;
  return low === "::" || low === "::1" || low.startsWith("fc") || low.startsWith("fd") || /^fe[89ab]/.test(low) || low.startsWith("ff");
}

async function hostIsPrivate(host: string): Promise<boolean> {
  host = host.replace(/^\[|\]$/g, "");
  if (net.isIP(host)) return privateIp(host);
  const found = await dns.lookup(host, { all: true }).catch(() => []);
  return found.length === 0 || found.some((r) => privateIp(r.address));
}

/** Descarga el MP4 de `raw`: solo https, nunca la red interna, como mucho 3 saltos. */
export async function downloadMp4(raw: string, deps: OpcionesDescarga, limite: number): Promise<Buffer> {
  const TOO_BIG = `El vídeo pesa demasiado (máximo ${limite / 1024 / 1024} MB).`;
  const fetchFn = deps.fetch ?? ((url, init) => fetch(url, init));
  const isPrivate = deps.isPrivate ?? hostIsPrivate;
  let current = raw;
  for (let hop = 0; hop < 4; hop++) {
    let url: URL;
    try { url = new URL(current); } catch { throw new HttpError(400, "El enlace del MP4 no es válido."); }
    if (url.protocol !== "https:" || url.username || url.password) throw new HttpError(400, "El enlace del MP4 tiene que ser https.");
    if (await isPrivate(url.hostname)) throw new HttpError(400, "Ese enlace no se puede abrir.");
    const response = await fetchFn(url.href, { redirect: "manual", signal: AbortSignal.timeout(120_000) });
    if (response.status >= 300 && response.status < 400) {
      await response.body?.cancel();
      const location = response.headers.get("location");
      if (!location) break;
      current = new URL(location, url.href).href;
      continue;
    }
    if (!response.ok || !response.body) throw new HttpError(400, `No se pudo descargar el MP4 (HTTP ${response.status}).`);
    if (Number(response.headers.get("content-length") ?? 0) > limite) {
      await response.body.cancel();
      throw new HttpError(400, TOO_BIG);
    }
    const reader = response.body.getReader();
    const parts: Uint8Array[] = [];
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > limite) {
        await reader.cancel().catch(() => {});
        throw new HttpError(400, TOO_BIG);
      }
      parts.push(value);
    }
    return Buffer.concat(parts);
  }
  throw new HttpError(400, "El enlace del MP4 redirige demasiadas veces.");
}

