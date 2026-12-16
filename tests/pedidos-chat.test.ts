import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, afterAll, expect, it } from "vitest";
import { getDb, getPool, schema } from "@/db/client";
import { LocalStore, setObjectStoreForTests } from "@/lib/object-store";
import { createAgentToken } from "@/server/agent";
import type { AuthUser } from "@/server/auth";
import { makeUser, makeProduct } from "./helpers/fixtures";
import { createRequest, getRequest, listRequests, pendingRequests, changeRequest, requestFile } from "@/server/chat-requests";
import { uploadChatFile } from "@/server/chat-files";
import { GET } from "@/app/api/agente/pedidos/route";
import { truncateAll } from "./helpers/global-setup";

const dir = mkdtempSync(join(tmpdir(), "prueba-pedidos-"));
let owner: AuthUser, user: AuthUser, other: AuthUser, productId: number;
beforeEach(async () => {
  await truncateAll();
  setObjectStoreForTests(new LocalStore(dir, Buffer.alloc(32)));
  owner = await makeUser("dueno");
  user = await makeUser("colaborador");
  other = await makeUser("colaborador");
  productId = (await makeProduct(user)).id;
});
afterAll(async () => {
  setObjectStoreForTests(undefined);
  rmSync(dir, { recursive: true, force: true });
  await getPool().end();
});
const input = () => ({
  productId,
  instructions: "Con luz natural",
  referenceUrl: "https://example.org/video",
  kind: "adaptar",
  model: "decide_chat",
  audioMode: "original",
});
function upload(owner: number | "chat", video = false) {
  return uploadChatFile(
    new Request("http://localhost/?nombre=foto.jpg", {
      method: "PUT",
      body: video ? Buffer.from("0000ftypisom") : Buffer.from("89504e470d0a1a0a", "hex"),
    }),
    owner,
  );
}
it("valida los datos y protege archivos y conversaciones", async () => {
  for (const value of [
    { instructions: " " },
    { instructions: "a".repeat(5001) },
    { variantId: 42 },
    { referenceUrl: null },
    { referenceUrl: "file:///etc" },
    { kind: "otro" },
    { model: "otro" },
    { audioMode: "cancion", songId: 123 },
    { referenceFile: await upload(other.id) },
  ]) {
    await expect(createRequest(user, { ...input(), ...value })).rejects.toMatchObject({ status: 400 });
  }
  await expect(createRequest(other, input())).rejects.toMatchObject({ status: 404 });
  const referenceFile = await upload(user.id);
  const { id } = await createRequest(user, {
    ...input(),
    referenceUrl: null,
    referenceFile: { ...referenceFile, mime: "video/mp4", size: 1 },
  });
  expect((await getRequest(id, owner)).referenceFile).toMatchObject({ mime: "image/png", size: 8 });
  expect((await listRequests(other)).pedidos).toHaveLength(0);
  await expect(getRequest(id, other)).rejects.toMatchObject({ status: 404 });
  await expect(changeRequest(id, { user: other, body: { text: "Hola" } })).rejects.toMatchObject({ status: 404 });
  await expect(changeRequest(id, { user, body: { files: [await upload(other.id)] } })).rejects.toMatchObject({
    status: 400,
  });
});
it("aprueba y entrega sin activar el motor ni perder mensajes", async () => {
  const { id } = await createRequest(user, input());
  const [first] = await pendingRequests();
  expect(JSON.stringify(first)).not.toContain(user.email);
  const hasta = first.messages[0].id;
  const chat = (estado: string, atendidoHasta: number, archivos: unknown[] = []) =>
    changeRequest(id, { chat: { estado, atendidoHasta, archivos } });
  await chat("en_proceso", hasta);
  expect(await pendingRequests()).toHaveLength(0);
  await changeRequest(id, { user, body: { text: "En vertical" } });
  await chat("espera_respuesta", hasta, [await upload("chat")]);
  const [next] = await pendingRequests();
  expect(next.messages).toHaveLength(3);
  expect(next.messages[2].files[0].url).toBeTruthy();
  await changeRequest(id, { user, body: { text: "Apruebo la imagen. Haz el vídeo." } });
  const [approved] = await pendingRequests();
  expect(approved.status).toBe("en_proceso");
  const last = approved.messages.at(-1)!.id;
  await expect(chat("entregado", last)).rejects.toMatchObject({ status: 400 });
  await chat("en_proceso", last);
  await chat("en_proceso", hasta);
  expect(await pendingRequests()).toHaveLength(0);
  await chat("entregado", last, [await upload("chat", true)]);
  expect((await listRequests(user)).pedidos[0].unread).toBe(true);
  expect((await getRequest(id, user)).status).toBe("entregado");
  expect((await listRequests(user)).pedidos[0].unread).toBe(false);
  const entrega = (await getRequest(id, user)).messages.at(-1)!;
  expect((await requestFile(user, id, entrega.id, 0)).mime).toBe("video/mp4");
  await expect(requestFile(other, id, entrega.id, 0)).rejects.toMatchObject({ status: 404 });
  await expect(requestFile(user, id, entrega.id, 9)).rejects.toMatchObject({ status: 404 });
  expect((await changeRequest(id, { user, body: { text: "Más corto" } })).status).toBe("en_proceso");
  await changeRequest(id, { user, cancel: true });
  await expect(chat("en_proceso", last)).rejects.toMatchObject({ status: 409 });
  expect(await pendingRequests()).toHaveLength(0);
  for (const table of [schema.videos, schema.generations, schema.batches])
    expect(await getDb().$count(table)).toBe(0);
});
it("solo admite la ficha del dueño", async () => {
  const call = (token: string) =>
    GET(new Request("http://localhost", { headers: { authorization: "Bearer " + token } }));
  expect((await call("incorrecta")).status).toBe(401);
  const { token } = await createAgentToken(owner, "Mac");
  expect((await call(token)).status).toBe(200);
  expect((await listRequests(user)).chatVisto).toBeTruthy();
  await getDb().update(schema.agents).set({ createdBy: user.id });
  expect((await call(token)).status).toBe(403);
});
