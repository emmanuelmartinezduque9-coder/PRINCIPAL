import { and, asc, desc, eq, exists, gt, ne, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb, getSetting, setSetting } from "@/db/client";
import {
  agents,
  chatRequests as requests,
  chatRequestMessages as messages,
  productVariants,
  songs,
  users,
} from "@/db/schema";
import { CLIP_MODELS } from "@/lib/clip-models";
import { requireAgent } from "./agent";
import type { AuthUser } from "./auth";
import { checkedFile, signedFile } from "./chat-files";
import { HttpError } from "./http";
import { getProductFor, productLabelsByIds } from "./products";

const signal = "chat.pedidos.visto";
const idSchema = z.int().positive();
const file = z.object({ key: z.string(), name: z.string().optional() });
const newRequest = z.object({
  productId: idSchema,
  variantId: idSchema.nullish(),
  referenceUrl: z.url({ protocol: /^https?$/ }).nullish(),
  referenceFile: file.nullish(),
  instructions: z.string().trim().min(1).max(5000),
  kind: z.enum(["desde_cero", "replicar", "adaptar"]),
  model: z.union([z.literal("decide_chat"), z.enum(CLIP_MODELS)]),
  audioMode: z.enum(["cancion", "original", "decide_chat"]),
  songId: idSchema.nullish(),
});
const chatReply = z.object({
  texto: z.string().trim().default(""),
  archivos: z.array(file).default([]),
  estado: z.enum(["en_proceso", "espera_respuesta", "entregado"]),
  atendidoHasta: idSchema,
});
function parse<T>(schema: z.ZodType<T>, input: unknown): T {
  const data = schema.safeParse(input);
  if (!data.success) throw new HttpError(400, "Revisa los datos de la petición.");
  return data.data;
}
const missing = () => new HttpError(404, "Petición no encontrada.");
const scope = (user: AuthUser) => (user.role === "dueno" ? undefined : eq(requests.createdBy, user.id));
function byId(id: number, user?: AuthUser) {
  if (!idSchema.safeParse(id).success) throw missing();
  return and(eq(requests.id, id), user && scope(user));
}

export async function requireChat(request: Request) {
  const { agentId } = await requireAgent(request);
  const [agent] = await getDb()
    .select({ role: users.role })
    .from(agents)
    .innerJoin(users, eq(users.id, agents.createdBy))
    .where(eq(agents.id, agentId));
  if (agent?.role !== "dueno") throw new HttpError(403, "Solo puede entrar el Mac del dueño.");
  // Cualquier llamada del chat cuenta como señal, también mientras trabaja en un vídeo.
  await setSetting(signal, new Date().toISOString());
}

export async function createRequest(user: AuthUser, input: unknown) {
  if (user.id === 0) throw new HttpError(400, "Inicia sesión con tu cuenta para pedir un vídeo.");
  const data = parse(newRequest, input);
  await getProductFor(user, data.productId);
  const db = getDb();
  if (!data.referenceFile && !data.referenceUrl)
    throw new HttpError(400, "Añade un enlace o un archivo de referencia.");
  if (data.variantId) {
    const [variant] = await db
      .select({ id: productVariants.id })
      .from(productVariants)
      .where(and(eq(productVariants.productId, data.productId), eq(productVariants.id, data.variantId)));
    if (!variant) throw new HttpError(400, "Elige una variante del producto.");
  }
  const songId = data.audioMode === "cancion" ? data.songId : null;
  if (
    data.audioMode === "cancion" &&
    (!songId || !(await db.select({ id: songs.id }).from(songs).where(eq(songs.id, songId))).length)
  )
    throw new HttpError(400, "Elige una canción de la biblioteca.");
  const referenceFile = data.referenceFile ? await checkedFile(data.referenceFile, user.id) : null;
  return db.transaction(async (tx) => {
    const [row] = await tx
      .insert(requests)
      .values({ ...data, referenceFile, songId, createdBy: user.id })
      .returning({ id: requests.id });
    await tx
      .insert(messages)
      .values({ requestId: row.id, author: "usuario", userId: user.id, text: data.instructions });
    return row;
  });
}

function unread(author: "chat" | "usuario") {
  const cursor = author === "usuario" ? requests.chatReadMessageId : requests.userReadMessageId;
  return exists(
    getDb()
      .select({ id: messages.id })
      .from(messages)
      .where(
        and(
          eq(messages.requestId, requests.id),
          eq(messages.author, author),
          gt(messages.id, sql`coalesce(${cursor},0)`),
        ),
      ),
  );
}
const summary = {
  id: requests.id,
  status: requests.status,
  kind: requests.kind,
  createdAt: requests.createdAt,
  productId: requests.productId,
  requester: { id: users.id, name: users.name },
};
/** Cada pedido con su producto (la tabla de productos solo se lee en su capa). */
async function withProduct<T extends { productId: number }>(rows: T[]) {
  const labels = await productLabelsByIds(rows.map((row) => row.productId));
  return rows.flatMap(({ productId, ...row }) => {
    const product = labels.get(productId);
    return product ? [{ ...row, product }] : [];
  });
}

export async function listRequests(user: AuthUser) {
  const rows = await getDb()
    .select({ ...summary, unread: sql<boolean>`${unread("chat")}` })
    .from(requests)
    .innerJoin(users, eq(users.id, requests.createdBy))
    .where(scope(user))
    .orderBy(desc(requests.updatedAt));
  const pedidos = await withProduct(rows);
  return { pedidos, chatVisto: await getSetting<string>(signal), owner: user.role === "dueno" };
}

export async function getRequest(id: number, user?: AuthUser) {
  const db = getDb();
  const found = await db
    .select({
      ...summary,
      model: requests.model,
      audioMode: requests.audioMode,
      instructions: requests.instructions,
      referenceUrl: requests.referenceUrl,
      referenceFile: requests.referenceFile,
      variant: { id: productVariants.id, name: productVariants.name },
      song: { id: songs.id, number: songs.number, title: songs.title },
      chatReadMessageId: requests.chatReadMessageId,
    })
    .from(requests)
    .innerJoin(users, eq(users.id, requests.createdBy))
    .leftJoin(productVariants, eq(productVariants.id, requests.variantId))
    .leftJoin(songs, eq(songs.id, requests.songId))
    .where(byId(id, user));
  const [row] = await withProduct(found);
  if (!row) throw missing();
  const thread = await db
    .select({
      id: messages.id,
      author: messages.author,
      fromRequester: eq(messages.userId, row.requester.id).mapWith(Boolean),
      text: messages.text,
      files: messages.files,
      createdAt: messages.createdAt,
    })
    .from(messages)
    .where(eq(messages.requestId, id))
    .orderBy(asc(messages.id));
  const result = {
    ...row,
    referenceFile: row.referenceFile ? await signedFile(row.referenceFile) : null,
    messages: await Promise.all(
      thread.map(async (m) => ({ ...m, files: await Promise.all(m.files.map(signedFile)) })),
    ),
  };
  const last = thread.findLast((m) => m.author === "chat");
  if (user?.id === row.requester.id && last) {
    await db
      .update(requests)
      .set({ userReadMessageId: last.id })
      .where(and(eq(requests.id, id), sql`coalesce(${requests.userReadMessageId},0)<${last.id}`));
  }
  return result;
}

/** Un archivo de la conversación, solo para quien puede verla. */
export async function requestFile(user: AuthUser, id: number, messageId: number, index: number) {
  const where = byId(id, user);
  if (!idSchema.safeParse(messageId).success || !Number.isInteger(index) || index < 0) throw missing();
  const [row] = await getDb()
    .select({ files: messages.files })
    .from(messages)
    .innerJoin(requests, eq(requests.id, messages.requestId))
    .where(and(where, eq(messages.id, messageId)));
  const found = row?.files[index];
  if (!found) throw missing();
  return signedFile(found);
}

export async function pendingRequests() {
  const rows = await getDb()
    .select({ id: requests.id })
    .from(requests)
    .where(and(ne(requests.status, "cancelado"), unread("usuario")))
    .orderBy(asc(requests.id));
  return Promise.all(rows.map((row) => getRequest(row.id)));
}

type Change = { user: AuthUser; body: unknown } | { user: AuthUser; cancel: true } | { chat: unknown };

// Cada cambio espera su turno. Una respuesta del chat solo cubre los mensajes que llegó a ver.
export async function changeRequest(id: number, change: Change) {
  return getDb().transaction(async (tx) => {
    const user = "user" in change ? change.user : undefined;
    const where = byId(id, user);
    const [row] = await tx.select().from(requests).where(where).for("update");
    if (!row) throw missing();
    if (row.status === "cancelado") throw new HttpError(409, "Esta petición ya está cancelada.");
    let status = row.status;
    let chatReadMessageId = row.chatReadMessageId;
    if ("cancel" in change) status = "cancelado";
    else {
      const chat = "chat" in change ? parse(chatReply, change.chat) : null;
      const reply =
        "body" in change
          ? parse(z.object({ text: z.string().trim().default(""), files: z.array(file).default([]) }), change.body)
          : null;
      const text = chat?.texto ?? reply!.text;
      const files = await Promise.all(
        (chat?.archivos ?? reply!.files).map((f) => checkedFile(f, user?.id ?? "chat")),
      );
      if (!text && !files.length && chat?.estado !== "en_proceso")
        throw new HttpError(400, "Escribe algo o añade un archivo.");
      if (chat) {
        const [seen] = await tx
          .select({ id: messages.id })
          .from(messages)
          .where(
            and(eq(messages.requestId, id), eq(messages.author, "usuario"), eq(messages.id, chat.atendidoHasta)),
          );
        if (!seen) throw new HttpError(400, "Elige un mensaje de usuario de esta petición.");
        if (chat.estado === "entregado" && !files.some((f) => f.mime.startsWith("video/")))
          throw new HttpError(400, "Añade el vídeo para entregarlo.");
        chatReadMessageId = Math.max(chatReadMessageId ?? 0, seen.id);
        status = chat.estado;
      } else if (status === "espera_respuesta" || status === "entregado") status = "en_proceso";
      if (text || files.length)
        await tx
          .insert(messages)
          .values({ requestId: id, author: chat ? "chat" : "usuario", userId: user?.id, text, files });
    }
    await tx.update(requests).set({ status, chatReadMessageId, updatedAt: new Date() }).where(where);
    return { id, status };
  });
}
