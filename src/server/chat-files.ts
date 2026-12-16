import { randomUUID } from "node:crypto";
import { mkdtemp, open, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ChatFile } from "@/db/schema";
import { getObjectStore } from "@/lib/object-store";
import { HttpError } from "./http";

const formats = new Map(
  Object.entries({
    jpg: "image/jpeg",
    png: "image/png",
    webp: "image/webp",
    mp4: "video/mp4",
    mov: "video/quicktime",
    webm: "video/webm",
  }),
);
const limit = (mime: string) => (mime.startsWith("video/") ? 300 : 20) * 1024 * 1024;
const invalid = () => new HttpError(400, "Elige un vídeo MP4, MOV o WebM, o una imagen JPG, PNG o WebP.");

function store() {
  const value = getObjectStore();
  if (!value) throw new HttpError(503, "No se pueden guardar archivos ahora.");
  return value;
}

// La extensión de la clave la decide el servidor según el contenido.
function extension(b: Buffer) {
  const tag = b.toString("latin1", 4, 8);
  if (b.subarray(0, 3).toString("hex") === "ffd8ff") return "jpg";
  if (b.subarray(0, 8).toString("hex") === "89504e470d0a1a0a") return "png";
  if (b.toString("latin1", 0, 4) === "RIFF" && b.toString("latin1", 8, 12) === "WEBP") return "webp";
  if (b.subarray(0, 4).toString("hex") === "1a45dfa3" && b.includes("webm")) return "webm";
  if (tag === "ftyp") {
    const brand = b.toString("latin1", 8, 12);
    if (brand === "qt  ") return "mov";
    if (/^(isom|iso[2-9]|mp4[12]|avc1|M4V |dash|MSNV)$/.test(brand)) return "mp4";
  }
  throw invalid();
}

function nameOf(name: string, ext: string) {
  const stem = name
    .split(/[\\/]/)
    .pop()
    ?.replace(/\.[^.]*$/, "")
    .replace(/[^\p{L}\p{N} _-]/gu, "")
    .slice(0, 120)
    .trim();
  return (stem || "archivo") + "." + ext;
}

export async function uploadChatFile(request: Request, owner: number | "chat") {
  if (!request.body) throw invalid();
  const dir = await mkdtemp(join(tmpdir(), "pedido-"));
  const path = join(dir, "archivo");
  try {
    const handle = await open(path, "wx");
    let size = 0,
      prefix = Buffer.alloc(0),
      ext = "";
    const reader = request.body.getReader();
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.length;
        if (!ext) {
          prefix = Buffer.concat([prefix, value.subarray(0, 256 - prefix.length)]);
          if (prefix.length === 256) ext = extension(prefix);
        }
        if (size > limit(formats.get(ext) ?? ""))
          throw new HttpError(413, "El máximo es de 20 MB por imagen y 300 MB por vídeo.");
        await handle.writeFile(value);
      }
    } catch (error) {
      await reader.cancel().catch(() => {});
      throw error;
    } finally {
      await handle.close();
    }
    ext ||= extension(prefix);
    const mime = formats.get(ext)!;
    const key = `pedidos/${owner}/${randomUUID()}.${ext}`;
    const name = nameOf(new URL(request.url).searchParams.get("nombre") ?? "", ext);
    await store().putFile(key, path, { contentType: mime });
    return { key, name, mime, size };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

export async function checkedFile(
  input: { key: string; name?: string },
  owner: number | "chat",
): Promise<ChatFile> {
  const { key } = input;
  const prefix = `pedidos/${owner}/`;
  const ext = /^[a-f0-9-]{36}\.([a-z0-9]+)$/.exec(key.slice(prefix.length))?.[1];
  const mime = ext && formats.get(ext);
  if (!key.startsWith(prefix) || !ext || !mime) throw invalid();
  const size = await store().head(key);
  if (!size || size > limit(mime)) throw invalid();
  return { key, name: nameOf(input.name ?? "", ext), mime, size };
}

export async function signedFile(file: ChatFile) {
  const [url, download] = await Promise.all([
    store().signedUrl(file.key),
    store().signedUrl(file.key, { downloadName: file.name }),
  ]);
  return { name: file.name, size: file.size, mime: file.mime, url, download };
}
