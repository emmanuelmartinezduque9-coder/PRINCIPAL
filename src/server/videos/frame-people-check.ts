import { and, asc, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema } from "@/db/client";
import { getActiveUser } from "@/server/auth";
import { imagePart, textPart } from "@/llm/content";
import { getGateway, type LlmGateway } from "@/llm/gateway";
import { runStep, type JobContext } from "@/jobs/steps";
import { makeThumbnail } from "@/server/media/ffmpeg";
import { readAvatarImage } from "@/server/avatars";
import { readProductPhoto } from "@/server/photos";
import { FINALIZE_JOB, SYSTEM_REJECT_PREFIX } from "@/server/videos/generations";
import { getVideoFor, manifestRefsFor, readVideoFrame } from "@/server/videos/videos";
import { imageManifest } from "@/server/videos/manifest";
import type { ReferencePerson } from "@/lib/video-people";

export const peopleVerdictSchema = z.object({
  sameReferencePerson: z.boolean(),
  avatarsMatch: z.boolean(),
  requirementsMet: z.boolean(),
  castMatches: z.boolean(),
  reason: z.string(),
});
export function peopleRejection(verdict: z.infer<typeof peopleVerdictSchema>): string | null {
  // Solo se rechaza lo que se ve claramente mal (cara de la referencia, cara inventada, persona que falta, algo que el
  // dueño pidió y no está). Las dudas
  // (persona de espaldas, cara pequeña) no gastan regeneraciones (vídeos 31 y 32 de EisWerk se quedaron sin imagen).
  if (!verdict.sameReferencePerson && verdict.avatarsMatch && verdict.requirementsMet && verdict.castMatches) return null;
  return `${SYSTEM_REJECT_PREFIX}personas: ${verdict.sameReferencePerson ? "sobrevive una cara de la referencia. " : ""}${verdict.reason}`.replace(/\s+/g, " ").slice(0, 300);
}

export async function inspectFramePeople(input: {
  userId: number; productId: number; key: string; source: Buffer; generated: Buffer;
  people: ReferencePerson[]; notes: string;
  avatars: Array<{ personId: string; data: Buffer }>;
}, gateway: LlmGateway = getGateway()) {
  const answer = await gateway.call({
    tier: "medium", stepKey: input.key, userId: input.userId, productId: input.productId,
    rules: [], maxTokens: 6000,
    instructions: "Compara las caras de TODAS las personas visibles de la imagen generada contra TODAS las del primer fotograma original, también cruzadas entre posiciones. sameReferencePerson=true si sobrevive cualquier identidad original (cambiar gafas, ropa o pelo no cambia identidad). Las identidades nuevas deben coincidir una a una con su foto de avatar real, sin mezclar ni inventar caras, y distintas entre sí: si dos avatares son la misma persona, avatarsMatch=false (avatarsMatch). Comprueba número, papeles y posiciones de apertura (castMatches); no añadas personas que entran después. Comprueba TODOS los requisitos por persona y las notas del dueño: piel oscura cuando pide mujer negra; la vestimenta musulmana visible en los tres hombres indicados, no en el padre. No infieras etnia, nacionalidad ni creencias reales de una foto: solo apariencia visible. Las notes y style del reparto describen a la persona ORIGINAL de la referencia y NUNCA son requisitos: que el pelo o la ropa sean distintos a los del original es lo correcto. Obligatorio es solo lo que pide el dueño (sus notas, hardRequirements y wardrobe). requirementsMet=false solo si se ve claramente que falta algo de eso; si no se puede ver (persona de espaldas, cara pequeña), no es fallo. sameReferencePerson=true solo si se ve claramente una cara del original. avatarsMatch=false solo si la cara se ve claramente y es claramente otra persona distinta de su avatar (inventada o mezclada); si no se ve bien, avatarsMatch=true. castMatches=false solo si claramente falta o sobra una persona de la apertura. La composición, pose o acción coincidentes no prueban identidad coincidente. Explica el fallo concreto en español; si no hay fallo, dilo.",
    content: [textPart(`Notas del dueño: ${input.notes}\nLo que pidió el dueño por persona: ${JSON.stringify(input.people.map((p) => ({ id: p.id, opening: p.opening, hardRequirements: p.hardRequirements ?? [], wardrobe: p.wardrobe ?? [] })))}`),
      textPart("PRIMER FOTOGRAMA ORIGINAL — ninguna de estas caras puede sobrevivir:"), imagePart(input.source, "image/jpeg"),
      textPart("IMAGEN GENERADA A COMPROBAR:"), imagePart(input.generated, "image/jpeg"),
      ...input.avatars.flatMap((a) => [textPart(`Avatar real obligatorio para persona ${a.personId}:`), imagePart(a.data, "image/jpeg")])],
    schema: peopleVerdictSchema,
  });
  return peopleVerdictSchema.parse(answer.data);
}

/** Throws on unavailable vision: the finalize job retries verification, never generates blindly. */
export async function checkFramePeople(generationId: number, deps: { gateway?: LlmGateway; fetch?: typeof fetch } = {}): Promise<boolean> {
  const [generation] = await getDb().select().from(schema.generations).where(eq(schema.generations.id, generationId));
  if (!generation || generation.kind !== "frame" || generation.status !== "done") return true;
  if (generation.rejectReason) return false;
  const owner = await getActiveUser(generation.userId);
  if (!owner) throw new Error("No se puede comprobar el reparto sin el dueño activo.");
  const video = await getVideoFor(owner, generation.videoId);
  if (video.avatarMode !== "automatico" || video.approvedFrameResultId !== null) return true;
  const refs = await manifestRefsFor(owner, video);
  const people = refs.people ?? [];
  if (!people.some((p) => p.opening)) return true;
  const manifest = imageManifest(video, refs);
  const [result] = await getDb().select().from(schema.generationResults)
    .where(and(eq(schema.generationResults.generationId, generationId), eq(schema.generationResults.ok, true)))
    .orderBy(asc(schema.generationResults.index)).limit(1);
  if (!result?.url) throw new Error("Falta la imagen generada para comprobar sus personas.");
  const ctx: JobContext = { jobName: FINALIZE_JOB, userId: owner.id, productId: video.productId };
  const key = `frame-people-v2:${generationId}`;
  const verdict = await runStep(ctx, key, async () => {
    const response = await (deps.fetch ?? fetch)(result.url!, { signal: AbortSignal.timeout(60_000) });
    if (!response.ok) throw new Error(`No se pudo descargar la imagen para comprobar personas (${response.status}).`);
    const source = await readVideoFrame(owner, video.id, 0);
    const avatars: Array<{ personId: string; data: Buffer }> = [];
    for (const person of people.filter((p) => p.opening)) {
      const item = manifest.find((m) => m.person?.id === person.id && m.role === "avatar");
      const image = item?.source.kind === "avatar" ? await readAvatarImage(item.source.avatarId)
        : item?.source.kind === "photo" ? await readProductPhoto(owner, item.source.photoId) : null;
      if (!image) throw new Error(`Falta la foto real asignada a ${person.id}.`);
      avatars.push({ personId: person.id, data: await makeThumbnail(image.data, "image", 1024) });
    }
    const { withProductNotes } = await import("@/server/videos/videos");
    const brief = await withProductNotes(video);
    return inspectFramePeople({ userId: owner.id, productId: video.productId, key, people,
      notes: [brief.note, brief.adaptation, brief.answers, brief.productNotes].filter(Boolean).join("\n"),
      source: await makeThumbnail(source.data, "image", 1024),
      generated: await makeThumbnail(Buffer.from(await response.arrayBuffer()), "image", 1024), avatars }, deps.gateway);
  });
  const reason = peopleRejection(verdict);
  if (!reason) return true;
  const { rejectFrame } = await import("@/server/videos/frame");
  await rejectFrame(owner, video.id, reason);
  return false;
}
