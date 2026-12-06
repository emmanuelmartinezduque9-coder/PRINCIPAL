import { HttpError } from "@/server/http";
import { PERSON_AVATAR_PENDING, facelessPerson, personRole } from "@/server/videos/avatar-assignment";
import { clashingGear } from "@/lib/avatar-choice";
import { z } from "zod";
import { getGateway } from "@/llm/gateway";
import { imagePart, textPart } from "@/llm/content";
import { makeThumbnail } from "@/server/media/ffmpeg";
import { runStep } from "@/jobs/steps";
import { eq, sql } from "drizzle-orm";
import { getDb, schema } from "@/db/client";
import type { AuthUser } from "@/server/auth";
import { avatarSummaries, isChoosableAvatar } from "@/server/avatars";
import { getProductFor } from "@/server/products";
import { latestDoneAnalysis, readVideoFrame, withProductNotes, type Video } from "@/server/videos/videos";
import type { Analysis } from "@/server/videos/analysis";
import { analysisExtras } from "@/server/videos/analysis";
import { briefOf } from "@/server/videos/brief";
import { personRequirements } from "@/server/videos/person-requirements";
import type { ReferencePerson } from "@/lib/video-people";

/**
 * El reparto guardado tiene sentido con el papel de cada persona: ninguna foto trae el equipo de otra actividad (casco y
 * maillot de bici en una recepción de oficina, MuffelGrün vídeo 7 del lote 53, 07/12/2026). Las elegidas a mano por el
 * dueño se respetan.
 */
export async function castFitsRoles(people: ReferencePerson[] | undefined, assignments: Array<{ personId: string; avatarId: number }> | undefined, answered: Set<string>): Promise<boolean> {
  if (!people?.length || !assignments?.length) return true;
  const avatars = await avatarSummaries(assignments.map((a) => a.avatarId));
  return people.every((person) => {
    if (answered.has(`persona:${person.id}`) || facelessPerson(person)) return true;
    const avatar = avatars.get(assignments.find((a) => a.personId === person.id)?.avatarId ?? -1);
    return !avatar || !clashingGear(avatar, personRole(person)).length;
  });
}

/** Old completed analyses never re-enter analysisExtras. Repair before quoting/submitting a frame. */
export async function ensureAutomaticCast(user: AuthUser, video: Video): Promise<void> {
  if (video.avatarMode !== "automatico") return;
  const done = await latestDoneAnalysis(video);
  if (!done || done.staleReason) return;
  const result = done.result as Analysis & { castVersion?: number; personAvatarRetryAt?: number };
  // Una pregunta de persona ya respondida por el dueño no vuelve a parar el vídeo: se repara el reparto con su respuesta.
  const hasPersonQuestion = result.questions?.some((q) => q.id.startsWith("persona:"));
  const answered = new Set((video.ownerAnswers ?? []).map((a) => a.key));
  const pending = result.questions?.find((q) => q.id.startsWith("persona:") && !answered.has(q.id));
  if (pending) {
    // Claim in PostgreSQL so concurrent frame workers share the ten-minute cooldown.
    const claimed = await getDb().execute(sql`update video_analyses
      set result = result || jsonb_build_object('personAvatarRetryAt', ${Date.now()}::bigint)
      where id = ${done.id} and coalesce((result->>'personAvatarRetryAt')::bigint, 0) <= ${Date.now() - 600_000}
      returning id`);
    if (!claimed.rows.length) throw new HttpError(409, pending.text, PERSON_AVATAR_PENDING);
  }
  if (!hasPersonQuestion && result.castVersion === 5 && result.people?.every((p) => p.hardRequirements !== undefined && result.autoAvatars?.some((a) => a.personId === p.id)) && result.autoAvatars?.length === result.people.length && new Set(result.autoAvatars.map((a) => a.avatarId)).size === result.people.length && await castFitsRoles(result.people, result.autoAvatars, answered)) return;
  const context = { videoId: video.id, analysisId: done.id, productId: video.productId, userId: user.id, batchId: video.batchId };
  const brief = briefOf(await withProductNotes(video));
  // A complete, already selected cast with no owner requirements needs no new vision call.
  // Keep repairing legacy multi-person analyses that only saved the principal autoAvatar.
  const hasNotes = [brief.note, brief.adaptation, brief.answers, brief.productNotes].some((text) => text?.trim());
  const hasRequirements = result.people?.some((person) => person.hardRequirements?.length);
  if (!hasPersonQuestion && !hasNotes && !hasRequirements) {
    const people = result.people;
    const assignments = result.autoAvatars;
    let ids: number[] = [];
    if (people?.length && assignments?.length === people.length && people.every((person) => assignments.some((a) => a.personId === person.id))) {
      ids = assignments.map((a) => a.avatarId);
    } else if (!people?.length && result.personaRef?.present && done.autoAvatarId != null &&
      (!assignments?.length || (assignments.length === 1 && assignments[0].avatarId === done.autoAvatarId))) {
      ids = [done.autoAvatarId];
    }
    if (ids.length && new Set(ids).size === ids.length && (await Promise.all(ids.map((id) => isChoosableAvatar(id)))).every(Boolean) && await castFitsRoles(people, assignments, answered)) return;
  }
  let people = result.people;
  if (!people?.length && result.personaRef?.present) people = [{ ...result.personaRef, id: "principal", opening: true, appearances: [{ startS: 0, endS: (video.segmentDurationMs ?? 1000) / 1000 }] }];
  // A cached people list can itself omit secondary opening faces. Inventory the actual source.
  if (!hasPersonQuestion || !people?.length) {
    const image = await readVideoFrame(user, video.id, 0);
    // v3 (vídeo 191, lote 32): gender/approxAge son los de la persona que SALE, con las indicaciones aplicadas. La v2
    // devolvía la edad y el sexo de la referencia (10 niños) aunque la tarjeta pidiera mujeres de 35-45 años.
    const opening = await runStep({ jobName: "video.desglose", userId: user.id, productId: video.productId }, `opening-cast-v3:${done.id}`, async () => {
      const answer = await getGateway().call({
        tier: "medium", stepKey: `opening-cast-v3:${done.id}`, userId: user.id, productId: video.productId, rules: [], maxTokens: 8000,
        instructions: "Enumera CADA persona visible con cara reconocible en este primer fotograma, incluidas secundarias, para sustituir cada identidad por una foto real distinta. Conserva los ids de las personas del reparto existente si coinciden; añade ids únicos para las omitidas. notes describe posición, papel y acción para distinguir personas; no pidas conservar la identidad. No omitas niños ni personas sentadas detrás. No inventes personas ni infieras etnia o religión. gender y approxAge son los de la persona que SALDRÁ en el vídeo: aplica las indicaciones del dueño (notes de la entrada) que cambian quién sale, con su alcance exacto (p. ej. «cambia los niños por mujeres adultas de 35-45 años» → mujer y una edad entre 35 y 45 para cada niño, también los que añades); el reparto existente ya las tiene aplicadas. Si las indicaciones no cambian a esa persona, pon lo que se ve.",
        content: [textPart(JSON.stringify({ people: people ?? [], notes: [brief.note, brief.adaptation, brief.answers, brief.productNotes] })), imagePart(await makeThumbnail(image.data, "image", 1024), "image/jpeg")],
        schema: z.object({ people: z.array(z.object({ id: z.string(), gender: z.enum(["mujer", "hombre"]), approxAge: z.number().int().min(0).max(120), notes: z.string() })) }),
      });
      return answer.data!;
    });
    if (new Set(opening.people.map((p) => p.id)).size !== opening.people.length) throw new Error("El inventario de apertura contiene ids duplicados.");
    const known = people ?? [];
    people = mergeOpeningCast(known, opening.people, (video.segmentDurationMs ?? 1000) / 1000);
    if (!people.length) return;
    // Reparto anterior a la versión 3: la ropa y el papel se guardaban como requisitos del avatar (vídeos 7 y 9 del
    // lote 15 se quedaban sin avatar); se vuelven a extraer separados.
    if (result.castVersion !== 5) people = people.map(({ hardRequirements: _h, wardrobe: _w, ...person }) => person);
    people = await personRequirements(people, [brief.note, brief.answers, brief.adaptation, brief.productNotes], context);
  }
  if (!people?.length) throw new Error("Falta el reparto para buscar fotos reales.");
  const product = await getProductFor(user, video.productId);
  const { extras, autoAvatarId } = await analysisExtras({ ...result, people, questions: result.questions?.filter((q) => !q.id.startsWith("persona:")) }, brief, product, [], context);
  const missing = extras.questions?.find((q) => q.id.startsWith("persona:"));
  if (missing) {
    const questions = [...(result.questions ?? []).filter((q) => !q.id.startsWith("persona:") && !extras.questions!.some((next) => next.id === q.id)), ...extras.questions!];
    await getDb().update(schema.videoAnalyses).set({ autoAvatarId: null, result: sql`${schema.videoAnalyses.result} || ${JSON.stringify({ ...extras, questions, people, personAvatarRetryAt: Date.now() })}::jsonb`, updatedAt: new Date() }).where(eq(schema.videoAnalyses.id, done.id));
    throw new HttpError(409, missing.text, PERSON_AVATAR_PENDING);
  }
  if (!extras.autoAvatars || new Set(extras.autoAvatars.map((a) => a.avatarId)).size !== people.length || people.some((p) => !extras.autoAvatars!.some((a) => a.personId === p.id))) throw new Error("Falta un avatar real distinto para cada persona. No se genera copiando la referencia.");
  await getDb().update(schema.videoAnalyses).set({ autoAvatarId, result: sql`${schema.videoAnalyses.result} || ${JSON.stringify({ ...extras, questions: extras.questions ?? result.questions?.filter((q) => !q.id.startsWith("persona:")) ?? [], people, castVersion: 5 })}::jsonb`, updatedAt: new Date() }).where(eq(schema.videoAnalyses.id, done.id));
}

type InventoryPerson = { id: string; gender: "mujer" | "hombre"; approxAge: number; notes: string };
const CHILD_MAX_AGE = 12;
const groupOf = (gender: string, age: number | null | undefined) => typeof age === "number" && age <= CHILD_MAX_AGE ? `${gender}:menor` : `${gender}:adulto`;

/**
 * Une el reparto del desglose con el inventario de caras del primer fotograma.
 *
 * - Las personas que ya estaban en el desglose conservan su sexo y su edad: el desglose ya aplicó la tarjeta
 *   («cambia los niños por mujeres de 35-45»). El inventario solo aporta que se ven y dónde están (notes).
 * - Las caras que el desglose había omitido se añaden. Si el inventario, para las personas conocidas, sigue dando
 *   la edad y el sexo de la referencia (un niño donde el desglose pone una mujer de 40), se aplica a las añadidas
 *   del mismo grupo el mismo cambio que hizo el desglose. Así nunca se piden avatares de niños que la tarjeta
 *   mandó quitar (vídeo 191, lote 32: 10 niños de 6 años y ningún avatar posible → vídeo parado).
 */
export function mergeOpeningCast(known: ReferencePerson[], inventory: InventoryPerson[], openingEndS: number): ReferencePerson[] {
  // Grupo de la referencia (inventario) → personas del desglose en que se convirtieron.
  const changes = new Map<string, ReferencePerson[]>();
  const kept = new Set<string>();
  for (const person of known) {
    const seen = inventory.find((p) => p.id === person.id);
    if (!seen || (person.gender !== "mujer" && person.gender !== "hombre")) continue;
    const from = groupOf(seen.gender, seen.approxAge);
    if (from === groupOf(person.gender, person.approxAge)) kept.add(from);
    else changes.set(from, [...(changes.get(from) ?? []), person]);
  }
  const adapt = (p: InventoryPerson): Pick<ReferencePerson, "gender" | "approxAge"> => {
    const from = groupOf(p.gender, p.approxAge);
    const into = changes.get(from);
    // Solo un cambio coherente: todas las conocidas de ese grupo cambiaron al mismo grupo y ninguna se quedó igual.
    if (!into?.length || kept.has(from) || new Set(into.map((q) => groupOf(q.gender, q.approxAge))).size !== 1) return { gender: p.gender, approxAge: p.approxAge };
    const ages = into.map((q) => q.approxAge).filter((age): age is number => typeof age === "number");
    return { gender: into[0].gender, approxAge: ages.length ? Math.round(ages.reduce((a, b) => a + b, 0) / ages.length) : into[0].approxAge };
  };
  return [
    ...known.map((person) => {
      const visible = inventory.find((p) => p.id === person.id);
      return visible ? { ...person, notes: visible.notes || person.notes, opening: true } : { ...person, opening: false };
    }),
    ...inventory.filter((p) => !known.some((old) => old.id === p.id)).map((p) => ({ ...p, ...adapt(p), opening: true, appearances: [{ startS: 0, endS: openingEndS }] })),
  ];
}
