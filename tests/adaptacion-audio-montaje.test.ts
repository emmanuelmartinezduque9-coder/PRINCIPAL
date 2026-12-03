import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import { ownAudioPlan, seedanceJobsFromRequests } from "@/server/videos/audio-propio";
import { requiredDialogue, requireDialogueVerification } from "@/server/videos/dialogue-contract";
import { topazAudioRemuxArgs } from "@/server/videos/montaje-nube";
import { requireSuccessfulEditCheck } from "@/server/videos/edits";

const plan = { segments: [{ startS: 0, endS: 4, audio: { dialogue: [
  { speaker: "policías", language: "de", text: "Was ist das?", silent: false },
  { speaker: "mujer", language: "de", text: "", silent: true },
], ambience: "calle", music: "canción elegida" } }] };

describe("contrato de voz de adaptación hasta el montaje", () => {
  it("6: el silencio de la mujer conserva el diálogo alemán de los policías", () => {
    expect(requiredDialogue(plan)).toEqual([{ speaker: "policías", language: "de", text: "Was ist das?", startS: 0, endS: 4 }]);
  });
  it("9: Topaz conserva la procedencia de audio y el montaje pone la canción debajo de la voz", () => {
    const remux = topazAudioRemuxArgs("topaz.mp4", "original.mp4", "restored.mp4");
    expect(remux).toEqual(expect.arrayContaining(["0:v:0", "1:a:0"]));
    expect(remux.slice(remux.indexOf("-c:a"), remux.indexOf("-c:a")+2)).toEqual(["-c:a", "copy"]);
    const jobs = seedanceJobsFromRequests(["topaz"], [
      { jobId: "original", request: { model: "seedance_2_5" } },
      { jobId: "topaz", request: { model: "topaz_video", medias: [{ value: "original" }] } },
    ]);
    expect(jobs.has("topaz")).toBe(true);
    expect(ownAudioPlan([{ role: "clip", jobId: "topaz", path: "/clip.mp4" }], jobs,
      { song: true, referenceAudio: false, kind: "adaptacion_concepto", dialogueRequired: true }))
      .toEqual({ paths: ["/clip.mp4"], mode: "voz_arriba" });
  });
  it("9: una réplica hablada conserva el clip aunque exista audio de la referencia", () => {
    expect(ownAudioPlan([{ role: "body", jobId: "seedance", path: "/body.mp4" }], new Set(["seedance"]),
      { song: false, referenceAudio: true, kind: "solo_gancho", dialogueRequired: true }))
      .toEqual({ paths: ["/body.mp4"], mode: "sustituir" });
  });
  it("10: música, pista vacía y falta del verificador no satisfacen diálogo", () => {
    for (const result of [null, { ok: true }, { ok: true, bien: false, problemas: ["sin voz en de"] }, { ok: false, bien: true }]) {
      expect(() => requireDialogueVerification(result)).toThrow(/diálogo audible/);
    }
    expect(() => requireDialogueVerification({ ok: true, bien: true })).not.toThrow();
  });
  it("23: informe ausente bloquea; avisos creativos conservan la regla de main", () => {
    expect(() => requireSuccessfulEditCheck(null)).toThrow();
    expect(() => requireSuccessfulEditCheck({ ok: false, avisos: ["Falta la voz requerida"] })).toThrow();
    expect(() => requireSuccessfulEditCheck({ ok: false, avisos: ["El patrón creativo difiere"] })).not.toThrow();
    expect(() => requireSuccessfulEditCheck({ ok: true, avisos: [] })).not.toThrow();
  });
  it("10: el verificador real rechaza pista vacía, idioma erróneo y frase truncada con Whisper simulado", () => {
    const script = `
import ast, json, re, types, unicodedata
source = ast.parse(open('montador/audio_propio.py').read())
function = next(n for n in source.body if isinstance(n, ast.FunctionDef) and n.name == 'verificar_dialogo')
class FakeWhisper:
    pass
fake = types.SimpleNamespace(tiene_audio=lambda _: True, whisper=lambda: FakeWhisper(), leer=lambda _: [1] * 100, MAX_NO_HABLA=0.6)
g = dict(doblar=fake, RATE=10, UMBRAL_SILENCIO_DB=-50, db=lambda _: -15, re=re, unicodedata=unicodedata)
exec(compile(ast.Module(body=[function], type_ignores=[]), '<actual-verifier>', 'exec'), g)
r = [dict(startS=0, endS=4, language='de', speaker='policía', text='Was ist das?')]
results = []
for phrases in [[], [dict(no_habla=0, texto='What is that?', idioma='en', prob=0.99)], [dict(no_habla=0, texto='Was ist', idioma='de', prob=0.99)], [dict(no_habla=0, texto='Was ist das?', idioma='de', prob=0.99)]]:
    fake.frases = lambda *_, phrases=phrases: phrases
    results.append(g['verificar_dialogo']('final.mp4', r)['bien'])
fake.tiene_audio = lambda _: False
results.append(g['verificar_dialogo']('final.mp4', r)['bien'])
print(json.dumps(results))
`;
    expect(JSON.parse(execFileSync("python3", ["-B", "-c", script], { encoding: "utf8" }))).toEqual([false, false, false, true, false]);
  });
  it("20: procedencia ajena o ciclos no aportan voz a un Topaz", () => {
    expect(seedanceJobsFromRequests(["ajeno"], [{ jobId: "propio", request: { model: "seedance_2_5" } }]).size).toBe(0);
    expect(seedanceJobsFromRequests(["ciclo"], [{ jobId: "ciclo", request: { model: "topaz_video", medias: [{ value: "ciclo" }] } }]).size).toBe(0);
  });
});
