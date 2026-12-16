import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, expect, it } from "vitest";
import { LocalStore, setObjectStoreForTests } from "@/lib/object-store";
import { checkedFile, uploadChatFile } from "@/server/chat-files";
import { GET } from "@/app/api/agente/pedidos/route";

const dir = mkdtempSync(join(tmpdir(), "archivos-pedidos-"));
setObjectStoreForTests(new LocalStore(dir, Buffer.alloc(32)));
afterAll(() => {
  setObjectStoreForTests(undefined);
  rmSync(dir, { recursive: true, force: true });
});
it("rechaza una ficha incorrecta antes de consultar las peticiones", async () => {
  expect(
    (await GET(new Request("http://localhost", { headers: { authorization: "Bearer incorrecta" } }))).status,
  ).toBe(401);
});
it("comprueba el formato, la propiedad y el tamaño en el almacén", async () => {
  const send = (body: Buffer) =>
    uploadChatFile(
      new Request("http://localhost?nombre=../foto.mp4", { method: "PUT", body: new Uint8Array(body) }),
      7,
    );
  await expect(send(Buffer.from("texto"))).rejects.toMatchObject({ status: 400 });
  const file = await send(Buffer.from("89504e470d0a1a0a", "hex"));
  expect(file.name).toBe("foto.png");
  await expect(checkedFile(file, 8)).rejects.toMatchObject({ status: 400 });
  await expect(
    checkedFile({ ...file, key: file.key.replace(/[^/]+$/, "a".repeat(36) + ".png") }, 7),
  ).rejects.toMatchObject({ status: 400 });
  const fake = { ...file, size: 77, mime: "video/mp4" };
  expect(await checkedFile(fake, 7)).toEqual(file);
});
it("corta la subida de imagen al pasar de 20 MB", async () => {
  let cancelled = false;
  const block = new Uint8Array(1024 * 1024);
  block.set([255, 216, 255]);
  const body = new ReadableStream({
    pull(controller) {
      controller.enqueue(block);
    },
    cancel() {
      cancelled = true;
    },
  });
  const init: RequestInit & { duplex: "half" } = { method: "PUT", body, duplex: "half" };
  await expect(uploadChatFile(new Request("http://localhost", init), 9)).rejects.toMatchObject({ status: 413 });
  expect(cancelled).toBe(true);
});
