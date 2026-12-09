import { ElevenLabsUnknownOutcomeError, type ElevenLabsPort, type SpeechEnergy, type SpeechRequest } from "./port";

/** Voces de la biblioteca de ElevenLabs por género y energía (las de siempre sin energía: Rachel y Adam). */
export const SPEECH_VOICES = {
  mujer: { siempre: "21m00Tcm4TlvDq8ikWAM", alta: "cgSgspJ2msm6clMCkdW9", normal: "EXAVITQu4vr4xnSDxMaL", calma: "EXAVITQu4vr4xnSDxMaL" },
  hombre: { siempre: "pNInz6obpgDQGcFmaJgB", alta: "TX3LPaxmHKxFdv7VOQHJ", normal: "TX3LPaxmHKxFdv7VOQHJ", calma: "pNInz6obpgDQGcFmaJgB" },
} as const;

/**
 * Voces nativas por idioma (ISO 639-1 → género → id de voz), configuradas en `ELEVENLABS_VOCES`, p. ej.
 * `{"de":{"mujer":"<id>","hombre":"<id>"}}`. Rachel y Adam son voces inglesas: leyendo alemán suenan con acento (vídeo
 * 298, «Lach schallend» clasificado como inglés). Los ids de cada idioma los elige el dueño una vez.
 */
export function nativeVoices(raw: string | undefined = process.env.ELEVENLABS_VOCES): Record<string, Partial<Record<"mujer" | "hombre", string>>> {
  if (!raw?.trim()) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object") return {};
    return Object.fromEntries(Object.entries(parsed as Record<string, unknown>).flatMap(([lang, byGender]) => {
      if (!byGender || typeof byGender !== "object") return [];
      const voices = Object.fromEntries(Object.entries(byGender as Record<string, unknown>).filter(([g, id]) => (g === "mujer" || g === "hombre") && typeof id === "string" && /^[A-Za-z0-9]{10,40}$/.test(id)));
      return Object.keys(voices).length ? [[lang.trim().toLowerCase().slice(0, 2), voices]] : [];
    }));
  } catch { return {}; }
}

export function speechVoice(input: Pick<SpeechRequest, "gender" | "energy" | "languageCode">, natives = nativeVoices()): string {
  const native = input.languageCode ? natives[input.languageCode.trim().toLowerCase().slice(0, 2)]?.[input.gender] : undefined;
  if (native) return native;
  const voices = SPEECH_VOICES[input.gender];
  return input.energy ? voices[input.energy] : voices.siempre;
}

/** Ajustes de la voz: menos estabilidad y más estilo cuanta más energía (más rango emocional, según ElevenLabs). */
export function speechSettings(energy?: SpeechEnergy) {
  if (energy === "alta") return { stability: 0.3, similarity_boost: 0.75, style: 0.75, use_speaker_boost: true };
  if (energy === "calma") return { stability: 0.6, similarity_boost: 0.75, style: 0.15, use_speaker_boost: true };
  if (energy === "normal") return { stability: 0.45, similarity_boost: 0.75, style: 0.4, use_speaker_boost: true };
  return { stability: 0.4, similarity_boost: 0.8, style: 0.5 };
}

const BASE = "https://api.elevenlabs.io/v1/dubbing";
export function createElevenLabsPort(options: { apiKey?: string; fetch?: typeof fetch } = {}): ElevenLabsPort {
  const request = async (suffix: string, init: RequestInit = {}) => {
    const key = options.apiKey ?? process.env.ELEVENLABS_API_KEY;
    if (!key) throw new Error("Falta ELEVENLABS_API_KEY");
    let response: Response;
    try {
      response = await (options.fetch ?? fetch)(BASE + suffix, {
        ...init, headers: { "xi-api-key": key }, signal: AbortSignal.timeout(120_000), redirect: "error",
      });
    } catch {
      if (init.method === "POST") throw new ElevenLabsUnknownOutcomeError();
      throw new Error("No se pudo conectar con ElevenLabs");
    }
    if (!response.ok) {
      if (init.method === "POST" && response.status >= 500) throw new ElevenLabsUnknownOutcomeError();
      throw new Error(`ElevenLabs HTTP ${response.status}`);
    }
    return response;
  };
  return {
    async submitDubbing(_userId, input) {
      const form = new FormData();
      form.append("file", new Blob([new Uint8Array(input.bytes)], { type: input.contentType }), input.filename);
      for (const [key, value] of Object.entries({
        target_lang: input.targetLanguage, source_lang: "auto", num_speakers: "0",
        watermark: "false", drop_background_audio: "true",
      })) form.append(key, value);
      const response = await request("", { method: "POST", body: form });
      try {
        const data = await response.json();
        if (typeof data.dubbing_id !== "string" || !data.dubbing_id) throw new Error();
        return { dubbingId: data.dubbing_id };
      } catch { throw new ElevenLabsUnknownOutcomeError(); }
    },
    async status(_userId, id, pollSeconds = 15) {
      if (pollSeconds > 0) await new Promise((resolve) => setTimeout(resolve, Math.min(pollSeconds, 15) * 1000));
      const response = await request("/" + encodeURIComponent(id));
      try {
        const data = await response.json();
        if (typeof data.status !== "string") throw new Error();
        return data.status === "dubbed" ? "dubbed" : data.status === "failed" ? "failed" : "processing";
      } catch { throw new Error("Respuesta de estado de ElevenLabs inválida"); }
    },
    async speech(_userId, input) {
      const key = options.apiKey ?? process.env.ELEVENLABS_API_KEY;
      if (!key) throw new Error("Falta ELEVENLABS_API_KEY");
      // Voces de la biblioteca de ElevenLabs con el modelo multilingüe: hablan el idioma del texto. Sin energía, las de
      // siempre (Adam y Rachel); con energía (rehacer la voz de un doblaje), una voz expresiva del género pedido.
      const voice = speechVoice(input);
      const response = await (options.fetch ?? fetch)(`https://api.elevenlabs.io/v1/text-to-speech/${voice}?output_format=mp3_44100_128`, {
        method: "POST",
        headers: { "xi-api-key": key, "content-type": "application/json" },
        body: JSON.stringify({
          text: input.text,
          model_id: "eleven_multilingual_v2",
          ...(input.languageCode ? { language_code: input.languageCode } : {}),
          voice_settings: speechSettings(input.energy),
        }),
        signal: AbortSignal.timeout(120_000),
        redirect: "error",
      }).catch(() => { throw new Error("No se pudo conectar con ElevenLabs"); });
      if (!response.ok) throw new Error(`ElevenLabs HTTP ${response.status}`);
      return new Uint8Array(await response.arrayBuffer());
    },
    async audio(_userId, id, language) {
      const response = await request("/" + encodeURIComponent(id) + "/audio/" + encodeURIComponent(language));
      try { return new Uint8Array(await response.arrayBuffer()); }
      catch { throw new Error("No se pudo descargar el audio de ElevenLabs"); }
    },
  };
}
