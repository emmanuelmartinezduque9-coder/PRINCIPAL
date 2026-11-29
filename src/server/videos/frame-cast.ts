import { z } from "zod";
import { getGateway } from "@/llm/gateway";
import { imagePart, textPart } from "@/llm/content";
import { makeThumbnail } from "@/server/media/ffmpeg";
import { runStep } from "@/jobs/steps";
import { eq, sql } from "drizzle-orm";
import { getDb, schema } from "@/db/client";
import type { AuthUser } from "@/server/auth";
import { isChoosableAvatar } from "@/server/avatars";
import { getProductFor } from "@/server/products";
import { latestDoneAnalysis, readVideoFrame, withProductNotes, type Video } from "@/server/videos/videos";
import type { Analysis } from "@/server/videos/analysis";
import { analysisExtras } from "@/server/videos/analysis";
import { briefOf } from "@/server/videos/brief";
import { personRequirements } from "@/server/videos/person-requirements";

/** Old completed analyses never re-enter analysisExtras. Repair before quoting/submitting a frame. */
export async function ensureAutomaticCast(user: AuthUser, video: Video): Promise<void> {
  if (video.avatarMode !== "automatico") return;
  const done = await latestDoneAnalysis(video);
  if (!done || done.staleReason) return;
  const result = done.result as Analysis & { castVersion?: number };
  if (result.castVersion === 3 && result.people?.every((p) => p.hardRequirements !== undefined && result.autoAvatars?.some((a) => a.personId === p.id)) && result.autoAvatars?.length === result.people.length && new Set(result.autoAvatars.map((a) => a.avatarId)).size === result.people.length) return;
  const context = { videoId: video.id, analysisId: done.id, productId: video.productId, userId: user.id, batchId: video.batchId };
  const brief = briefOf(await withProductNotes(video));
  // A complete, already selected cast with no owner requirements needs no new vision call.
  // Keep repairing legacy multi-person analyses that only saved the principal autoAvatar.
  const hasNotes = [brief.note, brief.adaptation, brief.answers, brief.productNotes].some((text) => text?.trim());
  const hasRequirements = result.people?.some((person) => person.hardRequirements?.length);
  if (!hasNotes && !hasRequirements) {
    const people = result.people;
    const assignments = result.autoAvatars;
    let ids: number[] = [];
    if (people?.length && assignments?.length === people.length && people.every((person) => assignments.some((a) => a.personId === person.id))) {
      ids = assignments.map((a) => a.avatarId);
    } else if (!people?.length && result.personaRef?.present && done.autoAvatarId != null &&
      (!assignments?.length || (assignments.length === 1 && assignments[0].avatarId === done.autoAvatarId))) {
      ids = [done.autoAvatarId];
    }
    if (ids.length && new Set(ids).size === ids.length && (await Promise.all(ids.map((id) => isChoosableAvatar(id)))).every(Boolean)) return;
  }
  let people = result.people;
  if (!people?.length && result.personaRef?.present) people = [{ ...result.personaRef, id: "principal", opening: true, appearances: [{ startS: 0, endS: (video.segmentDurationMs ?? 1000) / 1000 }] }];
  // A cached people list can itself omit secondary opening faces. Inventory the actual source.
  const image = await readVideoFrame(user, video.id, 0);
  const opening = await runStep({ jobName: "video.desglose", userId: user.id, productId: video.productId }, `opening-cast-v2:${done.id}`, async () => {
    const answer = await getGateway().call({
      tier: "medium", stepKey: `opening-cast-v2:${done.id}`, userId: user.id, productId: video.productId, rules: [], maxTokens: 8000,
      instructions: "Enumera CADA persona visible con cara reconocible en este primer fotograma, incluidas secundarias, para sustituir cada identidad por una foto real distinta. Conserva los ids de las personas del reparto existente si coinciden; añade ids únicos para las omitidas. notes describe posición, papel y acción para distinguir personas; no pidas conservar la identidad. No omitas niños ni personas sentadas detrás. No inventes personas ni infieras etnia o religión.",
      content: [textPart(JSON.stringify({ people: people ?? [], notes: [brief.note, brief.adaptation, brief.answers, brief.productNotes] })), imagePart(await makeThumbnail(image.data, "image", 1024), "image/jpeg")],
      schema: z.object({ people: z.array(z.object({ id: z.string(), gender: z.enum(["mujer", "hombre"]), approxAge: z.number().int().min(0).max(120), notes: z.string() })) }),
    });
    return answer.data!;
  });
  if (new Set(opening.people.map((p) => p.id)).size !== opening.people.length) throw new Error("El inventario de apertura contiene ids duplicados.");
  const known = people ?? [];
  people = [
    ...known.map((person) => {
      const visible = opening.people.find((p) => p.id === person.id);
      return visible ? { ...person, ...visible, opening: true } : { ...person, opening: false };
    }),
    ...opening.people.filter((p) => !known.some((old) => old.id === p.id)).map((p) => ({ ...p, opening: true, appearances: [{ startS: 0, endS: (video.segmentDurationMs ?? 1000) / 1000 }] })),
  ];
  if (!people.length) return;
  // Reparto anterior a la versión 3: la ropa y el papel se guardaban como requisitos del avatar (vídeos 7 y 9 del
  // lote 15 se quedaban sin avatar); se vuelven a extraer separados.
  if (result.castVersion !== 3) people = people.map(({ hardRequirements: _h, wardrobe: _w, ...person }) => person);
  people = await personRequirements(people, [brief.note, brief.answers, brief.adaptation, brief.productNotes], context);
  const product = await getProductFor(user, video.productId);
  const { extras, autoAvatarId } = await analysisExtras({ ...result, people }, brief, product, [], context);
  if (!extras.autoAvatars || people.some((p) => !extras.autoAvatars!.some((a) => a.personId === p.id))) throw new Error("Falta un avatar real distinto para cada persona. No se genera copiando la referencia.");
  await getDb().update(schema.videoAnalyses).set({ autoAvatarId, result: sql`${schema.videoAnalyses.result} || ${JSON.stringify({ ...extras, people, castVersion: 3 })}::jsonb`, updatedAt: new Date() }).where(eq(schema.videoAnalyses.id, done.id));
}
