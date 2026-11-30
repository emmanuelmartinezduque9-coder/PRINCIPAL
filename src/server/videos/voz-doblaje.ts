import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import type { ElevenLabsPort, SpeechEnergy } from "@/connectors/elevenlabs";
import type { VoiceDirection } from "@/db/schema";
import { textPart } from "@/llm/content";
import { getGateway, type LlmGateway } from "@/llm/gateway";

/**
 * La voz del doblaje tiene que ser la del hablante de la referencia (orden de Emmanuel, 30/11/2026; vídeo 165 de EisWerk:
 * una mujer gritando de alegría salió como un hombre susurrando).
 *
 * Causa medida en el 165: lo que se envió a ElevenLabs era la voz de la mujer, limpia (tono medio 275 Hz), pero su doblaje
 * clona la voz a partir de esos 3 s gritados y sacados de la música, y devolvió una voz sin tono (susurrada). La API de
 * doblaje no deja elegir la voz de cada hablante (solo `disable_voice_cloning`, que coge una «parecida» de la biblioteca y
 * gasta huecos de voces). Por eso:
 *
 * 1. Tras cada doblaje se mide el tono de cada frase en la referencia y en el doblaje (`doblar.py voces`, pYIN).
 * 2. Si el doblaje cambió el género o salió susurrado, o si quien revisa pidió otra voz en «¿Qué quieres cambiar?»
 *    (`edit_override.voz`), esa frase se rehace con ElevenLabs texto a voz: el texto traducido por Claude (natural, de
 *    la misma duración), una voz del género de la referencia (o el pedido) y la energía de la referencia (o la pedida).
 *    Se coloca en su ventana (`doblar.py colocar`), acelerada si no cabe. Cuesta ~1 crédito por carácter (una frase
 *    corta ≈ 50), frente a ~3.000 créditos por minuto de un doblaje nuevo.
 * 3. Se vuelve a medir: si sigue sin cuadrar, se dice en las notas (nunca se da por arreglado).
 */

export interface VoiceMeasure {
  f0: number | null;
  con_tono: number;
  db: number;
  genero: "mujer" | "hombre" | null;
  susurro: boolean;
}

export interface VoiceWindow {
  desde: number;
  hasta: number;
  original: VoiceMeasure | null;
  doblada: VoiceMeasure | null;
  mal: string[];
}

export interface VoiceFixInput {
  videoId: number;
  userId: number;
  dir: string;
  stems: string;
  /** La voz doblada entera (la de ElevenLabs, sola). */
  dub: string;
  /** Ventanas de diálogo [desde, hasta] (s). */
  windows: Array<[number, number]>;
  /** Las frases originales (con `tipo`) para traducir el texto de cada ventana. */
  phrases: Array<{ desde: number; hasta: number; texto: string; tipo?: string }>;
  target: { code: string; name: string; iso6391: string };
  directions: VoiceDirection[];
  doblar: (args: string[]) => Promise<{ ok: boolean; error?: string } & Record<string, unknown>>;
  elevenlabs: ElevenLabsPort;
  gateway?: LlmGateway;
  notes: string[];
}

export interface VoiceFixResult {
  /** La voz nueva (WAV) si se rehízo alguna frase; `null` si el doblaje ya valía. */
  file: string | null;
  /** Caracteres enviados a texto a voz (≈ créditos de ElevenLabs). */
  characters: number;
  /** Lo que se hizo, para guardarlo en el doblaje. */
  record: Array<{ desde: number; hasta: number; motivo: string; texto: string; genero: string; energia: string; antes: VoiceMeasure | null; despues: VoiceMeasure | null; original: VoiceMeasure | null }>;
  /** Indicaciones que no se pudieron cumplir (se dicen, no se dan por hechas). */
  failed: string[];
}

/** Clave de las indicaciones: un doblaje hecho con otras (o sin ellas) no se reutiliza. */
export function directionsKey(directions: VoiceDirection[]): string {
  return directions.length ? crypto.createHash("sha256").update(JSON.stringify(directions)).digest("hex").slice(0, 16) : "";
}

/**
 * Une las ventanas que se solapan (Whisper parte una exclamación en dos frases solapadas: vídeo 165). Las que solo se
 * tocan no: pueden ser dos personas (revisión de Codex).
 */
export function mergeWindows(windows: Array<[number, number]>, gap = 0): Array<[number, number]> {
  const sorted = [...windows].sort((a, b) => a[0] - b[0]);
  const out: Array<[number, number]> = [];
  for (const [a, b] of sorted) {
    const last = out[out.length - 1];
    if (last && a < last[1] + gap) last[1] = Math.max(last[1], b);
    else out.push([a, b]);
  }
  return out;
}

/** La indicación que vale para el hablante de una ventana (por el género de su voz en la referencia). */
export function directionFor(directions: VoiceDirection[], speaker: "mujer" | "hombre" | null): VoiceDirection | null {
  const latest = [...directions].reverse();
  return (
    (speaker ? latest.find((d) => d.hablante === speaker) : undefined) ??
    latest.find((d) => d.hablante === "todos") ??
    // Sin saber quién habla y con una sola indicación, es la suya.
    (!speaker && directions.length === 1 ? directions[0] : null)
  );
}

const lineSchema = z.object({
  lineas: z.array(z.object({ n: z.number().int().min(1), texto: z.string().min(1).max(300), energia: z.enum(["alta", "normal", "calma"]) })).max(20),
});

/** Claude traduce cada ventana para decirla en voz alta y juzga la energía de la referencia. */
async function linesFor(
  input: VoiceFixInput,
  pending: Array<{ desde: number; hasta: number; original: VoiceMeasure | null; textos: string[]; notas: string }>,
): Promise<z.infer<typeof lineSchema>["lineas"]> {
  const listing = pending
    .map((p, i) =>
      [
        `${i + 1}. ${p.desde.toFixed(2)}–${p.hasta.toFixed(2)} s (${(p.hasta - p.desde).toFixed(1)} s): «${p.textos.join(" ")}»`,
        p.original ? `   voz de la referencia: tono medio ${p.original.f0 ?? "?"} Hz, volumen ${p.original.db} dB, ${Math.round(p.original.con_tono * 100)} % con tono` : "",
        p.notas ? `   indicaciones de quien lo revisa: ${p.notas}` : "",
      ].filter(Boolean).join("\n"),
    )
    .join("\n");
  const answer = await (input.gateway ?? getGateway()).call<z.infer<typeof lineSchema>>({
    tier: "medium",
    stepKey: `montaje:${input.videoId}:voz:${crypto.createHash("sha256").update(listing).digest("hex").slice(0, 16)}`,
    userId: input.userId,
    productId: null,
    rules: [],
    instructions: [
      `Escribes lo que dirá en voz alta, en ${input.target.name}, cada frase del diálogo de un anuncio corto de redes (se genera con texto a voz y se coloca en el mismo sitio que el original).`,
      `texto: la traducción natural y coloquial al ${input.target.name}, como lo diría una persona de allí, con el mismo sentido y más o menos la misma duración (que quepa en los segundos de la frase). Con la puntuación que transmite la emoción (¡exclamaciones!, puntos suspensivos…), sin acotaciones ni etiquetas.`,
      "energia: la de la voz original («alta»: gritando de alegría o muy emocionada; «normal»; «calma»: tranquila, íntima). Si quien lo revisa pide una, manda la suya.",
      "Responde solo con el JSON pedido, una línea por frase (n).",
    ].join("\n"),
    content: [textPart(listing)],
    maxTokens: 1_500,
    schema: lineSchema,
  });
  return answer.data?.lineas ?? [];
}

const measure = async (input: VoiceFixInput, file: string, windows: Array<[number, number]>): Promise<VoiceWindow[] | null> => {
  const r = await input.doblar(["voces", input.stems, "--doblaje", file, "--ventanas", ...windows.map(([a, b]) => `${a}:${b}`)]);
  return r.ok && Array.isArray(r.ventanas) ? (r.ventanas as VoiceWindow[]) : null;
};

/** Revisa la voz doblada y rehace con texto a voz las frases que lo necesitan (ver arriba). Nunca lanza. */
export async function fixDubbedVoice(input: VoiceFixInput): Promise<VoiceFixResult> {
  const result: VoiceFixResult = { file: null, characters: 0, record: [], failed: [] };
  const windows = mergeWindows(input.windows);
  if (!windows.length) return result;
  const before = await measure(input, input.dub, windows);
  if (!before) {
    // Sin medida no se sabe quién habla: solo se rehace si lo pidió quien lo revisa (con su género).
    if (!input.directions.length) return result;
  }
  const pending: Array<{ desde: number; hasta: number; original: VoiceMeasure | null; antes: VoiceMeasure | null; textos: string[]; notas: string; genero: "mujer" | "hombre" | null; energia: SpeechEnergy | null; motivo: string }> = [];
  for (const [i, [a, b]] of windows.entries()) {
    const m = before?.[i] ?? null;
    const speaker = m?.original?.genero ?? null;
    const direction = directionFor(input.directions, speaker);
    const reasons = [...(m?.mal ?? [])];
    if (direction) reasons.unshift("pedido en «¿Qué quieres cambiar?»");
    if (!reasons.length) continue;
    const textos = input.phrases
      .filter((f) => (f.tipo ?? "habla") === "habla" && f.desde < b && a < f.hasta && !f.texto.startsWith("("))
      .sort((x, y) => x.desde - y.desde)
      .map((f) => f.texto.trim());
    if (!textos.length) continue;
    const genero = direction?.genero ?? speaker;
    if (!genero) {
      result.failed.push(`No se sabe si quien habla en ${a}–${b} s es hombre o mujer: su voz no se rehízo`);
      continue;
    }
    pending.push({ desde: a, hasta: b, original: m?.original ?? null, antes: m?.doblada ?? null, textos, notas: direction?.notas ?? "", genero, energia: direction?.energia ?? null, motivo: reasons.join("; ") });
  }
  if (!pending.length) return result;

  let lines: z.infer<typeof lineSchema>["lineas"];
  try {
    lines = await linesFor(input, pending);
  } catch (error) {
    result.failed.push(`No se pudo escribir la frase nueva con Claude (${error instanceof Error ? error.message : String(error)}): la voz no se rehízo`);
    return result;
  }
  const clips: string[] = [];
  const done: typeof pending = [];
  const said: string[] = [];
  const energies: SpeechEnergy[] = [];
  for (const [i, p] of pending.entries()) {
    const line = lines.find((l) => l.n === i + 1);
    if (!line) {
      result.failed.push(`Claude no dio la frase para ${p.desde}–${p.hasta} s: su voz no se rehízo`);
      continue;
    }
    const energy = p.energia ?? line.energia;
    try {
      const audio = await input.elevenlabs.speech(input.userId, { text: line.texto, gender: p.genero!, energy, languageCode: input.target.iso6391 });
      const file = path.join(input.dir, `voz-nueva-${i + 1}.mp3`);
      await fs.writeFile(file, audio);
      clips.push(`${file}=${p.desde}:${p.hasta}`);
      result.characters += line.texto.length;
      done.push(p);
      said.push(line.texto);
      energies.push(energy);
    } catch (error) {
      result.failed.push(`ElevenLabs no pudo decir «${line.texto}» (${error instanceof Error ? error.message : String(error)}): esa voz no se rehízo`);
    }
  }
  if (!clips.length) return result;
  const out = path.join(input.dir, "voz-rehecha.wav");
  const placed = await input.doblar(["colocar", out, ...clips, "--base", input.dub]);
  if (!placed.ok) {
    result.failed.push(`No se pudo colocar la voz nueva (${placed.error ?? "sin detalle"})`);
    return result;
  }
  const after = await measure(input, out, done.map((p): [number, number] => [p.desde, p.hasta]));
  for (const [i, p] of done.entries()) {
    const now = after?.[i]?.doblada ?? null;
    result.record.push({ desde: p.desde, hasta: p.hasta, motivo: p.motivo, texto: said[i], genero: p.genero!, energia: energies[i], antes: p.antes, despues: now, original: p.original });
    if (now && (now.susurro || (now.genero && now.genero !== p.genero))) {
      result.failed.push(`La voz nueva de ${p.desde}–${p.hasta} s sigue sin cuadrar (${now.genero ?? "sin género claro"}, ${Math.round(now.con_tono * 100)} % con tono)`);
    }
  }
  result.file = out;
  return result;
}
