import { sql } from "drizzle-orm";
import { getDb } from "@/db/client";
import { avatarTarget, clashingGear, pickAvatar, meetsAvatarRequirements, requirementTag, type AvatarTarget, type AvatarUsage, type ChoosableAvatar } from "@/lib/avatar-choice";
import { countryTraits } from "@/lib/avatar-groups";
import type { AutoPersonAvatar, ReferencePerson } from "@/lib/video-people";
import { classifyAvatarRequirements, activeAvatarSummaries, readAvatarImage, type AvatarSummary } from "@/server/avatars";
import { findRealAvatar } from "@/server/videos/pinterest";

export interface AssignmentContext { audienceStyle?: string; videoId: number; analysisId: number; productId: number; userId: number; batchId: number | null; fixedPrimaryId?: number | null; preserveOpening?: boolean }

export const PERSON_AVATAR_PENDING = "person_avatar_pending";

export class MissingPersonAvatarError extends Error {
  constructor(public readonly person: ReferencePerson, public readonly target: AvatarTarget) {
    super(`No hay ningún avatar de ${person.id} en la biblioteca ni en Pinterest.`);
    this.name = "MissingPersonAvatarError";
  }
}

/** Un requisito que habla del cuerpo de la persona (lo que se puede exigir a su foto real), no de su acción o su ropa. */
export function bodyTrait(requirement: string): boolean {
  return /\b(piel|pelo|cabello|calv|barba|bigote|canas?|rubi|moren|pelirroj|negr[oa]s?|asi[aá]tic|afro|altur|alt[oa]|baj[oa]|complexi|gord|delgad|muscul|embaraz|tatu|gafas|pecas|edad|años)\w*/i.test(requirement);
}

/** Persona de la que no se ve la cara (solo manos, POV, de espaldas): su foto no tiene que ser del país ni de su edad. */
export function facelessPerson(person: Pick<ReferencePerson, "id" | "notes"> & Partial<Pick<ReferencePerson, "hardRequirements">>): boolean {
  return /\b(manos?|hands?|pov|espaldas?|brazos?|piernas?|pies)\b|sin cara|no se ve (la|su) cara/i.test(`${person.id.replace(/_/g, " ")} ${person.notes ?? ""} ${(person.hardRequirements ?? []).join(" ")}`);
}

/** Cheap demographic gate before sending any portrait to vision. Country comes from stored tags. */
export function avatarVisionCandidates<T extends ChoosableAvatar>(library: T[], target: AvatarTarget, countries: string[], usage: AvatarUsage[], faceless = false): T[] {
  const traits = countryTraits(countries);
  const count = (id: number) => usage.filter((u) => u.avatarId === id).length;
  return library.filter((a) => a.group === target.group && (faceless || (
    a.ageYears !== null && (target.age === null ? a.ageYears >= 18 && a.ageYears <= 55 : Math.abs(a.ageYears - target.age) <= 12)
    && (!traits.length || a.tags.some((t) => traits.includes(t)))
  ))).sort((a, b) => count(a.id) - count(b.id) || (a.number ?? Infinity) - (b.number ?? Infinity) || a.id - b.id);
}

/** The mutable budget belongs to a person, including all Pinterest/transaction retries. */
export async function classifyPersonCandidates<T extends AvatarSummary>(library: T[], candidates: T[], requirements: string[], context: { userId: number; productId: number }, budget: { calls: number }, classify: (library: T[], requirements: string[], context: { userId: number; productId: number }) => Promise<T[]> = classifyAvatarRequirements): Promise<T[]> {
  if (!requirements.length || candidates.some((a) => meetsAvatarRequirements(a, requirements))) return library;
  const unknown = candidates.filter((a) => !requirements.some((r) => a.tags.includes(requirementTag(r, false))) && requirements.some((r) => !a.tags.includes(requirementTag(r))));
  const updated = new Map<number, T>();
  for (let offset = 0; offset < unknown.length && budget.calls < 3; offset += 8) {
    budget.calls++;
    const batch = await classify(unknown.slice(offset, offset + 8), requirements, context);
    for (const a of batch) updated.set(a.id, a);
    if (batch.some((a) => meetsAvatarRequirements(a, requirements))) break;
  }
  return library.map((a) => updated.get(a.id) ?? a);
}

/** Papel y sitio de la persona en la referencia (su id, notas, estilo y ropa): con esto la foto del avatar tiene que encajar. */
export function personRole(person: Pick<ReferencePerson, "id" | "notes"> & Partial<Pick<ReferencePerson, "style" | "wardrobe">>): string {
  return [person.id.replace(/_/g, " "), person.notes, person.style, ...(person.wardrobe ?? [])].filter(Boolean).join("; ");
}

/** Compute/search outside the transaction; recheck current reservations under a waiting lock. */
export async function assignPeople(context: AssignmentContext, people: ReferencePerson[], principal: AvatarTarget | null, countries: string[], find = findRealAvatar): Promise<AutoPersonAvatar[]> {
  const facelessIds = new Set(people.filter(facelessPerson).map((p) => p.id));
  // Actions/clothing are instructions for the scene, never constraints on the real portrait.
  people = people.map((p, index) => ({ ...p, hardRequirements: facelessIds.has(p.id) ? [] : (p.hardRequirements ?? (index === 0 ? principal?.hardRequirements : undefined) ?? []).filter(bodyTrait) }));
  const budgets = new Map(people.map((p) => [p.id, { calls: 0 }]));
  const db = getDb();
  async function readState(connection: Pick<typeof db, "execute">) {
    const saved = await connection.execute<{ assignments: AutoPersonAvatar[] | null; answers?: Array<{ key: string; answer: string }> }>(sql`select result->'autoAvatars' as assignments, (select owner_answers from videos where id = ${context.videoId}) as answers from video_analyses where id = ${context.analysisId}`);
    const { rows: rawRows } = await connection.execute<{ id: number; product_id: number; batch_id: number | null; used_at: Date; ids: number[] }>(sql`
      select v.id, v.product_id, v.batch_id, coalesce(a.updated_at, v.created_at) as used_at,
        array(select distinct x::int from unnest(array[coalesce(a.auto_avatar_id, v.avatar_library_id)] ||
          array(select (p->>'avatarId')::int from jsonb_array_elements(coalesce(a.result->'autoAvatars', '[]'::jsonb)) p)) x where x is not null) as ids
      from videos v left join lateral (select auto_avatar_id, result, updated_at from video_analyses
        where video_id = v.id and status in ('done', 'running')
          and (status = 'done' or auto_avatar_id is not null or result ? 'autoAvatars') order by version desc limit 1) a on true
      where v.id <> ${context.videoId} and (coalesce(a.updated_at, v.created_at) > now() - interval '7 days'
        or v.batch_id = ${context.batchId} or v.product_id = ${context.productId}) order by used_at desc`);
    // Raw pg bigint columns are strings; normalize before comparing with application ids.
    const rows = rawRows.map((r) => ({ ...r, id: Number(r.id), product_id: Number(r.product_id), batch_id: r.batch_id === null ? null : Number(r.batch_id) }));
    const usage: AvatarUsage[] = rows.filter((r) => new Date(r.used_at).getTime() >= Date.now() - 7 * 86400_000 || (context.batchId !== null && r.batch_id === context.batchId)).flatMap((r) => r.ids.map((avatarId) => ({ avatarId, productId: r.product_id, batchId: r.batch_id, usedAt: new Date(r.used_at).getTime() })));
    return { saved: saved.rows[0]?.assignments, answers: saved.rows[0]?.answers ?? [], rows, usage };
  }
  type State = Awaited<ReturnType<typeof readState>>;
  const levels = new Map<string, number>();
  function choose({ saved, answers, rows, usage }: State, library: ChoosableAvatar[]) {
    const required = people.filter((p) => !context.preserveOpening || !p.opening);
    if (answers.filter((a) => a.key.startsWith("persona:")).every((a) => saved?.some((p) => `persona:${p.personId}` === a.key && a.answer === `bib:${p.avatarId}`)) && saved?.length === required.length && new Set(saved.map((a) => a.avatarId)).size === saved.length && new Set(saved.map((a) => a.personId)).size === saved.length && required.every((p) => saved.some((a) => a.personId === p.id && library.some((v) => v.id === a.avatarId && meetsAvatarRequirements(v, p.hardRequirements ?? []) &&
      // Un reparto guardado con una foto que no encaja con el papel (casco de bici en una oficina) se vuelve a elegir,
      // salvo que el dueño eligiera ese avatar a mano.
      (facelessPerson(p) || answers.some((x) => x.key === `persona:${p.id}`) || !clashingGear(v, personRole(p)).length))))) return { assignments: saved };
    const assignments: AutoPersonAvatar[] = [];
    // Las respuestas del dueño se reservan primero (lote 39, vídeo 215: eligió el avatar 62 para la niña
    // pequeña dos veces, pero la niña mayor iba antes en el reparto, se llevaba ese avatar por automático
    // y la pregunta ya respondida volvía a salir). Las demás personas eligen después, sin esos avatares.
    const explicitOf = (person: ReferencePerson) => answers.some((a) => a.key === `persona:${person.id}` && a.answer.startsWith("bib:"));
    const ordered = [...people.entries()].sort(([, a], [, b]) => Number(explicitOf(b)) - Number(explicitOf(a)));
    for (const [index, person] of ordered) {
      const answer = answers.find((a) => a.key === `persona:${person.id}`);
      const explicitId = answer?.answer.startsWith("bib:") ? Number(answer.answer.slice(4)) : null;
      if (explicitId && !assignments.some((a) => a.avatarId === explicitId) && library.some((a) => a.id === explicitId)) {
        assignments.push({ personId: person.id, avatarId: explicitId });
        continue;
      }
      if (context.preserveOpening && person.opening) continue;
      if (index === 0 && context.fixedPrimaryId && !assignments.some((a) => a.avatarId === context.fixedPrimaryId) && library.some((a) => a.id === context.fixedPrimaryId && meetsAvatarRequirements(a, person.hardRequirements ?? []))) {
        assignments.push({ personId: person.id, avatarId: context.fixedPrimaryId });
        continue;
      }
      const baseTarget = index === 0 && people.length === 1 && principal ? principal : avatarTarget({ texts: [], personaRef: { ...person, present: true }, angleAudience: null, audienceStyle: context.audienceStyle });
      const target = baseTarget ? { ...baseTarget, hardRequirements: person.hardRequirements ?? (index === 0 ? principal?.hardRequirements : undefined), style: [baseTarget.style, context.audienceStyle, person.style].filter(Boolean).join("; ") || undefined, role: personRole(person) } : null;
      // Gente de fondo o sin sexo/edad claros (clientes borrosos, transeúntes): no lleva avatar propio y
      // nunca tumba el desglose (lote 14 del 28/11 se quedó parado por esto).
      if (!target) {
        if (person.opening || person.hardRequirements?.length) throw new Error(`Falta un objetivo de avatar para ${person.id}; no se conserva su cara original.`);
        continue;
      }
      const last = rows.find((r) => r.product_id === context.productId && r.ids.length)?.ids ?? [];
      // Tras agotar los cuatro niveles de Pinterest solo se evita repetir dentro del mismo vídeo: mejor un avatar
      // poco usado de la biblioteca que parar el desglose y el lote.
      const exhausted = (levels.get(person.id) ?? 0) >= 4;
      const excluded = exhausted ? assignments.map((a) => a.avatarId) : [...assignments.map((a) => a.avatarId), ...last, ...usage.filter((u) => context.batchId !== null && u.batchId === context.batchId).map((u) => u.avatarId)];
      const selectionTarget = facelessIds.has(person.id) ? { ...target, age: null, style: undefined } : exhausted ? { ...target, age: null, style: undefined } : (levels.get(person.id) ?? 0) > 0 ? { ...target, style: undefined } : target;
      let chosen = pickAvatar(selectionTarget, library.filter((a) => !assignments.some((assigned) => assigned.avatarId === a.id)), facelessIds.has(person.id) ? [] : countries, { usage, productId: context.productId, batchId: context.batchId, exclude: excluded });
      // Orden del dueño (04/12/2026, lote 41: «usa cualquier manos con tal de que sean de mujer»): agotado Pinterest,
      // nunca se pregunta por una persona. Vale cualquier persona real del mismo grupo (mujer, hombre, niña, niño) de la
      // biblioteca, primero las del país; solo se respetan los requisitos del cuerpo pedidos por el dueño.
      if (!chosen && exhausted) {
        const traits = countryTraits(countries);
        // Sin cara no se exige nada del cuerpo; con cara, solo los rasgos físicos (piel, pelo, complexión…): el
        // desglose a veces mete acciones o ropa («sostiene la máquina», «solo manos») como requisitos (lote 41).
        const required = facelessIds.has(person.id) ? [] : (person.hardRequirements ?? []).filter(bodyTrait);
        const any = library.filter((a) => a.group === target.group && !assignments.some((assigned) => assigned.avatarId === a.id) && meetsAvatarRequirements(a, required) &&
          (facelessPerson(person) || !clashingGear(a, target.role ?? "").length));
        // Con cara visible, en un producto con país (Alemania…) solo personas de ese país (orden del 04/12/2026); sin cara
        // (solo manos, POV, de espaldas) vale cualquiera del grupo.
        chosen = any.find((a) => a.tags.some((t) => traits.includes(t))) ?? (!traits.length || facelessIds.has(person.id) ? any[0] : undefined) ?? null;
      }
      if (!chosen) {
        return { missing: { person, target, excluded } };
      }
      assignments.push({ personId: person.id, avatarId: chosen.id });
    }
    return { assignments };
  }

  for (;;) {
    const state = await readState(db);
    let library = await activeAvatarSummaries();
    let selection = choose(state, library);
    // Classify only the missing role, excluding portraits already reserved by the earlier roles/history.
    while (selection.missing) {
      const { person, target, excluded } = selection.missing;
      if (!person.hardRequirements?.length || budgets.get(person.id)!.calls >= 3) break;
      const candidates = avatarVisionCandidates(library.filter((a) => !excluded.includes(a.id)), target, countries, state.usage, facelessIds.has(person.id));
      library = await classifyPersonCandidates(library, candidates, person.hardRequirements, context, budgets.get(person.id)!);
      const next = choose(state, library);
      if (next.missing?.person.id === person.id) { selection = next; break; }
      selection = next;
    }
    if (selection.assignments) {
      // Only SQL and in-memory selection while holding the connection/lock. Another
      // analysis may have reserved a candidate while we were searching Pinterest.
      selection = await db.transaction(async (tx) => {
        await tx.execute(sql`select pg_advisory_xact_lock(28112026)`);
        const current = choose(await readState(tx), library);
        if (!current.assignments) return current;
        const assignments = current.assignments;
        await tx.execute(sql`update video_analyses set auto_avatar_id = ${assignments[0]?.avatarId ?? null},
          result = coalesce(result, '{}'::jsonb) || ${JSON.stringify({ autoAvatars: assignments })}::jsonb, updated_at = now()
          where id = ${context.analysisId}`);
        return current;
      });
      if (selection.assignments) return selection.assignments;
    }
    const { person, target, excluded } = selection.missing!;
    const relaxationLevel = levels.get(person.id) ?? 0;
    if (relaxationLevel >= 4) throw new MissingPersonAvatarError(person, target);
    const excludedPortraits = await Promise.all([...new Set(excluded)].map((id) => readAvatarImage(id)));
    try {
      await find({ target, countries, relaxationLevel: relaxationLevel as 0 | 1 | 2 | 3, userId: context.userId, productId: context.productId,
        key: `avatar:${context.analysisId}:${person.id}:level:${relaxationLevel}`, excludedHashes: excludedPortraits.map((p) => p.sha256), excludedPortraits });
    } catch (error) {
      console.error(`[avatares] Pinterest no dio una persona real para ${person.id}; se continúa con el siguiente nivel o el último recurso real:`, error);
    }
    levels.set(person.id, relaxationLevel + 1);
    // find persists the real portrait. Reload the library/history before reserving;
    // simultaneous assignments can consume it and require another search.
  }
}
