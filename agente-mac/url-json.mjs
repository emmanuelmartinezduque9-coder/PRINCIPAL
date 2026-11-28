import dns from "node:dns/promises";
import net from "node:net";

function privateIp(address) {
  if (address.startsWith("::ffff:")) return privateIp(address.slice(7));
  if (net.isIPv4(address)) {
    const [a, b] = address.split(".").map(Number);
    return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || a >= 224;
  }
  return /^(::|fc|fd|fe[89ab])/i.test(address);
}
/** Descarga directa desde el Mac, sin proxies, cookies ni servicios externos. */
export async function downloadShopJson(target, deps = { fetch, lookup: dns.lookup }, redirects = 3) {
  const url = new URL(target);
  if (url.protocol !== "https:" || url.username || url.password || url.port || !/\/products(?:\/[^/]+)?\.json$/.test(url.pathname)) throw new Error("URL de producto no admitida");
  const addresses = await deps.lookup(url.hostname, { all: true });
  if (!addresses.length || addresses.some(a => privateIp(a.address))) throw new Error("Dirección privada no admitida");
  const response = await deps.fetch(url, { redirect: "manual", signal: AbortSignal.timeout(20000), headers: { "user-agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/130 Safari/537.36", accept: "application/json", "accept-language": "de-DE,de;q=0.9,en;q=0.8" } });
  if (response.status >= 300 && response.status < 400 && redirects > 0 && response.headers.get("location")) return downloadShopJson(new URL(response.headers.get("location"), url).href, deps, redirects - 1);
  if (!response.ok) throw new Error(`La tienda respondió ${response.status}`);
  let size = 0;
  const chunks = [];
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > 3 * 1024 * 1024) throw new Error("JSON demasiado grande");
    chunks.push(Buffer.from(chunk));
  }
  const body = Buffer.concat(chunks).toString("utf8");
  JSON.parse(body);
  return body;
}
