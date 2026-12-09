import { replica329Analysis } from "./replica-329";

export function replica335Analysis() {
  const base = replica329Analysis();
  const opening = base.cardPlan.segments[0];
  const body = base.cardPlan.segments[1];
  return {
    ...base, replicarHastaS: null,
    cardPlan: { ...base.cardPlan, segments: [
      { ...opening, id: "s1", endS: 5.45 },
      ...[5.45, 6.8, 8.5, 10.5].map((startS, i, starts) => ({ ...body, id: `s${i + 2}`, startS, endS: starts[i + 1] ?? 12.75 })),
    ] },
    generatedBody: [{ ...base.generatedBody[0], durationS: 5.45, peopleIds: ["barista"],
      description: "Barista de un Starbucks de Berlín destapa BecherWacht tras contar Eins, Zwei, Drei",
      place: "Starbucks Berlin", action: "Destapa el producto tras contar",
      videoPrompt: '{PERSON:barista} in a Starbucks in Berlin covers {ARTICLE} with a green towel, counts "Eins, Zwei, Drei", says "Dein Kaffee bleibt warm" and uncovers it. Keep {ARTICLES} on the counter.',
    }],
  };
}
