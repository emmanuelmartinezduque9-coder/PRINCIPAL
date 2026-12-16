import { createReadStream, createWriteStream } from "node:fs";
import { readFile, mkdir, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { join, basename, resolve } from "node:path";
import { pipeline } from "node:stream/promises";
import { setTimeout as sleep } from "node:timers/promises";

const [command, id, ...args] = process.argv.slice(2);
let token, base;
class Failure extends Error {}
function print(value) {
  console.log(JSON.stringify(value, null, 2).replaceAll(token, "[oculto]"));
}
async function api(path = "", options = {}) {
  const response = await fetch(base + "/api/agente/pedidos" + path, {
    ...options,
    redirect: "error",
    signal: AbortSignal.timeout(options.body ? 600000 : 30000),
    headers: { ...options.headers, authorization: "Bearer " + token },
  });
  if (response.status === 401 || response.status === 403) {
    process.exitCode = 2;
    throw new Failure(
      response.status === 401 ? "Ficha inválida o caducada." : "Solo puede entrar el Mac del dueño.",
    );
  }
  if (response.status >= 500) throw new Error();
  if (!response.ok) {
    const data = await response.json().catch(() => null);
    throw new Failure(data?.error || "No se pudo completar la petición.");
  }
  return response.json();
}
async function wait() {
  let delay = 1000;
  for (;;) {
    try {
      const pending = await api();
      if (pending.length) return print(pending);
      delay = 1000;
      await sleep(20000);
    } catch (error) {
      if (error instanceof Failure) throw error;
      await sleep(delay);
      delay = Math.min(delay * 2, 120000);
    }
  }
}
async function download() {
  if (!args[0]) throw new Failure("Indica la carpeta de destino.");
  const folder = resolve(args[0]);
  const row = await api("/" + id);
  await mkdir(folder, { recursive: true });
  const files = [row.referenceFile, ...row.messages.flatMap((m) => m.files)].filter(Boolean);
  for (const [index, file] of files.entries()) {
    const safe =
      basename(file.name)
        .replace(/[^\p{L}\p{N}._-]/gu, "_")
        .slice(-150) || "archivo";
    const target = join(folder, index + 1 + "-" + safe);
    // Los enlaces firmados del almacén nunca reciben la ficha del Mac.
    const response = await fetch(new URL(file.url, base));
    if (!response.ok || !response.body) throw new Failure("No se pudo bajar " + safe);
    await pipeline(response.body, createWriteStream(target, { flags: "wx" }));
    print(target);
  }
  // Un enlace pegado (Instagram, TikTok…) es una página, no un vídeo: se dice cuál es y lo baja el chat.
  if (row.referenceUrl) print({ enlaceDeReferencia: row.referenceUrl });
}
async function reply() {
  let estado,
    atendidoHasta,
    texto = "";
  const paths = [];
  for (let i = 0; i < args.length; i += 2) {
    const value = args[i + 1];
    if (!value) throw new Failure("Falta un valor.");
    switch (args[i]) {
      case "--estado":
        estado = value;
        break;
      case "--hasta":
        atendidoHasta = Number(value);
        break;
      case "--texto-archivo":
        texto = await readFile(value, "utf8");
        break;
      case "--archivo":
        paths.push(value);
        break;
      default:
        throw new Failure("Opción desconocida.");
    }
  }
  if (
    !["en_proceso", "espera_respuesta", "entregado"].includes(estado) ||
    !Number.isSafeInteger(atendidoHasta) ||
    atendidoHasta < 1
  )
    throw new Failure("Indica el estado y el último mensaje atendido.");
  const archivos = [];
  for (const path of paths) {
    const { size } = await stat(path);
    archivos.push(
      await api("/archivo?nombre=" + encodeURIComponent(basename(path)), {
        method: "PUT",
        body: createReadStream(path),
        duplex: "half",
        headers: { "content-length": String(size) },
      }),
    );
  }
  print(
    await api("/" + id + "/mensajes", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ estado, atendidoHasta, texto, archivos }),
    }),
  );
}
async function main() {
  const env = process.env;
  const config =
    env.PRINCIPAL_URL && env.PRINCIPAL_AGENTE_TOKEN
      ? {}
      : JSON.parse(await readFile(join(homedir(), ".principal-agente.json"), "utf8"));
  token = env.PRINCIPAL_AGENTE_TOKEN || config.token;
  base = (env.PRINCIPAL_URL || config.url)?.replace(/\/+$/, "");
  if (!token || !base) throw new Failure("Configura la dirección y la ficha del Mac.");
  if (command === "esperar") return wait();
  if (!/^[1-9]\d*$/.test(id)) throw new Failure("Indica el número de petición.");
  if (command === "ver") return print(await api("/" + id));
  if (command === "bajar") return download();
  if (command === "responder") return reply();
  throw new Failure("Usa esperar, ver, bajar o responder.");
}
main().catch((error) => {
  const message =
    error instanceof Failure
      ? String(error.message)
      : "No se pudo completar la operación. Revisa la conexión, la configuración y los archivos.";
  console.error(token ? message.replaceAll(token, "[oculto]") : message);
  process.exitCode ??= 1;
});
