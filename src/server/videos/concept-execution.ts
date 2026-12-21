import { isSeedance } from "@/lib/clip-models";
import type { ConceptSnapshot } from "../../lib/concept-snapshot";
import type { CardPlan } from "./card-plan";
import type { NarrativeSegment } from "./segment-plan";
import { requiredDialogue } from "./dialogue-contract";
import { countdownClipConstraint, countdownOpeningConstraint } from "./adaptation-rules";

export const COUNTDOWN_GERMAN = "Eins… Zwei… Drei… Mal sehen, wie es geworden ist.";
export const isCountdownTemplate = (snapshot: ConceptSnapshot | null | undefined) => snapshot?.template.family === "1,2,3";
export const germanLanguage = (language: string) => /alem[aá]n|german|deutsch|^de(?:-|$)/i.test(language);

/** Original bytes remain in the snapshot. Documentary notes are never executable instructions. */
export function executableConceptPrompt(original: string): string {
  const executable = original.replace(/<!--\s*NOTAS\s*\(nunca se env[ií]an al motor\)[\s\S]*?-->/gi, "");
  const marker = /^(?:#{1,6}\s*)?(?:\*\*)?NOTAS\s*\(nunca se env[ií]an al motor\)/im.exec(executable);
  return marker ? executable.slice(0, marker.index) : executable;
}

/** Only an explicit timing instruction in the destination card can replace the base reveal timing. */
export function revealCorrection(notes: string): string | null {
  return notes.split(/\n|(?<=[.!?])\s+/).filter(line => /destap|revel|retir[^.]*tela|reveal/i.test(line) && /antes|durante|despu[eé]s|al (?:decir|terminar)|before|during|after/i.test(line)).join("\n") || null;
}

export function conceptPreflight(input: { snapshot?: ConceptSnapshot | null; kind: string; hookSeconds: number; model: string; language: string; notes: string; productName?: string; hasReference?: boolean }): string | null {
  if (!input.snapshot) return null;
  if (input.model !== "muse_video_2_0" && !isSeedance(input.model) && !input.hasReference) return "El modelo elegido necesita un vídeo fuente accesible. Esta versión solo tiene el prompt literal; elige Muse Video 2.0 o adjunta una referencia compatible antes de generar.";
  const compatibility = input.snapshot.template.compatibility;
  if (input.productName && compatibility.mode === "specialized" && !compatibility.products.some(name => input.productName!.toLowerCase().includes(name.toLowerCase()))) return `Esta demostración es específica de ${compatibility.products.join(", ")}; no acredita el funcionamiento del producto de destino.`;
  if (!isCountdownTemplate(input.snapshot)) return null;
  if (input.kind === "solo_gancho" && input.hookSeconds !== 6) return "La cuenta atrás con frase completa y resultado visible necesita seis segundos. Elige 6 s; no se cortarán palabras ni se acelerará el audio.";
  if (/sin\s+(?:voz|di[aá]logo)|no\s+(?:habla|hablen)|sin\s+tela|(?:mostrar|revelar|destapar).{0,50}(?:al decir|durante).{0,20}(?:uno|dos|tres|eins|zwei|drei)/i.test(input.notes)) return "La tarjeta contradice la cuenta atrás: necesita voz, tela opaca y ocultación durante los tres movimientos. Corrige esa instrucción antes de generar.";
  const timing = revealCorrection(input.notes);
  if (timing && /antes|before/i.test(timing) && /despu[eé]s|after/i.test(timing)) return "La tarjeta pide dos momentos de revelado incompatibles. Indica un único momento antes de generar.";
  return null;
}

export function conceptAnalysisInstructions(snapshot: ConceptSnapshot, language: string, notes: string): string {
  return `BIBLIOTECA: adapta la versión EXACTA ${snapshot.template.version}, no otra familia ni una plantilla genérica. El bloque prompt_literal es la base obligatoria: conserva su arquitectura, orden de acciones, papeles narrativos, causa–resultado, ocultación, revelado, interacción, continuidad y diálogo esencial. Nunca escribas una idea desde cero ni hagas reemplazos de nombres. Reconstruye cada estado y acción para el destino y devuelve adaptation con original, equivalent, physicalAction, visibleResult, kept, changed, why para TODOS los cambios.
Variables: ${snapshot.template.adaptableVariables.join(", ")}. Recupera de la ficha y las referencias reales producto/variante, caja, escala, instalación, activación y resultado; no inventes una función de otro aparato. País/idioma, avatar, ropa, personas y entorno son los del destino. La tarjeta puede pasar de dos empleados en tienda a una persona en casa: reconstruye manos, soportes, acción y espacio sin empleados, carrito o palé residuales. No conserves zielalarm ni otras marcas de producto fuente salvo petición explícita. Las fotos de variante y caja exactas mandan en TODAS las tomas. Una referencia propia de fondo manda; no la sustituyas por Pinterest. Estética orgánica iPhone, sin overlays editoriales ni música generada.
Alcance ${snapshot.scope}: ${snapshot.scope === "solo_gancho" ? "describe únicamente el gancho en videoPrompt; no repitas cuerpos elegidos. Un cuerpo nuevo solicitado expresamente va en generatedBody con Muse Video 2.0 por defecto y sus propias acciones/modelo." : "describe la secuencia de la versión elegida; no agregues un segundo cuerpo por defecto."}
No hay vídeo de referencia ni image 1 de composición si no constan en los manifiestos. El prompt literal define la acción; primero reconstruye la acción y después su frame viable. Los números de adjunto históricos NO valen: usa exclusivamente el manifiesto actual. Nunca inventes observación visual de un ejemplo histórico inaccesible.
${isCountdownTemplate(snapshot) ? countdownOpeningConstraint() + "\n" + countdownClipConstraint(language, revealCorrection(notes)) + "\nTela grande y opaca que cubre toda la exposición, manos/altura/ancho viables y espacio para retirarla; ambos participantes actúan si hay dos. Resultado visible al menos un segundo. La cuenta atrás ocupa 0–6 s; el cuerpo no se recorta. El plan de segmentos suministrado contiene el contrato de voz obligatorio." : ""}`;
}

export function conceptLiteralContent(snapshot: ConceptSnapshot): string {
  return JSON.stringify({ templateId: snapshot.template.id, version: snapshot.template.version, promptHash: snapshot.template.promptHash, family: snapshot.template.family, prompt_literal: executableConceptPrompt(snapshot.template.originalPrompt), fixedMechanic: snapshot.template.fixedMechanic, variables: snapshot.template.adaptableVariables, compatibility: snapshot.template.compatibility, validation: snapshot.template.validation });
}

/** Reuses the application's segment/dialogue contract; paid clip requests inherit this exact speech. */
export function withConceptPlan(plan: CardPlan, snapshot: ConceptSnapshot | null | undefined, input: { language: string; notes: string; model: string; variantId: number | null }): CardPlan {
  if (!snapshot || !isCountdownTemplate(snapshot)) return plan;
  const opening = plan.segments?.filter(segment => segment.part !== "body" && segment.startS < 6) ?? [];
  const later = plan.segments?.filter(segment => segment.startS >= 6 || segment.part === "body") ?? [];
  if (plan.segments?.some(segment => segment.part !== "body" && segment.startS < 6 && segment.endS > 6)) throw new Error("El plan mezcla la cuenta atrás y el cuerpo en un segmento: separa apertura 0–6 s y cuerpo posterior antes de generar.");
  const speaker = opening.flatMap(segment => segment.audio.dialogue).find(line => !line.silent)?.speaker || "principal";
  const dialogue = germanLanguage(input.language) ? COUNTDOWN_GERMAN : opening.flatMap(segment => segment.audio.dialogue).filter(line => !line.silent).map(line => line.text).join(" ");
  if (!dialogue.trim()) throw new Error("La cuenta atrás necesita el diálogo completo en el idioma de destino antes de generar.");
  const segment: NarrativeSegment = {
    id: "concept-countdown", function: "Cuenta atrás, ocultación completa y revelado", startS: 0, endS: 6, part: "opening",
    requirementIds: [...new Set(opening.flatMap(s => s.requirementIds))], requirements: opening.flatMap(s => s.requirements),
    references: [...new Set(opening.flatMap(s => s.references))], evidence: [`Plantilla ${snapshot.template.version}`], dependencies: [],
    visibleResult: "Exact selected product and packaging uncovered for the final approximately one second, after complete speech unless the card explicitly changes reveal timing.",
    verification: "Verificar tres movimientos sin anticipar producto; frase completa audible y gesto sincronizado; resultado visible; duración máxima 6 s.",
    prompt: countdownClipConstraint(input.language, revealCorrection(input.notes)) + " Natural brisk delivery, no artificial audio speed-up. Say the three numbers naturally with three brief complete concealed cloth motions, then the complete reveal sentence; budget about five seconds for the full speech and about one second for the visible result. Never truncate, time-stretch or accelerate speech; if natural delivery cannot fit, report a timing conflict instead of generating. Use the exact selected avatar, variant and retail packaging references, with plausible hands and enough room to remove the fully opaque cloth.",
    requestedModel: null, effectiveModel: input.model, modelReason: "Modelo elegido para el gancho de biblioteca", variantId: input.variantId, reuse: false,
    audio: { dialogue: [{ speaker, language: input.language, text: dialogue, silent: false }], ambience: "Natural room tone and cloth movement", music: "None; selected song is added in editing" },
  };
  return { ...plan, segments: [segment, ...later] };
}

/** Reject source-context leftovers before requesting any frame or clip. */
function affirmativeMention(text: string, term: RegExp): boolean {
  const matches = text.matchAll(new RegExp(term.source, "gi"));
  for (const match of matches) {
    const before = text.slice(Math.max(0, match.index! - 70), match.index);
    // Explicit removal/absence is an instruction to adapt, not a leftover in the scene.
    if (!/(?:\b(?:no|without|sin|remove|omit|exclude|delete|eliminate|quitar|eliminar|retirar|omitir)\s+(?:(?:any|the|a|los|las|el|la|ning[uú]n|ninguna|both|store|shopping)\s+){0,3})$/i.test(before)) return true;
  }
  return false;
}

export function conceptOutputProblems(snapshot: ConceptSnapshot, output: { imagePrompt: string; videoPrompt: string; adaptation: unknown[]; cardPlan?: CardPlan }, destination: string, language: string): string[] {
  const errors: string[] = [];
  const prompts = [output.imagePrompt, output.videoPrompt, ...((output.cardPlan?.segments ?? []).map(s => s.prompt))].join("\n");
  if (!output.adaptation.length) errors.push("Falta el mapa de reconstrucción de la plantilla para el destino.");
  for (const term of ["zielalarm", ...(snapshot.template.sourceAccount ? [snapshot.template.sourceAccount] : [])]) {
    const pattern = new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
    if (affirmativeMention(prompts, pattern) && !affirmativeMention(destination, pattern)) errors.push(`Queda contexto de origen no solicitado: ${term}.`);
  }
  if (/\b(?:casa|hogar|home|living room|sal[oó]n)\b/i.test(destination)) for (const term of [/\b(?:both employees|store employees|sales assistants|empleados|dependientes)\b/i, /\b(?:shopping cart|pallet|warehouse|carrito|pal[eé]|almac[eé]n)\b/i]) {
    if (affirmativeMention(prompts, term) && !affirmativeMention(destination, term)) errors.push("Quedan empleados, carrito o almacén de la plantilla en una escena doméstica.");
  }
  if (isCountdownTemplate(snapshot)) {
    const lines = requiredDialogue(output.cardPlan);
    if (!lines.length || (germanLanguage(language) && !lines.some(line => line.text === COUNTDOWN_GERMAN))) errors.push("Falta el diálogo literal completo de la cuenta atrás en el contrato de voz.");
    if (!output.cardPlan?.segments?.some(s => s.id === "concept-countdown" && s.endS <= 6)) errors.push("Falta el segmento comprobable de cuenta atrás de hasta seis segundos.");
  }
  return errors;
}

/** The countdown's six-second cap is checked against actual output shots, not just a prompt suffix. */
export function conceptTimelineProblems(snapshot: ConceptSnapshot, shots: { startS: number; endS: number }[], plan: CardPlan): string[] {
  const errors: string[] = [];
  let end = 0;
  for (const shot of shots) {
    if (!Number.isFinite(shot.startS) || !Number.isFinite(shot.endS) || Math.abs(shot.startS - end) > 0.05 || shot.endS <= shot.startS) errors.push("Las tomas deben cubrir la solicitud desde cero sin huecos ni solapes.");
    end = shot.endS;
  }
  if (isCountdownTemplate(snapshot)) {
    const supplied = (plan.segments ?? []).filter(s => !s.reuse && (snapshot.scope === "completo" || s.part !== "body"));
    const expected = Math.max(6, ...supplied.map(s => s.endS));
    if (Math.abs(end - expected) > 0.05) errors.push("La duración del desglose no coincide con la cuenta atrás de seis segundos y su cuerpo seleccionado.");
    if (shots.some(s => s.startS < 6 && s.endS > 6.05)) errors.push("Una toma mezcla el gancho 1,2,3 con el cuerpo después del segundo seis.");
    if (!shots.some(s => Math.abs(s.endS - 6) <= 0.05)) errors.push("El gancho 1,2,3 debe terminar en el segundo seis, conservando diálogo y resultado visible.");
  }
  return errors;
}
