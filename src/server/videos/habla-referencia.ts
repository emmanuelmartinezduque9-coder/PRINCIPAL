/**
 * Lo que se DICE en la referencia, para que el clip lo diga (lote 119 de EisGrinch, vídeos 444 y 446, 14/12/2026).
 *
 * Antes nadie escuchaba la referencia al hacer el desglose: el plan de la tarjeta solo leía la tarjeta, así que una
 * réplica cuyo gancho es «Eins, zwei, drei – mal sehen, wie es geworden ist» salía con `dialogue: []`. Wan y Seedance
 * generan su propio audio y, sin la frase escrita, la persona balbuceaba algo sin sentido («Das ist ein Schuss…») y el
 * montaje lo dejaba bajo la canción. Ahora se transcribe el audio de la referencia (Whisper, `doblar.py transcribir`),
 * se separa habla de canto (`classifySpeechDetailed`), se pasa al idioma del anuncio y queda en el plan como
 * `referenceDialogue`: el prompt del clip la exige palabra por palabra y el montaje la trata como diálogo obligatorio
 * (voz por encima de la canción y comprobación de voz).
 */
import crypto from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema } from "@/db/client";
import { runStep, type JobContext } from "@/jobs/steps";
import { getGateway, type LlmGateway } from "@/llm/gateway";
import { runProgram } from "@/server/media/programs";
import { isWan, SEEDANCE } from "@/lib/clip-models";
import { languageCode, otherLanguage, spokenText, type RequiredDialogue } from "@/server/videos/dialogue-contract";

/** Lo que tarda como mucho Whisper sobre una referencia (≤ 45 s de audio). */
const TRANSCRIBE_TIMEOUT_MS = 10 * 60_000;

export interface HeardPhrase { desde: number; hasta: number; texto: string; idioma?: string | null }

/**
 * ¿Hay que escuchar la referencia? Solo cuando el clip genera su propio audio (Wan, Happy Wan, Seedance) y nada más
 * pone ya la frase: «desde cero» y los conceptos llevan su diálogo propio, y un plan que ya trae diálogo manda.
 */
export function hearsReference(input: { kind: string; model: string; hasConcept: boolean; planHasDialogue: boolean; hasReference: boolean }): boolean {
  if (!input.hasReference || input.hasConcept || input.planHasDialogue) return false;
  if (input.kind === "desde_cero") return false;
  return isWan(input.model) || input.model === SEEDANCE;
}

const translationSchema = z.object({ texts: z.array(z.string()) });

export interface ReferenceDialogueDeps {
  transcribe?: (file: string) => Promise<HeardPhrase[] | null>;
  classify?: (phrases: HeardPhrase[]) => Promise<Array<{ kind: "habla" | "canto" }> | null>;
  audio?: { data: Buffer; mime: string } | null;
}

/**
 * Las frases habladas de la referencia, ya en el idioma del anuncio y con los cambios de la tarjeta (p. ej. «Eiswerk»
 * dicho pasa a «EisGrinch»). `[]` si nadie habla o solo se canta. Un fallo de Whisper o del clasificador se lanza:
 * no se adivina si había diálogo.
 */
export async function referenceDialogue(
  ctx: JobContext,
  input: { videoId: number; language: string; cardText: string; productName: string },
  gateway?: LlmGateway,
  deps: ReferenceDialogueDeps = {},
): Promise<RequiredDialogue[]> {
  const audio = deps.audio !== undefined ? deps.audio : (await getDb()
    .select({ data: schema.videoReferenceAudio.data, mime: schema.videoReferenceAudio.mime })
    .from(schema.videoReferenceAudio)
    .where(eq(schema.videoReferenceAudio.videoId, input.videoId)))[0] ?? null;
  if (!audio) return [];
  const hash = crypto.createHash("sha256").update(audio.data).update(input.language).update(input.cardText).digest("hex").slice(0, 16);
  const key = `video.habla-referencia:v1:${input.videoId}:${hash}`;
  return runStep(ctx, key, async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "habla-ref-"));
    try {
      const file = path.join(dir, audio.mime === "audio/mpeg" ? "referencia.mp3" : audio.mime === "audio/wav" ? "referencia.wav" : "referencia.m4a");
      await fs.writeFile(file, audio.data);
      const heard = await (deps.transcribe ?? ((f) => transcribe(f, dir)))(file);
      if (!heard) throw new Error("No se pudo transcribir la referencia para saber qué se dice en ella.");
      const phrases = heard.map((f) => ({ ...f, texto: spokenText(f.texto) })).filter((f) => f.texto);
      if (!phrases.length) return [];
      const kinds = await (deps.classify ?? ((list) => classify(input.videoId, ctx.userId, list, gateway)))(phrases);
      if (!kinds || kinds.length !== phrases.length) throw new Error("No se pudo distinguir el diálogo del canto en la referencia.");
      const speech = phrases.filter((_, i) => kinds[i].kind === "habla");
      if (!speech.length) return [];
      const target = languageCode(input.language) || input.language;
      const texts = await inAdLanguage(speech, target, input, ctx, gateway ?? getGateway());
      return speech.map((f, i): RequiredDialogue => ({
        speaker: "principal",
        language: target,
        text: spokenText(texts[i]),
        startS: Math.round(f.desde * 100) / 100,
        endS: Math.round(f.hasta * 100) / 100,
      })).filter((line) => line.text);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
}

/** Whisper con el mismo programa del doblaje (`montador/doblar.py transcribir`). */
async function transcribe(file: string, dir: string): Promise<HeardPhrase[] | null> {
  const montadorDir = path.join(process.cwd(), "montador");
  const python = process.env.REA_VIDEO_PYTHON || process.env.MONTADOR_PYTHON || "python3";
  const out = path.join(dir, "transcribir.json");
  const keep = ["PATH", "HOME", "LANG", "LC_ALL", "TMPDIR", "PYTHONPATH", "UV_CACHE_DIR", "XDG_CACHE_HOME", "MPLCONFIGDIR", "WHISPER_MODELS"];
  const env: Record<string, string> = { PYTHONDONTWRITEBYTECODE: "1", NUMBA_CACHE_DIR: path.join(dir, "numba"), OMP_NUM_THREADS: "4", OPENBLAS_NUM_THREADS: "4" };
  for (const name of keep) if (process.env[name]) env[name] = process.env[name]!;
  await runProgram(python, ["-B", path.join(montadorDir, "doblar.py"), "--resultado", out, "transcribir", file], {
    cwd: montadorDir,
    timeoutMs: TRANSCRIBE_TIMEOUT_MS,
    env: env as unknown as NodeJS.ProcessEnv,
  });
  try {
    const result = JSON.parse(await fs.readFile(out, "utf8")) as { ok?: boolean; idioma?: string; frases?: HeardPhrase[] };
    if (!result.ok) return null;
    return (result.frases ?? []).map((f) => ({ desde: f.desde, hasta: f.hasta, texto: f.texto, idioma: f.idioma ?? result.idioma ?? null }));
  } catch {
    return null;
  }
}

async function classify(videoId: number, userId: number, phrases: HeardPhrase[], gateway?: LlmGateway) {
  const { classifySpeechDetailed } = await import("@/server/videos/doblaje");
  const list = phrases.map((f) => ({ desde: f.desde, hasta: f.hasta, texto: f.texto, idioma: f.idioma ?? null, prob: 0, no_habla: 0, confianza: 0, pista: "voz" }));
  return classifySpeechDetailed({ videoId, gateway }, userId, null, list as never, []);
}

/**
 * Cada frase en el idioma del anuncio, como la diría alguien de allí, con los cambios de la tarjeta (marca, tienda). Si
 * ya está en ese idioma y no hay tarjeta, se queda tal cual.
 */
async function inAdLanguage(speech: HeardPhrase[], target: string, input: { cardText: string; productName: string }, ctx: JobContext, gateway: LlmGateway): Promise<string[]> {
  const foreign = speech.some((f) => !f.idioma || otherLanguage(f.idioma, target));
  if (!foreign && !input.cardText.trim()) return speech.map((f) => f.texto);
  const response = await gateway.call({
    tier: "medium",
    stepKey: `video.habla-referencia:idioma:${crypto.createHash("sha256").update(JSON.stringify([speech.map((f) => f.texto), target, input.cardText])).digest("hex").slice(0, 16)}`,
    userId: ctx.userId,
    productId: ctx.productId ?? null,
    rules: [],
    maxTokens: 2000,
    schema: translationSchema,
    instructions: `Son las frases que dice en voz alta la persona del vídeo de referencia de un anuncio del producto «${input.productName}». Devuelve cada una en el idioma «${target}» (ISO 639-1), tal como la diría una persona nativa, con el mismo sentido, el mismo tono y los mismos números (una cuenta atrás sigue siendo una cuenta atrás). Si ya está en ese idioma, déjala igual salvo errores evidentes de transcripción. Aplica solo los cambios de lo dicho que pida la tarjeta del dueño (p. ej. otro nombre de marca o de tienda); no añadas frases ni palabras. Devuelve texts en el mismo orden, una por frase, solo las palabras dichas.`,
    content: JSON.stringify({ frases: speech.map((f) => f.texto), tarjeta: input.cardText }),
  });
  const texts = translationSchema.parse(response.data).texts;
  if (texts.length !== speech.length) throw new Error("La traducción de lo que se dice en la referencia no devolvió todas las frases.");
  return texts;
}

/** Las frases de la referencia escritas para el prompt del clip (el modelo genera la voz y mueve los labios). */
export function referenceDialoguePrompt(lines: RequiredDialogue[] | undefined, range?: { startS: number; endS: number }): string {
  const selected = (lines ?? []).filter((line) => !range || (line.startS < range.endS && line.endS > range.startS));
  if (!selected.length) return "";
  return `\n\nSPOKEN DIALOGUE — MANDATORY. The person speaks on camera as in the source, with natural lip-sync and a clearly audible voice, in language "${selected[0].language}". Say these exact words at these times, nothing else, no other language, no invented words:\n${selected.map((line) => `${line.startS.toFixed(1)}–${line.endS.toFixed(1)} s: "${line.text}"`).join("\n")}\nOutside these lines nobody speaks.`;
}
