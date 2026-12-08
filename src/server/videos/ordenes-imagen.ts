import type { CardPlan } from "@/server/videos/card-plan";

/**
 * Las órdenes de la tarjeta que tienen que verse en la imagen inicial y que el prompt aún no lleva.
 *
 * Auditoría del 08/12/2026: «los 3 hombres… sean musulmanes» (vídeo 122) y «busca un avatar negra» (vídeo 116) no
 * llegaron al prompt de la imagen y él la rechazó («te pedí que…», «no es lo que pedí»). El plan de la tarjeta solo
 * pasaba a la imagen las órdenes marcadas con la fase «imagen»; si el redactor del plan marcaba una orden de personas
 * solo como «desglose» o «clip», nadie la comprobaba antes de enviar la imagen.
 *
 * No es una regla nueva: son órdenes que él escribió en la tarjeta. Solo se asegura que llegan, literales, al prompt.
 */

const strip = (text: string) => text.toLocaleLowerCase("es").normalize("NFKD").replace(/\p{M}/gu, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** ¿Habla la orden de quién sale o de su aspecto (origen, religión, edad, ropa, cuerpo)? */
export function isPeopleOrder(text: string): boolean {
  return /\b(?:personas?|gente|hombres?|mujer(?:es)?|chic[oa]s?|nin[oa]s?|bebes?|senor(?:a|es|as)?|abuel[oa]s?|madres?|padres?|mama|papa|pareja|amig[oa]s?|avatar(?:es)?|protagonistas?|actor(?:es)?|actriz|personaje humano|oficinistas?|ciclistas?|musulman\w*|cristian\w*|judi[oa]s?|arabes?|turc[oa]s?|african\w*|asiatic\w*|latin[oa]s?|negr[oa]s?|rubi[oa]s?|moren[oa]s?|pelirroj[oa]s?|edad|anos|jovenes?|embarazada|panza|barriga|barba|bigote|pelo|cabello|peinado|ropa|vestid[oa]s?|camis\w*|jersey|chaqueta|delantal|uniforme|casco|gafas|hijab|velo|panuelo)\b/u.test(strip(text));
}

/** Las órdenes del plan que mandan sobre la imagen: las de la fase «imagen» y las de personas de desglose o clip. */
export function imageOrders(plan: CardPlan | null | undefined): CardPlan["orders"] {
  return (plan?.orders ?? []).filter((order) =>
    order.phases.includes("imagen") || (isPeopleOrder(order.text) && order.phases.some((phase) => phase === "desglose" || phase === "clip")));
}

/**
 * El bloque que hay que añadir al prompt de la imagen con las órdenes que no lleva literalmente (vacío si están
 * todas). Se comprueba sobre el texto final, justo antes de enviarlo: no gasta créditos ni llama a ningún modelo.
 */
export function missingImageOrders(prompt: string, plan: CardPlan | null | undefined): string {
  const text = strip(prompt);
  const missing = imageOrders(plan).filter((order) => !text.includes(strip(order.text)));
  if (!missing.length) return "";
  return `\n\nÓRDENES DE LA TARJETA QUE TIENEN QUE VERSE EN ESTA IMAGEN (las escribió el dueño; mandan sobre la referencia y sobre cualquier regla genérica). Las de personas valen para quien aparezca en esta imagen y no añaden a nadie que entre después:\n${missing.map((order) => `${order.id}. ${order.text}\nComprobar: ${order.verification}`).join("\n")}`;
}
