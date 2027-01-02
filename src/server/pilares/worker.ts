import { correctSpelling } from "@/server/videos/ortografia-rotulos";
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { and, eq, isNotNull, lt, or } from "drizzle-orm";
import { getDb, schema } from "@/db/client";
import { getActiveUser, type AuthUser } from "@/server/auth";
import { HttpError } from "@/server/http";
import { probeVideo } from "@/server/media/ffmpeg";
import { almacen } from "@/server/panel/muro";
import { copyBatchVideo, createBatch, getBatchFor } from "@/server/videos/batches";
import { sendBatch } from "@/server/videos/lote";
import { gancho } from "./enlace";
import { audioChat, montar, rotulos } from "./montar";
import { cancion, origen, type Ficha, type Pilar } from ".";

const { pilares: p, videos: v, panelVideos: h } = schema;
const actual = (f: Pilar) => and(eq(p.id, f.id), eq(p.intento, f.intento), isNotNull(p.clave));

async function reservar() {
  return getDb().transaction(async tx => {
    const [fila] = await tx.select().from(p).where(and(isNotNull(p.clave),
      or(eq(p.estado, "en_cola"), lt(p.actualizado, new Date(Date.now() - 300000)))))
      .orderBy(p.id).limit(1).for("update", { skipLocked: true });
    if (!fila) return;
    const [f] = await tx.update(p).set({ intento: fila.intento + 1, actualizado: new Date(),
      estado: fila.pedido.enlace ? "leyendo" : "montando" }).where(eq(p.id, fila.id)).returning();
    return f;
  });
}

async function sitio(user: AuthUser, f: Pilar, video: typeof v.$inferSelect, spec: Ficha) {
  const db = getDb();
  const loteId = f.loteId ?? await db.transaction(async tx => {
    const [lock] = await tx.select().from(p).where(actual(f)).for("update");
    if (!lock) throw new Error("Reserva vencida");
    const lote = await createBatch(user, `Pilar ${f.id} · ${f.cuenta}`.slice(0, 90), { dubDialogue: video.dubDialogue ?? false }, tx);
    const orden = "Mismo vídeo, mismas acciones, mismo texto y misma canción; cambia solo el sitio: " + f.pedido.sitio;
    const copia = await copyBatchVideo(tx, user, lote.id, { ...video, environmentPhotoId: null, ownerAnswers: video.ownerAnswers.filter((answer) => !answer.key.startsWith("sys:entorno:")) }, video.variantId, null);
    await tx.update(v).set({ note: orden, adaptation: orden, skipAutoAnalysis: false, imagePrompt: null, videoPrompt: null,
      editMainText: spec.texts.main, editCtaText: spec.texts.cta, songId: spec.song?.id ?? null,
      audioMode: spec.song ? "cancion" : spec.noSong ? "sin_cancion" : "original" }).where(eq(v.id, copia.id));
    await tx.update(p).set({ loteId: lote.id }).where(actual(f));
    return lote.id;
  });
  if ((await getBatchFor(user, loteId)).status === "borrador") await sendBatch(user, loteId);
  await db.update(p).set({ estado: "en_lote", clave: null }).where(actual(f));
}

async function ejecutar(f: Pilar, dir: string, parar: () => boolean) {
  const user = await getActiveUser(f.usuario);
  if (!user) throw new HttpError(403, "La cuenta ya no está activa.");
  const db = getDb();
  const q = f.pedido;
  const x = await origen(user, q);
  const spec = x.spec;
  const [video] = spec ? await db.select().from(v).where(eq(v.id, spec.origenId ?? x.id)) : [];
  if (spec && (!video || video.productId !== x.productoId)) throw new HttpError(404, "Ya no está el vídeo de origen.");
  if (q.tipo === "sitio") return sitio(user, f, video, spec!);
  const song = q.cancionId ? await cancion(q.cancionId) : spec?.song;
  let texto = q.texto;
  if (q.enlace) {
    texto = await gancho(q.enlace, dir, user.id, video.productId, spec!.product.language);
    await db.update(p).set({ estado: "montando", detalle: texto }).where(actual(f));
  }
  // El texto dictado por voz se escribe bien en el idioma del anuncio, como en los montajes.
  if (spec && q.texto && texto) {
    const dictado = texto;
    texto = await correctSpelling([dictado], { product: { ...spec.product, id: video.productId }, userId: user.id, stepKey: `pilar:${f.id}:${f.intento}`, dictado, referencia: [spec.texts.main] })
      .then(([fixed]) => fixed, (error) => { console.warn(`[pilares] ${f.id}: no se pudo corregir el texto`, error); return dictado; });
    if (texto !== dictado) await db.update(p).set({ detalle: texto }).where(actual(f));
  }
  if (spec) {
    spec.origenId = video.id;
    if (texto !== undefined) {
      if (texto.length > schema.MAX_EDIT_TEXT) throw new HttpError(400, "El rótulo supera los 200 caracteres.");
      spec.texts.main = texto;
      spec.textOrigins = { main: "manual", cta: spec.textOrigins?.cta ?? "manual" };
    } else {
      Object.assign(spec, { song, noSong: false, referenceAudio: null, originalReplica: false, dubDialogue: false });
      delete spec.lyrics;
    }
    spec.rotulosFijos = rotulos(x, spec, texto !== undefined, video.editOverride?.rotulos);
    spec.approvedCues = spec.rotulosFijos.map(r => ({ startS: r.desde_s, text: r.texto, cta: r.cta }));
    delete spec.cardPlan;
    spec.editReferenceUrl = null;
  }
  const file = spec ? await montar(x, spec, dir, texto !== undefined) : await audioChat(x, song!, dir);
  const { durationMs } = await probeVideo(file);
  const { size } = await fs.stat(file);
  const key = `pilares/${f.id}/${f.intento}.mp4`;
  if (parar()) throw new Error("Parada");
  await almacen().putFile(key, file, { contentType: "video/mp4" });
  const titulo = `${x.titulo} · Pilar ${f.id}`;
  const huella = spec ? "" : createHash("sha256").update(await fs.readFile(file)).digest("hex");
  await db.transaction(async tx => {
    const [lock] = await tx.select().from(p).where(actual(f)).for("update");
    if (!lock) return;
    let elemento;
    if (spec) {
      // Sin lote, aprobaciones, referencias ni revisión pendiente: ningún barrido lo vuelve a producir.
      const [copy] = await tx.insert(v).values({ title: titulo, createdBy: user.id, productId: video.productId,
        kind: video.kind, variantId: video.variantId, targetCountry: video.targetCountry, autoSince: null, skipAutoAnalysis: true,
        editMainText: spec.texts.main, editCtaText: spec.texts.cta, editStatus: "hecho",
        songId: song?.id ?? null, audioMode: song ? "cancion" : spec.noSong ? "sin_cancion" : "original" }).returning();
      const [run] = await tx.insert(schema.editRuns).values({ videoId: copy.id, requestedBy: user.id, status: "done",
        finishedAt: new Date(), spec: { ...spec, videoId: copy.id, title: titulo } }).returning();
      await tx.update(v).set({ editRunId: run.id }).where(eq(v.id, copy.id));
      await tx.insert(schema.edits).values({ videoId: copy.id, version: 1, taskId: run.id, storageKey: key, durationMs, size });
      elemento = "app-" + copy.id;
    } else {
      const [chat] = await tx.select().from(h).where(and(eq(h.id, x.id), eq(h.version, x.version)));
      if (!chat) throw new HttpError(409, "El vídeo cambió durante el montaje.");
      const [copy] = await tx.insert(h).values({ ...chat, id: undefined, slug: "pilar-" + f.id, titulo, version: 1,
        createdBy: user.id, createdAt: new Date(), updatedAt: new Date(), videoKey: key, huella, tamano: size, duracionMs: durationMs }).returning();
      elemento = "chat-" + copy.id;
    }
    await tx.update(p).set({ estado: "hecho", elemento, version: 1, clave: null }).where(actual(f));
  });
}

export async function procesar(parar = () => false) {
  const f = await reservar();
  if (!f) return;
  const actualizar = (set: Partial<Pilar>) => getDb().update(p).set(set).where(actual(f));
  const timer = setInterval(() => void actualizar({ actualizado: new Date() }).catch(console.error), 30000);
  let dir;
  try {
    if (f.intento > 3) throw new HttpError(409, "El montaje se interrumpió varias veces. Vuelve a intentarlo.");
    dir = await fs.mkdtemp(path.join(os.tmpdir(), "pilar-"));
    await ejecutar(f, dir, parar);
  } catch (e) {
    const error = e instanceof HttpError ? e.message : f.pedido.enlace ? "No se pudo leer o montar el gancho del enlace." : "No se pudo completar la copia. Vuelve a intentarlo.";
    await actualizar(parar() ? { estado: "en_cola", intento: f.intento - 1 } : { estado: "fallido", error, clave: null });
  } finally {
    clearInterval(timer);
    if (dir) await fs.rm(dir, { recursive: true, force: true });
  }
}
