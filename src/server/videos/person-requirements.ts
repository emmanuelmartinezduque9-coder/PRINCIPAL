import { createHash } from "node:crypto";
import { runStep } from "@/jobs/steps";
import { z } from "zod";
import { getGateway, type LlmGateway } from "@/llm/gateway";
import { textPart } from "@/llm/content";
import type { ReferencePerson } from "@/lib/video-people";
import type { AssignmentContext } from "@/server/videos/avatar-assignment";

/** Backfill cached pre-requirements analyses; requirements are scoped to stable person IDs. */
export async function personRequirements(people: ReferencePerson[], texts: Array<string | null | undefined>, context: AssignmentContext, gateway?: LlmGateway): Promise<ReferencePerson[]> {
  if (people.every((p) => p.hardRequirements !== undefined && p.wardrobe !== undefined)) return people;
  const notes = texts.filter(Boolean).join("\n");
  if (!notes.trim()) return people.map((p) => ({ ...p, hardRequirements: [], wardrobe: [] }));
  const fingerprint = createHash("sha256").update(JSON.stringify({ people, notes })).digest("hex").slice(0, 24);
  const key = `person-requirements-v4:${context.analysisId}:${fingerprint}`;
  const compute = () => (gateway ?? getGateway()).call({
    tier: "medium", stepKey: key, userId: context.userId, productId: context.productId,
    rules: [], maxTokens: 8000,
    instructions: "Extrae de las indicaciones, para CADA persona del reparto y con su id exacto, dos listas. requirements: SOLO rasgos del cuerpo que las indicaciones piden EXPRESAMENTE para esa persona (p. ej. «negra» → piel oscura; «deportistas» → complexión atlética). Nunca deduzcas rasgos de la referencia ni de las notas de la persona, ni pongas edad o sexo (ya se eligen aparte): si la indicación no habla del cuerpo de esa persona, requirements va vacío. wardrobe: SOLO ropa, uniforme, accesorios y papel que las indicaciones piden EXPRESAMENTE (p. ej. «2 policías alemanes» → uniforme de policía alemana; «musulmanes» → vestimenta musulmana visible); se ponen al generar la imagen y nunca se exigen a la foto del avatar. Nunca copies la ropa o los colores de la referencia (casco rosa, maillot…): si la indicación no habla de la ropa de esa persona, wardrobe va vacío. No atribuyas creencias ni etnia por una foto: 'negra' se expresa 'piel oscura'; 'musulmanes' se expresa 'vestimenta musulmana visible'. Conserva el alcance, número y papel pedidos: 'los 3 hombres que molestan al padre' afecta SOLO a los tres acosadores, no al padre. 'busca un avatar negra' afecta a la mujer protagonista. No generalices a personas no afectadas. Devuelve una entrada por cada id, incluso si requirements está vacío. Si faltan personas para cumplir el número indicado, devuelve complete=false; nunca aceptar un reparto incompleto.",
    content: [textPart(JSON.stringify({ people, notes }))],
    schema: z.object({ complete: z.boolean(), people: z.array(z.object({ personId: z.string(), requirements: z.array(z.string().min(1)), wardrobe: z.array(z.string().min(1)).default([]) })) }),
  });
  const answer = gateway ? await compute() : await runStep({ jobName: "video.desglose", userId: context.userId, productId: context.productId }, key, compute);
  const data = answer.data;
  if (!data?.complete || data.people.length !== people.length || new Set(data.people.map((p) => p.personId)).size !== people.length || people.some((p) => !data.people.some((r) => r.personId === p.id))) throw new Error("Las indicaciones requieren un reparto completo por persona; hay que repetir el desglose.");
  return people.map((p) => { const r = data.people.find((x) => x.personId === p.id)!; return { ...p, hardRequirements: r.requirements, wardrobe: r.wardrobe ?? [] }; });
}
