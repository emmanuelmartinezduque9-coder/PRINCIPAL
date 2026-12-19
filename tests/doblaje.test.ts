import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createFakeHiggsfield, type FakeHiggsfield } from "@/connectors/higgsfield/fake";
import { ElevenLabsUnknownOutcomeError } from "@/connectors/elevenlabs";
import { createFakeElevenLabs, type FakeElevenLabs } from "@/connectors/elevenlabs/fake";
import { getDb, schema } from "@/db/client";
import { stopWorker } from "@/jobs/boss";
import type { LlmCall, LlmGateway, LlmResult } from "@/llm/gateway";
import { LocalStore, setObjectStoreForTests } from "@/lib/object-store";
import type { AuthUser } from "@/server/auth";
import { uploadSong } from "@/server/songs";

import { DUB_UNKNOWN, lyricFragments, MIX_VERSION, requireRedub } from "@/server/videos/doblaje";
import { recheckDubbedEdits, reclassifyDubbedEdits, redubTodaysEdits, remountDubbedWithoutEdit, startEdit, type EditSpec } from "@/server/videos/edits";
import { createBatch } from "@/server/videos/batches";
import { claimRun, runEdit, type MontajeDeps } from "@/server/videos/montaje-nube";
import { createVideo, getVideoFor, updateVideoChoices, videoView, type Video } from "@/server/videos/videos";
import { makeProduct, makeUser, motionTransferByDefault } from "./helpers/fixtures";
import { truncateAll } from "./helpers/global-setup";
import { makeSampleAudio } from "./helpers/sample-audio";
import { makeSampleVideo } from "./helpers/sample-video";

/**
 * «Traducir el diálogo al alemán» (`doblaje.ts`, copia del método de Codex del 19/11/2026): la opción
 * en la tarjeta y en el lote, y el montaje en la nube con ElevenLabs simulado, un `doblar.py` de
 * prueba (separar/mezclar) y un montador de prueba que apunta qué audio recibió. `doblar.py` de
 * verdad tiene sus pruebas en Python (`montador/test_doblar.py`), que también se lanzan aquí.
 */

vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }), headers: async () => new Headers() }));

const CLIP = "https://d1abc.cloudfront.net/clip.mp4";
const ORIGINAL = Buffer.from("AUDIO-ORIGINAL-INGLES");

/** Montador de prueba: copia el clip y devuelve en sus avisos el principio del «Audio original» que recibió. */
const FAKE_MONTADOR = `
import json, shutil, sys
from pathlib import Path
spec = json.loads(Path(sys.argv[1]).read_text())
work = Path(sys.argv[2])
ref = (spec.get('referenceAudio') or {}).get('path')
audio = Path(ref).read_bytes()[:30].decode('utf8', 'replace') if ref else 'ninguno'
shutil.copy(spec['clips'][0]['path'], work / 'salida.mp4')
import os
if spec.get('song'):
    # Con canción: el plan aplicado (el gancho desde el principio de la referencia) para colocar la voz encima.
    (work / 'revision').mkdir(exist_ok=True)
    (work / 'revision' / 'salida - plan-aplicado.json').write_text(json.dumps({'frames': 300, 'duration_s': 10, 'planos': [
        {'role': 'hook', 'in_frame': 0, 'out_frame': 195, 'speed': 1, 'start_s': 0, 'end_s': 6.5}]}))
(work / 'resultado.json').write_text(json.dumps({'ok': True, 'avisos': spec.get('avisos', []) + ['audio:' + audio, 'numba:' + os.environ.get('NUMBA_CACHE_DIR', '')],
  'autocomprobacion': {'ok': True, 'avisos': [], 'planos': 3, 'cortesEnBeat': '2/2', 'intentos': 1}}))
`;

/** doblar.py de prueba: «separar» deja el vídeo con la voz; «mezclar», un audio que se reconoce. */
const FAKE_DOBLAR = `
import json, shutil, sys
from pathlib import Path
args = sys.argv[1:]
out = Path(args[args.index('--resultado') + 1]); args = args[args.index('--resultado') + 2:]
if args[0] == 'separar':
    d = Path(args[2]); d.mkdir(parents=True, exist_ok=True)
    (d / 'music.wav').write_bytes(b'musica')
    shutil.copy(args[1], d / 'dialogue-only.mp4')
    audio = Path(args[1]).read_bytes()
    if audio.startswith(b'SIN-VOZ'):
        voz = {'hay': False, 'idioma': None, 'probabilidad': None, 'texto': '', 'motivo': 'sin palabras'}
    elif audio.startswith(b'AUDIO-ALEMAN'):
        voz = {'hay': True, 'idioma': 'de', 'probabilidad': 0.97, 'texto': 'Drei, zwei, eins', 'motivo': None,
               'frases': [{'desde': 0.5, 'hasta': 1.8, 'texto': 'Drei, zwei, eins', 'idioma': 'de', 'prob': 0.97, 'no_habla': 0.05, 'confianza': -0.3}]}
    elif audio.startswith(b'CANCION'):
        texto = 'CANTO: I love her wings, I love her wings'
        voz = {'hay': True, 'idioma': 'en', 'probabilidad': 0.9, 'texto': texto, 'motivo': None,
               'frases': [{'desde': 0.0, 'hasta': 2.0, 'texto': texto, 'idioma': 'en', 'prob': 0.9, 'no_habla': 0.1, 'confianza': -0.9}]}
    else:
        voz = {'hay': True, 'idioma': 'en', 'probabilidad': 0.98, 'texto': 'Three, two, one', 'motivo': None,
               'frases': [{'desde': 0.5, 'hasta': 1.8, 'texto': 'Three, two, one', 'idioma': 'en', 'prob': 0.98, 'no_habla': 0.05, 'confianza': -0.3}]}
    candidatas = []
    if audio.startswith(b'MUSICA-HABLA'):
        voz = {'hay': False, 'idioma': None, 'probabilidad': None, 'texto': '', 'motivo': 'voz casi muda', 'frases': []}
        candidatas = [{'desde': 0.0, 'hasta': 3.5, 'texto': "Three, two, one, let's go!", 'idioma': 'en', 'prob': 0.7, 'no_habla': 0.07, 'confianza': -0.8, 'pista': 'music'},
                      {'desde': 4.0, 'hasta': 11.0, 'texto': 'CANTO: Last Christmas, I gave you my heart', 'idioma': 'en', 'prob': 0.8, 'no_habla': 0.4, 'confianza': -0.5, 'pista': 'music'}]
    elif audio.startswith(b'MUSICA-SOLAPE'):
        voz = {'hay': False, 'idioma': None, 'probabilidad': None, 'texto': '', 'motivo': 'voz casi muda', 'frases': []}
        candidatas = [{'desde': 5.0, 'hasta': 8.0, 'texto': "CANTO: I don't want a lot for Christmas", 'idioma': 'en', 'prob': 0.6, 'no_habla': 0.1, 'confianza': -1.0, 'pista': 'music'},
                      {'desde': 7.0, 'hasta': 9.0, 'texto': "What do you think it's gonna be?", 'idioma': 'en', 'prob': 0.6, 'no_habla': 0.1, 'confianza': -1.0, 'pista': 'music'}]
    elif audio.startswith(b'MUSICA-DUDA'):
        voz = {'hay': True, 'idioma': 'en', 'probabilidad': 0.99, 'texto': "DUDA: Oh no, I'm good.", 'motivo': None,
               'frases': [{'desde': 1.5, 'hasta': 2.3, 'texto': "DUDA: Oh no, I'm good.", 'idioma': 'en', 'prob': 0.99, 'no_habla': 0.05, 'confianza': -0.35}]}
    elif audio.startswith(b'MUSICA-CANTO'):
        voz = {'hay': False, 'idioma': None, 'probabilidad': None, 'texto': '', 'motivo': 'voz casi muda', 'frases': []}
        candidatas = [{'desde': 2.8, 'hasta': 11.1, 'texto': 'CANTO: Last Christmas, I gave you my heart', 'idioma': 'en', 'prob': 0.73, 'no_habla': 0.43, 'confianza': -0.47, 'pista': 'music'}]
    r = {'ok': True, 'voz': voz, 'candidatas': candidatas}
elif args[0] == 'rescatar':
    Path(args[1]).joinpath('rescatar.json').write_text(json.dumps(args[2:]))
    r = {'ok': True}
elif args[0] == 'comprobar':
    # Con una referencia «FUGA», la primera comprobación encuentra una frase en inglés; después, nada.
    n = Path(args[1]).with_name('comprobaciones')
    veces = int(n.read_text()) if n.exists() else 0
    n.write_text(str(veces + 1))
    fuga = (Path(args[1]).parent / 'referencia-audio.m4a').read_bytes().startswith(b'FUGA') if (Path(args[1]).parent / 'referencia-audio.m4a').exists() else False
    quedan = [{'desde': 11.5, 'hasta': 13.2, 'texto': 'Look at her wings!', 'idioma': 'en'}] if fuga and veces == 0 else []
    if Path(args[1]).read_bytes().startswith(b'DOBLAJE-VIEJO-EN'):
        quedan = [{'desde': 0.0, 'hasta': 3.4, 'texto': "3, 2, 1, let's see this guy!", 'idioma': 'en'}]
    # Lo que se oye doblado: con una referencia «MALA-TRADUCCION», la primera vez una frase sin sentido.
    mala = (Path(args[1]).parent / 'referencia-audio.m4a').read_bytes().startswith(b'MALA-TRADUCCION') if (Path(args[1]).parent / 'referencia-audio.m4a').exists() else False
    # La voz doblada sola (dub.mp4, la de ElevenLabs) dice algo sin sentido; el trozo vuelto a doblar (voz-N.wav), bien.
    oido = 'Ich werde drei, zwei' if mala and Path(args[1]).name == 'dub.mp4' else 'Drei, zwei, eins'
    frases = [{'desde': 0.5, 'hasta': 1.8, 'texto': oido, 'idioma': 'de', 'prob': 0.99, 'no_habla': 0.05, 'confianza': -0.3}]
    r = {'ok': True, 'comprobado': True, 'quedan': quedan, 'frases': frases}
elif args[0] == 'verificar':
    # Comprobación final del vídeo montado. Según el «Audio original» de la referencia: «FINAL-EN» deja diálogo en inglés
    # la primera vez (luego, ya doblado, nada); «SIEMPRE-EN», siempre; «FINAL-CANCION», solo la letra de una canción.
    ref = Path(args[2]).parent / 'referencia-audio.m4a'
    audio = ref.read_bytes() if ref.exists() else b''
    contador = Path(__file__).with_name('verificar-' + audio[:40].decode('utf8', 'replace'))
    veces = int(contador.read_text()) if contador.exists() else 0
    contador.write_text(str(veces + 1))
    dialogo = {'desde': 0.0, 'hasta': 2.0, 'texto': 'Ten seconds, I promise.', 'idioma': 'en', 'prob': 1.0, 'no_habla': 0.05, 'confianza': -0.3, 'pista': 'voz'}
    cancion = {'desde': 6.0, 'hasta': 9.0, 'texto': 'CANTO: Jingle bell, jingle bell, jingle bell rock', 'idioma': 'en', 'prob': 0.9, 'no_habla': 0.1, 'confianza': -0.4, 'pista': 'music'}
    quedan = []
    if audio.startswith(b'SIEMPRE-EN') or (b'FINAL-EN' in audio and veces == 0):
        quedan = [dialogo]
    elif audio.startswith(b'AUDIO-ALEMAN'):
        # Whisper confunde una frase alemana de la referencia con inglés: no cuenta (vídeo 20).
        quedan = [dict(dialogo, desde=0.6, hasta=1.7, texto='What about your fingers?', prob=0.62, pista='music')]
    elif audio.startswith(b'FINAL-CANCION'):
        quedan = [cancion]
    letra = []
    if b'TURM' in audio and veces == 0:
        # Higgsfield tradujo el verso de la canción (vídeo 65): suena en alemán y es conversacional en apariencia.
        letra = [{'desde': 4.0, 'hasta': 11.0, 'texto': 'Die ganze Zeit allein in meinem Turm', 'idioma': 'de', 'prob': 0.9, 'no_habla': 0.1, 'confianza': -0.5, 'pista': 'voz'}]
    if b'LETRA-TRADUCIDA' in audio and veces == 0:
        # Un trozo de la canción se dobló: suena en alemán y es canto.
        letra = [{'desde': 11.9, 'hasta': 13.5, 'texto': 'CANTO: Gemacht im Schritt.', 'idioma': 'de', 'prob': 0.9, 'no_habla': 0.1, 'confianza': -0.5, 'pista': 'voz'}]
    r = {'ok': True, 'comprobado': True, 'quedan': quedan, 'frases': quedan + letra + [{'desde': 0.0, 'hasta': 2.0, 'texto': 'Zehn Sekunden, versprochen.', 'idioma': 'de', 'prob': 0.99, 'no_habla': 0.05, 'confianza': -0.3, 'pista': 'voz'}]}
elif args[0] == 'encima':
    # La voz de las frases elegidas encima de la canción (vídeo 166): con una referencia «VOZ-MUDA», Whisper no la oye.
    shutil.copy(args[1], args[3])
    Path(args[3]).with_name('encima.json').write_text(json.dumps(args))
    ref = Path(args[3]).parent / 'referencia-para-voz.m4a'
    muda = ref.exists() and ref.read_bytes().startswith(b'VOZ-MUDA')
    tramos = [x.split(':') for x in args[args.index('--tramos') + 1:args.index('--destino')]]
    hechos = [{'desde': float(a), 'hasta': float(b), 'en': float(e), 'colocado': True, 'oir': [float(e) - 0.25, float(e) + float(b) - float(a) + 0.5],
               'oido': '' if muda else 'Drei, zwei, eins.', 'idiomas': [] if muda else ['de'], 'se_oye': not muda} for a, b, e in tramos]
    r = {'ok': True, 'bien': not muda, 'problemas': ['no se oye la voz en de en 0.0–2.2 s (Whisper: «nada»)'] if muda else [], 'tramos': hechos, 'fuera_igual': 0.9999, 'pico': 0.84}
elif args[0] == 'voces':
    # Tono de cada ventana: con una referencia «SUSURRO» (vídeo 165) la voz de ElevenLabs sale susurrada; la rehecha, bien.
    d = Path(args[1])
    ref = d.parent / 'referencia-audio.m4a'
    susurro = ref.exists() and b'SUSURRO' in ref.read_bytes()
    doblada = Path(args[args.index('--doblaje') + 1]).read_bytes()
    rehecha = doblada.startswith(b'VOZ-REHECHA')
    vs = [tuple(float(v) for v in x.split(':')) for x in args[args.index('--ventanas') + 1:]]
    mujer = {'f0': 280.0, 'con_tono': 0.6, 'db': -19.0, 'genero': 'mujer', 'susurro': False}
    # «SUSURRO-SIEMPRE» (vídeo 166): la medida tampoco le saca tono a la voz rehecha (frase muy corta).
    mal = susurro and (not rehecha or b'SIEMPRE' in ref.read_bytes())
    sale = {'f0': None, 'con_tono': 0.0, 'db': -16.0, 'genero': None, 'susurro': True} if mal else dict(mujer, f0=250.0)
    r = {'ok': True, 'ventanas': [{'desde': a, 'hasta': b, 'original': mujer, 'doblada': sale, 'mal': ['el doblaje sale susurrado (casi sin tono) y la referencia no'] if mal else []} for a, b in vs]}
elif args[0] == 'colocar':
    Path(args[1]).write_bytes(b'VOZ-REHECHA')
    Path(args[1]).with_name('colocar.json').write_text(json.dumps(args[2:]))
    r = {'ok': True}
elif args[0] == 'restaurar':
    Path(args[3]).write_bytes(b'RESTAURADO')
    r = {'ok': True}
elif args[0] == 'tramo':
    shutil.copy(Path(args[1]) / 'dialogue-only.mp4', args[4])
    r = {'ok': True, 'desde': float(args[2]) - 0.25, 'hasta': float(args[3]) + 0.25}
elif args[0] == 'injertar':
    Path(args[4]).write_bytes(b'VOZ-INJERTADA')
    r = {'ok': True}
else:
    Path(args[3]).write_bytes(b'MEZCLA-ALEMANA')
    Path(args[3]).with_name('mezclar.json').write_text(json.dumps(args))
    # Lo medido bajo la voz doblada: con una referencia «MUSICA-SUCIA», la música sigue con voz aun con el separador fuerte.
    ref = Path(args[3]).parent / 'referencia-audio.m4a'
    sucia = ref.exists() and ref.read_bytes().startswith(b'MUSICA-SUCIA')
    medida = lambda nivel, limpia: {'limpia': limpia, 'nivel': nivel, 'voz_db': -31.0 if not limpia else -59.0, 'whisper': True, 'pico': 0.84, 'pico_dbfs': -1.51,
                                    'palabras': [{'desde': 0.2, 'hasta': 1.4, 'texto': 'Oh my god', 'idioma': 'en'}] if not limpia else []}
    limpieza = [medida('normal', False), medida('fuerte', False)] if sucia else [medida('normal', True)]
    r = {'ok': True, 'limpia': not sucia, 'limpieza': limpieza}
out.write_text(json.dumps(r))
`;

let dueno: AuthUser;
let sampleDir: string;
let montadorDir: string;
let fontPath: string;
let mp4: Buffer;
let mp3: Buffer;
let store: LocalStore;
let hf: FakeHiggsfield;
let el: FakeElevenLabs;

const fakeFetch: typeof fetch = async () => new Response(new Uint8Array(mp4));

motionTransferByDefault();

beforeAll(async () => {
  sampleDir = fs.mkdtempSync(path.join(os.tmpdir(), "prueba-doblaje-"));
  mp4 = fs.readFileSync(await makeSampleVideo(sampleDir, { seconds: 2 }));
  mp3 = fs.readFileSync(await makeSampleAudio(sampleDir, "mp3", { seconds: 6 }));
  montadorDir = path.join(sampleDir, "montador");
  fs.mkdirSync(montadorDir);
  fs.writeFileSync(path.join(montadorDir, "montar_auto.py"), FAKE_MONTADOR);
  fs.writeFileSync(path.join(montadorDir, "doblar.py"), FAKE_DOBLAR);
  fontPath = path.join(sampleDir, "fuente.ttf");
  fs.writeFileSync(fontPath, "fuente de prueba");
}, 120_000);

afterAll(async () => {
  setObjectStoreForTests(undefined);
  fs.rmSync(sampleDir, { recursive: true, force: true });
  await stopWorker();
});

beforeEach(async () => {
  await truncateAll();
  store = new LocalStore(path.join(sampleDir, `objetos-${Math.random().toString(36).slice(2)}`), Buffer.alloc(32, 3));
  setObjectStoreForTests(store);
  hf = createFakeHiggsfield({}, { autoComplete: true });
  el = createFakeElevenLabs({ autoComplete: true });
  speech.calls = 0;
  speech.down = false;
  dueno = await makeUser("dueno");
});

/**
 * Claude simulado para «¿habla o canto?»: lo que lleva «CANTO» es canto; lo que lleva «DUDA», «duda» (cuenta como
 * habla); el resto, habla. Con `down`, no responde.
 */
const speech = { calls: 0, down: false, instructions: "" };
const gateway: LlmGateway = {
  async call<T>(request: LlmCall<T>): Promise<LlmResult<T>> {
    speech.calls += 1;
    speech.instructions = request.instructions;
    if (speech.down) throw new Error("Claude sin saldo");
    if (request.stepKey.includes(":idioma-texto:")) {
      // Idioma del texto: lo que lleva palabras alemanas es «de»; el resto, «en».
      const lines = String((request.content as Array<{ text?: string }>)[0]?.text ?? "").split("\n");
      const data = { frases: lines.map((l, i) => ({ n: i + 1, idioma: /Sekunden|Gott|Ich |Gemacht|Zeit|Turm/.test(l) ? "de" : "en" })) };
      return { text: "", data: data as T, model: "prueba", usage: {} as never, costMicros: 0, spendEntryId: 0, ruleVersions: {}, webSources: [] };
    }
    if (request.stepKey.includes(":voz:")) {
      // La frase nueva de cada ventana (rehacer la voz, vídeo 165).
      const text = String((request.content as Array<{ text?: string }>)[0]?.text ?? "");
      const lines = text.split("\n").filter((l) => /^\d+\. /.test(l));
      const data = { lineas: lines.map((_, i) => ({ n: i + 1, texto: "Drei, zwei, eins!", energia: "alta" })) };
      return { text: "", data: data as T, model: "prueba", usage: {} as never, costMicros: 0, spendEntryId: 0, ruleVersions: {}, webSources: [] };
    }
    if (request.stepKey.includes(":traduccion:")) {
      // Revisión de la traducción: si el texto doblado lleva «werde», ninguna frase está bien.
      const text = String((request.content as Array<{ text?: string }>)[0]?.text ?? "");
      const originals = text.split("\n").filter((l) => /^\d+\. /.test(l));
      const data = { frases: originals.map((_, i) => ({ n: i + 1, bien: !text.includes("werde"), motivo: "prueba" })) };
      return { text: "", data: data as T, model: "prueba", usage: {} as never, costMicros: 0, spendEntryId: 0, ruleVersions: {}, webSources: [] };
    }
    if (request.stepKey.includes("letra-traducida")) {
      // Comparar lo doblado con la referencia: lo que dice «Turm» traduce la primera frase de canto.
      const text = String((request.content as Array<{ text?: string }>)[0]?.text ?? "");
      const [original, dubbedPart] = text.split("Frases que se oyen dobladas");
      const ref = original.split("\n").filter((l) => /^\d+\. /.test(l));
      const song = ref.findIndex((l) => l.includes("[canto]")) + 1;
      const lines = dubbedPart.split("\n").filter((l) => /^\d+\. /.test(l));
      const data = { frases: lines.map((l, i) => ({ n: i + 1, traduce: l.includes("Turm") ? song : null, motivo: "prueba" })) };
      return { text: "", data: data as T, model: "prueba", usage: {} as never, costMicros: 0, spendEntryId: 0, ruleVersions: {}, webSources: [] };
    }
    const lines = String((request.content as Array<{ text?: string }>)[0]?.text ?? "").split("\n");
    const data = {
      frases: lines.map((line, i) =>
        line.includes("CANTO")
          ? { n: i + 1, tipo: "canto", cancion: "Canción de prueba", verso: "un verso", motivo: "prueba" }
          : line.includes("DUDA")
            ? { n: i + 1, tipo: "duda", cancion: null, verso: null, motivo: "prueba" }
            : { n: i + 1, tipo: "habla", cancion: null, verso: null, motivo: "prueba" },
      ),
    };
    return { text: "", data: data as T, model: "prueba", usage: {} as never, costMicros: 0, spendEntryId: 0, ruleVersions: {}, webSources: [] };
  },
};

const deps = (over: Partial<MontajeDeps> = {}): MontajeDeps => ({
  fetch: fakeFetch,
  python: "python3",
  reaPython: null,
  font: fontPath,
  montadorDir,
  higgsfield: hf.port,
  elevenlabs: el.port,
  dubPollSeconds: 0,
  gateway,
  ...over,
});

/** Un vídeo con su clip terminado y el audio de su referencia guardado («Audio original»). */
/** Con «Traducción» marcada salvo que la prueba diga otra cosa (desde el 29/11/2026 solo se traduce marcándola). */
async function videoWithAudio(over: Partial<typeof schema.videos.$inferInsert> = {}): Promise<Video> {
  const product = await makeProduct(dueno, { name: "EisWerk" });
  const video = await createVideo(dueno, product.id);
  const db = getDb();
  await db.update(schema.videos).set({ dubDialogue: true, ...over }).where(eq(schema.videos.id, video.id));
  const [gen] = await db
    .insert(schema.generations)
    .values({ videoId: video.id, kind: "clip", round: 1, status: "done", userId: dueno.id, request: {}, count: 1, quotedCredits: 10 })
    .returning({ id: schema.generations.id });
  await db.insert(schema.generationResults).values({ generationId: gen.id, index: 0, jobId: `job-clip-${video.id}`, ok: true, url: CLIP });
  await db.insert(schema.videoReferenceAudio).values({ videoId: video.id, mime: "audio/mp4", size: ORIGINAL.length, durationMs: 2000, data: ORIGINAL });
  return getVideoFor(dueno, video.id);
}

async function mount(videoId: number, over: Partial<MontajeDeps> = {}) {
  const { runId } = await startEdit(dueno, videoId);
  const run = (await claimRun(new Date()))!;
  const outcome = await runEdit(run, deps(over));
  const [row] = await getDb().select().from(schema.editRuns).where(eq(schema.editRuns.id, runId));
  return { outcome, row, spec: row.spec as EditSpec };
}

const dubRows = () => getDb().select().from(schema.dubs).orderBy(schema.dubs.id);
const dubCalls = () => el.calls.filter((c) => c.method === "submitDubbing");

describe("caché de numba", () => {
  it("cada montaje usa su propia caché de numba (una compartida se corrompe y el montador muere con SIGSEGV)", async () => {
    const video = await videoWithAudio({ dubDialogue: false });
    const { row } = await mount(video.id);
    const numba = row.notes!.find((n) => n.startsWith("numba:"))!.slice("numba:".length);
    expect(numba).toMatch(new RegExp(`montaje-${row.id}-[^/]+/numba$`));
  });
});

describe("la opción", () => {
  it("«Traducción» va apagada por defecto y solo se traduce si se marca (orden del dueño, 29/11/2026)", async () => {
    const video = await videoWithAudio({ dubDialogue: null });
    expect((await videoView(dueno, video.id)).dubDialogue).toBe(false);
    await updateVideoChoices(dueno, video.id, { dubDialogue: true });
    expect((await videoView(dueno, video.id)).dubDialogue).toBe(true);
    await updateVideoChoices(dueno, video.id, { dubDialogue: null });
    expect((await videoView(dueno, video.id)).dubDialogue).toBe(false);
    // Sin marcar, el montaje va con el audio original intacto y no se gasta nada.
    const { row } = await mount(video.id);
    expect(row.notes).toContain(`audio:${ORIGINAL.toString()}`);
    expect(dubCalls()).toEqual([]);
    await expect(updateVideoChoices(dueno, video.id, { dubDialogue: "sí" })).rejects.toMatchObject({ status: 400 });
  });
});

describe("cuándo no hace falta doblar (no se gasta)", () => {
  async function withAudio(bytes: Buffer) {
    const video = await videoWithAudio();
    await getDb().update(schema.videoReferenceAudio).set({ data: bytes, size: bytes.length }).where(eq(schema.videoReferenceAudio.videoId, video.id));
    return video;
  }

  it("con el diálogo ya en alemán: el audio tal cual, sin Higgsfield, y no se vuelve a mirar", async () => {
    const video = await withAudio(Buffer.from("AUDIO-ALEMAN"));
    const first = await mount(video.id);
    expect(first.outcome).toBe("done");
    expect(first.row.notes).toContain("audio:AUDIO-ALEMAN");
    expect(first.row.notes).toContain("El diálogo de la referencia ya está en alemán: no se dobla");
    expect(hf.calls).toEqual([]);
    expect((await dubRows()).map((r) => [r.status, r.quotedCredits])).toEqual([["skipped", 0]]);
    // La comprobación final oyó «inglés» donde la referencia ya hablaba alemán: no se vuelve a doblar.
    expect(first.row.notes?.some((n) => n.startsWith("Comprobado en el vídeo montado (Whisper)"))).toBe(true);
    await mount(video.id);
    expect(hf.calls).toEqual([]);
  });

  it("sin diálogo: el audio tal cual y sin gastar", async () => {
    const video = await withAudio(Buffer.from("SIN-VOZ"));
    const { outcome, row } = await mount(video.id);
    expect(outcome).toBe("done");
    expect(row.notes).toContain("audio:SIN-VOZ");
    expect(hf.calls).toEqual([]);
  });

  it("apagado en la tarjeta: ni se mira", async () => {
    const video = await videoWithAudio({ dubDialogue: false });
    const { row } = await mount(video.id);
    expect(row.notes).toContain(`audio:${ORIGINAL.toString()}`);
    expect(hf.calls).toEqual([]);
    expect(await dubRows()).toEqual([]);
  });
});

describe("el montaje con el diálogo traducido", () => {
  it("separa, dobla SOLO la voz con ElevenLabs (de) una vez y el montaje usa el audio mezclado", async () => {
    const video = await videoWithAudio({ dubDialogue: true });
    const first = await mount(video.id);
    expect(first.outcome).toBe("done");
    expect(first.spec.dubDialogue).toBe(true);
    expect(first.row.notes).toContain("audio:MEZCLA-ALEMANA");
    expect(hf.calls).toEqual([]);
    expect(dubCalls()[0].args.request).toMatchObject({ filename: "dialogue-only.mp4", targetLanguage: "de" });
    expect(Buffer.from(dubCalls()[0].args.request!.bytes)).toEqual(ORIGINAL);
    const [dub] = await dubRows();
    expect(dub).toMatchObject({ status: "done", quotedCredits: 0, creditsSpent: 0, storageKey: `doblajes/${video.id}/${dub.id}.m4a` });
    await store.download(dub.storageKey!, path.join(sampleDir, "d.m4a"));
    expect(fs.readFileSync(path.join(sampleDir, "d.m4a"), "utf8")).toBe("MEZCLA-ALEMANA");

    // Volver a montar: el mismo doblaje, del almacén, sin pagar otra vez.
    const second = await mount(video.id);
    expect(second.outcome).toBe("done");
    expect(second.row.notes).toContain("audio:MEZCLA-ALEMANA");
    expect(dubCalls()).toHaveLength(1);
  });

  it("las correcciones aprendidas del doblaje («Mejoras») van a la decisión de habla o canto y el montaje las apunta", async () => {
    const [habla] = await getDb()
      .insert(schema.learnedCorrections)
      .values({ key: "habla", version: 1, stage: "doblaje", problemType: "audio", directive: "Una frase dicha sobre la música es HABLA aunque salga de la pista de música.", note: "Lote 6, vídeo 22" })
      .returning();
    // Doblaje por defecto (sin forzarlo en la tarjeta): Claude decide habla o canto.
    const video = await videoWithAudio();
    const first = await mount(video.id);
    expect(first.outcome).toBe("done");
    expect(speech.calls).toBeGreaterThan(0);
    expect(speech.instructions).toContain("Correcciones aprendidas de problemas reportados");
    expect(speech.instructions).toContain("aunque salga de la pista de música");
    expect(first.row.learnedCorrections).toEqual([habla.id]);
  });

  it("con canción elegida no hay diálogo que traducir: monta con la canción y lo avisa, sin gastar", async () => {
    const video = await videoWithAudio({ dubDialogue: true });
    const { song } = await uploadSong(dueno, mp3, { title: "Canción", dropMs: 1000 });
    await getDb().update(schema.videos).set({ songId: song.id, audioMode: "cancion" }).where(eq(schema.videos.id, video.id));
    await mount(video.id);
    expect(dubCalls()).toEqual([]);
    expect(await dubRows()).toEqual([]);
  });

  it("el doblaje nunca llama a submitDubbing ni al saldo de Higgsfield", async () => {
    hf.state.credits = 0;
    hf.port.submitDubbing = vi.fn(() => { throw new Error("PROHIBIDO"); });
    const video = await videoWithAudio({ dubDialogue: true });
    expect((await mount(video.id)).outcome).toBe("done");
    expect(hf.port.submitDubbing).not.toHaveBeenCalled();
    expect(hf.calls).toEqual([]);
    expect(dubCalls()).toHaveLength(1);
  });

  it("si no se sabe si el envío llegó, no se repite solo; al volver a montar, sí", async () => {
    el.failNext("submitDubbing", new ElevenLabsUnknownOutcomeError());
    const video = await videoWithAudio({ dubDialogue: true });
    const { outcome } = await mount(video.id);
    expect(outcome).toBe("failed");
    expect((await getVideoFor(dueno, video.id)).editError).toBe(DUB_UNKNOWN);
    expect((await dubRows()).map((r) => r.status)).toEqual(["unknown"]);
    // La persona vuelve a montar: se da la duda por fallida y se envía otra vez.
    await new Promise((resolve) => setTimeout(resolve, 5));
    const again = await mount(video.id);
    expect(again.outcome).toBe("done");
    expect((await dubRows()).map((r) => r.status)).toEqual(["failed", "done"]);
  });

  it("si ElevenLabs aún no ha terminado, el montaje vuelve a la cola y luego recoge el mismo trabajo", async () => {
    const video = await videoWithAudio({ dubDialogue: true });
    let t = Date.now();
    const clock = () => new Date((t += 6 * 60_000));
    const slow = createFakeElevenLabs();
    const { outcome, row } = await mount(video.id, { elevenlabs: slow.port, now: clock });
    expect(outcome).toBe("deferred");
    expect(row.status).toBe("queued");
    const [dub] = await dubRows();
    expect(dub.status).toBe("submitted");
    // Terminó: el siguiente intento lo recoge sin volver a enviar.
    slow.state.jobs[dub.jobId!] = "dubbed";
    await getDb().update(schema.editRuns).set({ availableAt: new Date(0) }).where(eq(schema.editRuns.id, row.id));
    const run = (await claimRun(new Date()))!;
    expect(await runEdit(run, deps({ elevenlabs: slow.port }))).toBe("done");
    expect(slow.calls.filter((c) => c.method === "submitDubbing")).toHaveLength(1);
    expect((await dubRows())[0].status).toBe("done");
  });
});

describe("que no quede nada en el idioma original", () => {
  it("si Whisper oye una frase en inglés después de mezclar, se vuelve a doblar ese trozo y se injerta", async () => {
    const video = await videoWithAudio({ dubDialogue: true });
    const fuga = Buffer.from("FUGA-AUDIO-INGLES");
    await getDb().update(schema.videoReferenceAudio).set({ data: fuga, size: fuga.length }).where(eq(schema.videoReferenceAudio.videoId, video.id));
    const { outcome, row } = await mount(video.id);
    expect(outcome).toBe("done");
    expect(dubCalls()).toHaveLength(2); // el vídeo entero y el trozo
    expect(row.notes).toContain("Vuelto a doblar: «Look at her wings!» (11.5–13.2 s, seguía en el idioma original)");
    const [dub] = await dubRows();
    expect(dub).toMatchObject({ status: "done", creditsSpent: 0, error: null });
    expect(dub.raw).toMatchObject({ comprobado: true, quedan: [], reparaciones: [{ desde: 11.5, hasta: 13.2 }] });
  });

  it("si la traducción no tiene sentido, ese trozo se pide una vez más; si sigue mal, se queda el original (orden del 29/11/2026)", async () => {
    const video = await videoWithAudio({ dubDialogue: true });
    const bad = Buffer.from("MALA-TRADUCCION-INGLES");
    await getDb().update(schema.videoReferenceAudio).set({ data: bad, size: bad.length }).where(eq(schema.videoReferenceAudio.videoId, video.id));
    const { outcome, row } = await mount(video.id);
    expect(outcome).toBe("done");
    // La segunda vez el trozo salió bien («Drei, zwei, eins»): el vídeo entero y el trozo.
    expect(dubCalls()).toHaveLength(2);
    expect(row.notes).toContain("Vuelto a doblar: «Three, two, one» (0.5–1.8 s, la traducción no tenía sentido)");
  });

  it("una vez al arrancar, los vídeos con un doblaje sin comprobar vuelven a montarse", async () => {
    const video = await videoWithAudio({ dubDialogue: true });
    await mount(video.id);
    expect(await recheckDubbedEdits()).toBe(0); // ya comprobado: nada (y la marca queda puesta)
    await getDb().delete(schema.settings).catch(() => {});
    const [first] = await dubRows();
    await getDb().update(schema.dubs).set({ raw: { origen: "en" } }).where(eq(schema.dubs.id, first.id));
    expect(await recheckDubbedEdits()).toBe(1);
    expect(await recheckDubbedEdits()).toBe(0);
  });

  it("al arrancar, un vídeo con el doblaje hecho y comprobado pero sin montar vuelve a montarse (sin gastar)", async () => {
    const video = await videoWithAudio({ dubDialogue: true });
    await mount(video.id);
    expect(await remountDubbedWithoutEdit()).toBe(0); // ya montado con ese doblaje
    // El montaje se cortó: el doblaje es más nuevo que el último montaje.
    await getDb().update(schema.dubs).set({ updatedAt: new Date(Date.now() + 60_000) });
    expect(await remountDubbedWithoutEdit()).toBe(1);
    expect(await remountDubbedWithoutEdit()).toBe(0); // ya en cola
    expect(await runEdit((await claimRun(new Date()))!, deps())).toBe("done");
    expect(dubCalls()).toHaveLength(1);
  });

  it("un doblaje hecho antes de la comprobación (sin `comprobado`) se rehace al volver a montar", async () => {
    const video = await videoWithAudio({ dubDialogue: true });
    await mount(video.id);
    const [first] = await dubRows();
    await getDb().update(schema.dubs).set({ raw: { origen: "en" } }).where(eq(schema.dubs.id, first.id));
    await mount(video.id);
    expect(dubCalls()).toHaveLength(2);
    expect((await dubRows()).map((r) => r.status)).toEqual(["failed", "done"]);
  });
});

describe("solo estas frases dobladas, encima de la canción elegida (vídeo 166, 30/11/2026)", () => {
  const SOLO = { frases: [{ desde_s: 0.5, hasta_s: 1.8, texto: "Three, two, one" }], at: "2026-11-30T16:00:00.000Z" };
  async function withSongAndOnly(audio?: string) {
    const video = await videoWithAudio({ dubDialogue: true });
    if (audio) {
      const bytes = Buffer.from(audio);
      await getDb().update(schema.videoReferenceAudio).set({ data: bytes, size: bytes.length }).where(eq(schema.videoReferenceAudio.videoId, video.id));
    }
    const { song } = await uploadSong(dueno, mp3, { title: "navideña2", dropMs: 1000 });
    await getDb().update(schema.videos).set({ songId: song.id, audioMode: "cancion", editOverride: { rotulos: null, cambios: [], pendiente: null, dobladoSolo: SOLO } }).where(eq(schema.videos.id, video.id));
    return video;
  }

  it("con canción, la voz doblada de esas frases va encima, en su segundo del gancho, y se comprueba que se oye", async () => {
    const video = await withSongAndOnly();
    const { outcome, row } = await mount(video.id);
    expect(outcome).toBe("done");
    expect(dubCalls()).toHaveLength(1); // ElevenLabs (nunca Higgsfield)
    expect(row.notes).toContain("Solo se doblan «Three, two, one» (0.5–1.8 s); las demás voces se callan");
    expect((row.notes as string[]).filter((n) => n.startsWith("Voz doblada"))).toEqual(["Voz doblada encima de «navideña2», solo en las frases pedidas: 0.25–2.3 s: «Drei, zwei, eins.» (de); fuera de la voz, la canción igual (correlación 0.9999); pico 0.84"]);
    expect(hf.calls.filter((c) => c.method === "submitDubbing")).toEqual([]);
  });

  it("si Whisper no oye la voz en su tramo, no se da por hecho: queda la pregunta y no hay montaje nuevo", async () => {
    const video = await withSongAndOnly("VOZ-MUDA-INGLES");
    const { outcome } = await mount(video.id);
    expect(outcome).toBe("failed");
    const shown = (await getVideoFor(dueno, video.id)).editError ?? "";
    expect(shown).toContain("La voz doblada de «Three, two, one» no quedó bien sobre la canción (no se oye la voz en de");
    expect(shown).toMatch(/¿La pongo en otro momento del vídeo\?$/);
    expect(await getDb().select().from(schema.edits)).toEqual([]);
  });

  it("lo que la comprobación final rechazó fuera de las frases elegidas no obliga a otro doblaje: se reutiliza la voz guardada", async () => {
    // Vídeo 166: el doblaje guardado tenía forzado 8,32–9,98 s («That is prideful», la letra) y sin intentos de ElevenLabs.
    const video = await withSongAndOnly();
    await mount(video.id);
    expect(dubCalls()).toHaveLength(1);
    for (const r of await dubRows()) {
      await getDb().update(schema.dubs).set({ status: "failed", error: "Comprobación final: el vídeo montado tenía diálogo sin traducir («That is prideful.»)", raw: { ...(r.raw as object), forzar: [[8.32, 9.98]], mezclaVersion: 1 } }).where(eq(schema.dubs.id, r.id));
    }
    const { outcome } = await mount(video.id);
    expect(outcome).toBe("done");
    expect(dubCalls()).toHaveLength(1);
    expect((await dubRows()).at(-1)?.raw).toMatchObject({ provider: "elevenlabs-voz-guardada" });
  });

  it("sin canción, solo esas frases se doblan y las demás se callan (instrumental)", async () => {
    const video = await videoWithAudio({ dubDialogue: true });
    const bytes = Buffer.from("MUSICA-HABLA");
    await getDb().update(schema.videoReferenceAudio).set({ data: bytes, size: bytes.length }).where(eq(schema.videoReferenceAudio.videoId, video.id));
    await getDb().update(schema.videos).set({ editOverride: { rotulos: null, cambios: [], pendiente: null, dobladoSolo: { frases: [{ desde_s: 0, hasta_s: 3.5, texto: "Three, two, one, let's go!" }], at: "x" } } }).where(eq(schema.videos.id, video.id));
    const { outcome, row } = await mount(video.id);
    expect(outcome).toBe("done");
    expect(row.notes).toContain("Solo se doblan «Three, two, one, let's go!» (0–3.5 s); las demás voces se callan");
  });
});

describe("la música bajo el doblaje queda sin voz (orden de Emmanuel, 30/11/2026, vídeo 165)", () => {
  it("se mide siempre y lo medido queda en las notas y en el doblaje", async () => {
    const video = await videoWithAudio({ dubDialogue: true });
    const { outcome, row } = await mount(video.id);
    expect(outcome).toBe("done");
    expect(row.notes).toContain("Música bajo el doblaje sin voz: voz bajo el doblaje -59 dB; Whisper no entiende ninguna palabra; pico -1.51 dBFS (separador normal)");
    const [dub] = await dubRows();
    expect(dub.raw).toMatchObject({ mezclaVersion: MIX_VERSION, limpieza: [{ limpia: true, nivel: "normal" }] });
  });

  it("si ni con el separador fuerte queda limpia, no se da por hecho: queda una pregunta y no se gasta otro doblaje", async () => {
    const video = await videoWithAudio({ dubDialogue: true });
    const dirty = Buffer.from("MUSICA-SUCIA-INGLES");
    await getDb().update(schema.videoReferenceAudio).set({ data: dirty, size: dirty.length }).where(eq(schema.videoReferenceAudio.videoId, video.id));
    const { outcome } = await mount(video.id);
    expect(outcome).toBe("failed");
    const shown = (await getVideoFor(dueno, video.id)).editError ?? "";
    expect(shown).toContain("La música bajo el diálogo doblado sigue con voz aun con el separador fuerte");
    expect(shown).toContain("«Oh my god»");
    expect(shown).toMatch(/¿Lo monto con el audio original sin traducir\?$/);
    expect(await getDb().select().from(schema.edits)).toEqual([]);
    const [dub] = await dubRows();
    expect(dub.status).toBe("failed");
    expect(dub.error).toMatch(/^Música con voz bajo el doblaje/);
    expect(dubCalls()).toHaveLength(1);
  });

  it("un doblaje mezclado con la versión anterior se vuelve a mezclar con su voz guardada, sin otro doblaje", async () => {
    const video = await videoWithAudio({ dubDialogue: true });
    await mount(video.id);
    const [first] = await dubRows();
    expect((first.raw as { vozKey?: string }).vozKey).toBeTruthy();
    await getDb().update(schema.dubs).set({ raw: { ...(first.raw as object), mezclaVersion: 1 } }).where(eq(schema.dubs.id, first.id));
    const { outcome, row } = await mount(video.id);
    expect(outcome).toBe("done");
    expect(dubCalls()).toHaveLength(1);
    expect(row.notes).toContain("Mezcla del doblaje rehecha con la voz ya doblada: sustracción del habla solo en sus ventanas originales y comprobación de letra conservada");
    const rows = await dubRows();
    expect(rows.map((r) => r.status)).toEqual(["failed", "done"]);
    expect(rows[1].raw).toMatchObject({ provider: "elevenlabs-voz-guardada", mezclaVersion: MIX_VERSION });
  });
});

describe("una canción no se traduce nunca (orden del 24/11/2026)", () => {
  async function withAudio(bytes: Buffer, over: Partial<typeof schema.videos.$inferInsert> = {}) {
    const video = await videoWithAudio(over);
    await getDb().update(schema.videoReferenceAudio).set({ data: bytes, size: bytes.length }).where(eq(schema.videoReferenceAudio.videoId, video.id));
    return video;
  }

  it("si la voz es una canción, no se dobla ni se gasta: el audio original tal cual", async () => {
    const video = await withAudio(Buffer.from("CANCION-EN-INGLES"));
    const { outcome, row } = await mount(video.id);
    expect(outcome).toBe("done");
    expect(row.notes).toContain("audio:CANCION-EN-INGLES");
    expect(row.notes).toContain("La voz de la referencia es una canción (o no está claro que alguien hable): no se dobla; la canción no se traduce");
    expect(hf.calls).toEqual([]);
    expect((await dubRows()).map((r) => [r.status, r.error])).toEqual([["skipped", "solo canto"]]);
  });

  it("habla que BandIt dejó en la música (voz muda): se dobla solo la habla; la canción de al lado no", async () => {
    const video = await withAudio(Buffer.from("MUSICA-HABLA"));
    const { outcome, row } = await mount(video.id);
    expect(outcome).toBe("done");
    expect(row.notes).toContain("audio:MEZCLA-ALEMANA");
    expect(row.notes).toContain("Diálogo que el separador había dejado en la música: se sacó de la música y se dobló: «Three, two, one, let's go!» (0–3.5 s)");
    expect(row.notes).toContain("No se dobla (letra de una canción): «CANTO: Last Christmas, I gave you my heart»");
    expect(dubCalls()).toHaveLength(1);
    const [dub] = await dubRows();
    expect(dub.raw).toMatchObject({ clasificado: true, origen: "en", ventanas: [[0, 3.5]] });
  });

  it("una marca antigua de «sin diálogo» se vuelve a mirar: con habla en la música, ahora se dobla (vídeo 22)", async () => {
    const video = await withAudio(Buffer.from("MUSICA-HABLA"));
    const sha = (await import("node:crypto")).createHash("sha256").update("MUSICA-HABLA").digest("hex");
    await getDb().insert(schema.dubs).values({ videoId: video.id, userId: dueno.id, sourceSha256: sha, language: "deu", status: "skipped", quotedCredits: 0, error: "sin diálogo (voz casi muda)", raw: { hay: false } });
    expect(await reclassifyDubbedEdits()).toBe(1);
    const run = (await claimRun(new Date()))!;
    expect(await runEdit(run, deps())).toBe("done");
    expect(dubCalls()).toHaveLength(1);
    expect((await dubRows()).map((r) => r.status)).toEqual(["failed", "done"]);
  });

  it("una frase de habla con una canción sonando a la vez se dobla igual; la canción no (lote 10)", async () => {
    const video = await withAudio(Buffer.from("MUSICA-SOLAPE"));
    const { row } = await mount(video.id);
    expect(row.notes).toContain("audio:MEZCLA-ALEMANA");
    expect(row.notes).toContain("No se dobla (letra de una canción): «CANTO: I don't want a lot for Christmas»");
    expect(dubCalls()).toHaveLength(1);
    expect((await dubRows())[0].raw).toMatchObject({ ventanas: [[7.25, 8.75]] }); // sin margen: suena a la vez que un verso
  });

  it("ante la duda, habla (orden del dueño): «Oh no, I'm good.» con un villancico debajo se dobla", async () => {
    const video = await withAudio(Buffer.from("MUSICA-DUDA"));
    const { row } = await mount(video.id);
    expect(row.notes).toContain("audio:MEZCLA-ALEMANA");
    expect(dubCalls()).toHaveLength(1);
  });

  it("con «Traducción» marcada, una canción sigue sin traducirse: siempre se decide habla o canto (orden del 29/11/2026)", async () => {
    const video = await withAudio(Buffer.from("MUSICA-CANTO"), { dubDialogue: true });
    const { row, spec } = await mount(video.id);
    expect(spec.dubForced).toBe(false);
    expect(row.notes).toContain("audio:MUSICA-CANTO");
    expect(speech.calls).toBeGreaterThan(0);
    expect(dubCalls()).toHaveLength(0);
  });

  it("solo canción en la música (voz muda): no se dobla", async () => {
    const video = await withAudio(Buffer.from("MUSICA-CANTO"));
    const { row } = await mount(video.id);
    expect(row.notes).toContain("audio:MUSICA-CANTO");
    expect(hf.calls).toEqual([]);
  });

  it("si Claude no puede decidir, en caso de duda no se dobla", async () => {
    speech.down = true;
    const video = await withAudio(Buffer.from("VOZ-INGLES"));
    const { row } = await mount(video.id);
    expect(row.notes).toContain("No se pudo decidir si la voz es habla o una canción: no se dobla");
    expect(hf.calls).toEqual([]);
  });

  it("un doblaje viejo de habla que sigue en el idioma original no se reutiliza: se vuelve a doblar (vídeo 22)", async () => {
    const video = await withAudio(Buffer.from("VOZ-INGLES"));
    const sha = (await import("node:crypto")).createHash("sha256").update("VOZ-INGLES").digest("hex");
    const key = `doblajes/${video.id}/viejo.m4a`;
    await store.putBuffer(key, Buffer.from("DOBLAJE-VIEJO-EN"), { contentType: "audio/mp4" });
    await getDb().insert(schema.dubs).values({ videoId: video.id, userId: dueno.id, sourceSha256: sha, language: "deu", status: "done", quotedCredits: 39, storageKey: key, raw: { comprobado: true, origen: "en" } });
    const { row } = await mount(video.id);
    expect(row.notes).toContain("El doblaje anterior seguía en el idioma original («3, 2, 1, let's see this guy!»): se vuelve a doblar");
    expect(row.notes).toContain("audio:MEZCLA-ALEMANA");
    expect(dubCalls()).toHaveLength(1);
    expect((await dubRows()).map((r) => r.status)).toEqual(["failed", "done"]);
  });

  it("una vez al arrancar, los vídeos con un doblaje sin decidir habla o canto vuelven a montarse", async () => {
    const video = await withAudio(Buffer.from("CANCION-EN-INGLES"));
    await getDb().insert(schema.dubs).values({ videoId: video.id, userId: dueno.id, sourceSha256: "x".repeat(64), language: "deu", status: "done", quotedCredits: 44, storageKey: "doblajes/x.m4a", raw: { comprobado: true } });
    expect(await reclassifyDubbedEdits()).toBe(1);
    expect((await getDb().select().from(schema.editRuns)).map((r) => [r.videoId, r.status])).toEqual([[video.id, "queued"]]);
    expect(await reclassifyDubbedEdits()).toBe(0);
  });

  it("un doblaje ya hecho de una canción se retira y vuelve el audio original; uno de habla se reutiliza sin pagar", async () => {
    const song = await withAudio(Buffer.from("CANCION-EN-INGLES"));
    const talk = await withAudio(Buffer.from("VOZ-INGLES"));
    // Doblajes de antes de decidir habla o canto (sin `clasificado`), ya comprobados.
    for (const video of [song, talk]) {
      const sha = (await import("node:crypto")).createHash("sha256").update(video.id === song.id ? "CANCION-EN-INGLES" : "VOZ-INGLES").digest("hex");
      const key = `doblajes/${video.id}/viejo.m4a`;
      await store.putBuffer(key, Buffer.from("DOBLAJE-VIEJO"), { contentType: "audio/mp4" });
      await getDb().insert(schema.dubs).values({ videoId: video.id, userId: dueno.id, sourceSha256: sha, language: "deu", status: "done", quotedCredits: 44, creditsSpent: 44, storageKey: key, raw: { comprobado: true, origen: "en" } });
    }
    const a = await mount(song.id);
    expect(a.row.notes).toContain("audio:CANCION-EN-INGLES");
    expect(a.row.notes).toContain("El doblaje anterior era de una canción: se quita y vuelve el audio original");
    const b = await mount(talk.id);
    expect(b.row.notes).toContain("audio:DOBLAJE-VIEJO");
    expect(dubCalls()).toEqual([]);
    const rows = await dubRows();
    expect(rows.map((r) => [r.videoId, r.status])).toEqual([[song.id, "skipped"], [talk.id, "done"]]);
    expect(rows[1].raw).toMatchObject({ clasificado: true, ventanas: [[0.5, 1.8]] });
  });
});

describe("comprobación final del vídeo montado (orden del dueño, 25/11/2026)", () => {
  async function withAudio(bytes: Buffer) {
    const video = await videoWithAudio();
    await getDb().update(schema.videoReferenceAudio).set({ data: bytes, size: bytes.length }).where(eq(schema.videoReferenceAudio.videoId, video.id));
    return video;
  }
  const again = async () => {
    await getDb().update(schema.editRuns).set({ availableAt: new Date(0) });
    const run = (await claimRun(new Date()))!;
    const outcome = await runEdit(run, deps());
    const [row] = await getDb().select().from(schema.editRuns).where(eq(schema.editRuns.id, run.id));
    return { outcome, row };
  };

  it("si en el vídeo montado se oye diálogo en inglés, no se entrega: se dobla ese tramo sí o sí y se vuelve a montar", async () => {
    // La referencia no dio diálogo (no se dobló); la comprobación final oye en la VOZ «Ten seconds, I promise.» en inglés.
    const video = await withAudio(Buffer.from("SIN-VOZ FINAL-EN"));
    const first = await mount(video.id);
    expect(first.outcome).toBe("deferred");
    expect(await getDb().select().from(schema.edits)).toEqual([]);
    const [marked] = await dubRows();
    expect(marked).toMatchObject({ status: "failed" });
    expect(marked.error).toMatch(/^Comprobación final: .*«Ten seconds, I promise\.»/);
    expect(marked.raw).toMatchObject({ forzar: [[0, 2.1]] });
    // Siguiente intento: ese tramo es habla aunque Claude dijera canto; se dobla, se monta y la comprobación pasa.
    const second = await again();
    expect(second.outcome).toBe("done");
    expect(second.row.notes).toContain("audio:MEZCLA-ALEMANA");
    expect(second.row.notes?.some((n) => n.startsWith("Comprobado en el vídeo montado (Whisper): «Zehn Sekunden, versprochen.» (de)"))).toBe(true);
    expect(dubCalls()).toHaveLength(1);
    expect((await dubRows()).map((r) => r.status)).toEqual(["failed", "done"]);
    const redone = (await dubRows())[1].raw as { forzar: unknown; ventanas: unknown[] };
    expect(redone.forzar).toEqual([[0, 2.1]]);
    expect(redone.ventanas).toContainEqual([0, 2.1]);
  });

  it("lo que la decisión da por canción no se dobla aunque la comprobación final lo oiga en inglés (lote 12: 72, 86)", async () => {
    const video = await withAudio(Buffer.from("CANCION-FINAL-EN"));
    const first = await mount(video.id);
    expect(first.outcome).toBe("deferred");
    const second = await again();
    expect(second.outcome).toBe("done");
    expect(second.row.notes).toContain("audio:CANCION-FINAL-EN");
    expect(dubCalls()).toHaveLength(0);
  });

  it("si después de volver a doblar sigue el inglés, se para con el motivo y no se entrega", async () => {
    const video = await withAudio(Buffer.from("SIEMPRE-EN"));
    expect((await mount(video.id)).outcome).toBe("deferred");
    const last = await again();
    expect(last.outcome).toBe("failed");
    expect((await getVideoFor(dueno, video.id)).editError).toMatch(/el diálogo sigue sin traducir después de doblarlo otra vez \(«Ten seconds, I promise\.»/);
    expect(await getDb().select().from(schema.edits)).toEqual([]);
  });

  it("lo que sigue en inglés y es la letra de una canción se queda (una canción no se traduce nunca)", async () => {
    const video = await withAudio(Buffer.from("FINAL-CANCION"));
    const { outcome } = await mount(video.id);
    expect(outcome).toBe("done");
    expect(await getDb().select().from(schema.edits)).toHaveLength(1);
  });

  it("un doblaje bueno devuelto a mano manda sobre una fila fallida posterior: se reutiliza sin pagar (vídeo 46)", async () => {
    const video = await videoWithAudio({ dubDialogue: true });
    await mount(video.id);
    const [good] = await dubRows();
    await getDb().update(schema.dubs).set({ status: "failed" }).where(eq(schema.dubs.id, good.id));
    await getDb().insert(schema.dubs).values({ videoId: video.id, userId: dueno.id, sourceSha256: good.sourceSha256, language: "deu", status: "failed", quotedCredits: 66, error: "Retirado", raw: { forzar: [[5, 6]] } });
    await getDb().update(schema.dubs).set({ status: "done" }).where(eq(schema.dubs.id, good.id));
    const { outcome, row } = await mount(video.id);
    expect(outcome).toBe("done");
    expect(row.notes).toContain("Diálogo en alemán: el doblaje ya hecho de este vídeo (sin gastar otra vez)");
    expect(dubCalls()).toHaveLength(1);
  });

  it("si en el vídeo montado suena la letra de la canción traducida, vuelve el original en ese tramo, sin otro doblaje (orden del dueño, 27/11)", async () => {
    const video = await withAudio(Buffer.from("VOZ-INGLES LETRA-TRADUCIDA"));
    const first = await mount(video.id);
    expect(first.outcome).toBe("deferred");
    const [dub] = await dubRows();
    expect(dub.status).toBe("done");
    expect(dub.raw).toMatchObject({ restaurados: [[11.75, 13.65]], cantar: [[11.75, 13.65]] });
    const second = await again();
    expect(second.outcome).toBe("done");
    expect(second.row.notes).toContain("audio:RESTAURADO");
    expect(dubCalls()).toHaveLength(1);
  });

  it("una frase doblada que traduce un verso de la canción no se entrega: ese tramo queda como canción (lote 11, vídeo 65)", async () => {
    const video = await withAudio(Buffer.from("MUSICA-HABLA TURM"));
    const first = await mount(video.id);
    expect(first.outcome).toBe("deferred");
    const [dub] = await dubRows();
    expect(dub.raw).toMatchObject({ restaurados: [[3.85, 11.15]] });
    expect((await again()).outcome).toBe("done");
    expect(dubCalls()).toHaveLength(1);
  });

  it("apagado en la tarjeta: no se comprueba", async () => {
    const video = await videoWithAudio({ dubDialogue: false });
    await getDb().update(schema.videoReferenceAudio).set({ data: Buffer.from("SIEMPRE-EN") }).where(eq(schema.videoReferenceAudio.videoId, video.id));
    expect((await mount(video.id)).outcome).toBe("done");
  });
});

describe("trozos de canción pegados a un verso (lote 11, 26/11/2026)", () => {
  const f = (desde: number, hasta: number, texto: string) => ({ desde, hasta, texto });
  it("una frase no conversacional pegada a un verso, o que se repite como un estribillo, es canto", () => {
    const phrases = [f(6.4, 11.6, "A place on a lover with a fire in its heart."), f(11.9, 13.55, "Made in the step."), f(11.86, 13.56, "Okay. Best gift ever.")];
    expect(lyricFragments(phrases, ["canto", "habla", "habla"], [false, false, true])).toEqual(["canto", "canto", "habla"]);
    const chorus = [f(0, 2, "Hooray to downtown!"), f(2.4, 5.6, "Hooray to downtown!")];
    expect(lyricFragments(chorus, ["habla", "habla"], [false, false])).toEqual(["canto", "canto"]);
  });
  it("una frase conversacional sigue siendo habla aunque suene una canción a la vez (lote 10)", () => {
    const phrases = [f(0.14, 1.46, "10 seconds, I promise."), f(2.65, 13.85, "Jingle bell, jingle bell, jingle bell rock")];
    expect(lyricFragments(phrases, ["habla", "canto"], [true, false])).toEqual(["habla", "canto"]);
    // Sin nada de canción cerca y en la pista de voz, ante la duda, habla.
    expect(lyricFragments([f(0, 2.5, "And me to be...")], ["habla"], [false])).toEqual(["habla"]);
  });
  it("lo no conversacional que el separador dejó en la música es canto; lo conversacional, habla (lote 11, vídeo 65; vídeo 22)", () => {
    const tower = [{ ...f(0, 4.25, "I'm a shot alone in my tower"), pista: "music" }];
    expect(lyricFragments(tower, ["habla"], [false])).toEqual(["canto"]);
    const countdown = [{ ...f(0, 3.45, "Three, two, one."), pista: "music" }];
    expect(lyricFragments(countdown, ["habla"], [true])).toEqual(["habla"]);
  });
});

describe("los vídeos de hoy ya montados (orden del 24/11/2026)", () => {
  it("se vuelven a montar una sola vez: los de lote con «Audio original», doblaje no apagado y montados desde el 23/11", async () => {
    const batch = await createBatch(dueno, "23/11 · EisWerk");
    const montado = async (over: Partial<typeof schema.videos.$inferInsert>, at = new Date()) => {
      const video = await videoWithAudio({ batchId: batch.id, editStatus: "hecho", ...over });
      await getDb().insert(schema.edits).values({ videoId: video.id, version: 1, size: 1, durationMs: 1000, storageKey: `montajes/${video.id}/1.mp4`, createdAt: at });
      return video;
    };
    const sí = await montado({});
    await montado({ dubDialogue: false });
    await montado({}, new Date("2026-11-20T10:00:00Z"));
    await videoWithAudio({ editStatus: "hecho" }); // sin lote
    expect(await redubTodaysEdits()).toBe(1);
    const runs = await getDb().select().from(schema.editRuns);
    expect(runs.map((r) => [r.videoId, r.status])).toEqual([[sí.id, "queued"]]);
    expect((runs[0].spec as EditSpec).dubDialogue).toBe(true);
    expect(await redubTodaysEdits()).toBe(0);
  });
});

const python = spawnSync("python3", ["--version"], { encoding: "utf8" });

describe.skipIf(python.status !== 0)("doblar.py", () => {
  it("pasa sus pruebas", () => {
    const run = spawnSync("python3", ["-I", "-B", path.resolve(__dirname, "..", "montador", "test_doblar.py")], { encoding: "utf8", timeout: 300_000 });
    expect(run.status, `${run.stdout}\n${run.stderr}`).toBe(0);
    expect(run.stderr).toMatch(/\nOK/);
  }, 320_000);
});

describe("la voz del doblaje es la del hablante (vídeo 165 de EisWerk, 30/11/2026)", () => {
  async function withAudio(bytes: Buffer, over: Partial<typeof schema.videos.$inferInsert> = {}) {
    const video = await videoWithAudio(over);
    await getDb().update(schema.videoReferenceAudio).set({ data: bytes, size: bytes.length }).where(eq(schema.videoReferenceAudio.videoId, video.id));
    return video;
  }
  const speechCalls = () => el.calls.filter((c) => c.method === "speech");

  it("si ElevenLabs devuelve una voz susurrada para una mujer, esa frase se rehace con texto a voz de mujer y su energía", async () => {
    const video = await withAudio(Buffer.from("SUSURRO-MUJER"));
    const { outcome, row } = await mount(video.id);
    expect(outcome).toBe("done");
    expect(speechCalls()).toHaveLength(1);
    expect(speechCalls()[0].args.speech).toEqual({ text: "Drei, zwei, eins!", gender: "mujer", energy: "alta", languageCode: "de" });
    expect((row.notes ?? []).some((n) => n.startsWith("Voz rehecha con ElevenLabs (texto a voz"))).toBe(true);
    const [dub] = await dubRows();
    expect((dub.raw as { vozRehecha?: Array<{ genero: string; motivo: string }> }).vozRehecha).toMatchObject([{ genero: "mujer", motivo: expect.stringContaining("susurrado") }]);
    // Un solo doblaje: la voz se arregla sin pagar otro.
    expect(dubCalls()).toHaveLength(1);
  });

  it("si la medida duda de la voz rehecha, se guarda igual y el montaje siguiente no la vuelve a pagar (vídeo 166)", async () => {
    const video = await withAudio(Buffer.from("SUSURRO-SIEMPRE-MUJER"));
    const first = await mount(video.id);
    expect(first.outcome).toBe("done");
    expect(speechCalls()).toHaveLength(1);
    expect((first.row.notes ?? []).some((n) => n.includes("sigue sin cuadrar"))).toBe(true);
    const second = await mount(video.id);
    expect(second.outcome).toBe("done");
    expect(speechCalls()).toHaveLength(1);
    expect(dubCalls()).toHaveLength(1);
  });

  it("si la voz no se pudo rehacer, las indicaciones no quedan como aplicadas: el montaje siguiente lo vuelve a intentar", async () => {
    const video = await videoWithAudio();
    const voz = [{ hablante: "mujer" as const, genero: "mujer" as const, energia: "alta" as const, notas: "", at: "2026-11-30T08:50:00.000Z" }];
    await getDb().update(schema.videos).set({ editOverride: { pendiente: null, rotulos: null, cambios: [], voz } }).where(eq(schema.videos.id, video.id));
    const broken = { ...el.port, speech: async () => { throw new Error("ElevenLabs HTTP 500"); } };
    const first = await mount(video.id, { elevenlabs: broken });
    expect(first.outcome).toBe("done");
    expect(first.row.notes).toContain("Voz del doblaje: ElevenLabs no pudo decir «Drei, zwei, eins!» (ElevenLabs HTTP 500): esa voz no se rehízo");
    const second = await mount(video.id);
    expect(second.row.notes).toContain("Indicaciones de voz nuevas: la voz doblada de esas frases se vuelve a generar");
    expect(speechCalls()).toHaveLength(1);
  });

  it("«la música se distorsiona»: la mezcla se rehace con el separador fuerte, sin otro doblaje ni otra voz (vídeo 165 v4)", async () => {
    const video = await videoWithAudio();
    expect((await mount(video.id)).outcome).toBe("done");
    await getDb().update(schema.videos).set({ editOverride: { pendiente: null, rotulos: null, cambios: [], separacionFuerte: "2026-11-30T11:00:00.000Z" } }).where(eq(schema.videos.id, video.id));
    const again = await mount(video.id);
    expect(again.outcome).toBe("done");
    expect(again.row.notes).toContain("Mezcla del doblaje rehecha con el separador fuerte (pedido en «¿Qué quieres cambiar?»)");
    expect(dubCalls()).toHaveLength(1);
    expect(speechCalls()).toHaveLength(0);
    const [done] = (await dubRows()).filter((r) => r.status === "done");
    expect((done.raw as { vozIndicaciones?: string }).vozIndicaciones).toBe(":fuerte:2026-11-30T11:00:00.000Z");
    // El siguiente montaje reutiliza esa mezcla.
    const third = await mount(video.id);
    expect(third.row.notes).toContain("Diálogo en alemán: el doblaje ya hecho de este vídeo (sin gastar otra vez)");
  });

  it("pedir solo la separación fuerte después de rehacer la voz no vuelve a cobrar la voz (revisión de Codex)", async () => {
    const video = await videoWithAudio();
    const voz = [{ hablante: "mujer" as const, genero: "mujer" as const, energia: "alta" as const, notas: "", at: "2026-11-30T08:50:00.000Z" }];
    await getDb().update(schema.videos).set({ editOverride: { pendiente: null, rotulos: null, cambios: [], voz } }).where(eq(schema.videos.id, video.id));
    expect((await mount(video.id)).outcome).toBe("done");
    expect(speechCalls()).toHaveLength(1);
    await getDb().update(schema.videos).set({ editOverride: { pendiente: null, rotulos: null, cambios: [], voz, separacionFuerte: "2026-11-30T11:00:00.000Z" } }).where(eq(schema.videos.id, video.id));
    const again = await mount(video.id);
    expect(again.outcome).toBe("done");
    expect(again.row.notes).toContain("Voz rehecha ya guardada con estas indicaciones: se mezcla otra vez (sin volver a generarla)");
    expect(speechCalls()).toHaveLength(1);
    const third = await mount(video.id);
    expect(third.row.notes).toContain("Diálogo en alemán: el doblaje ya hecho de este vídeo (sin gastar otra vez)");
  });

  it("si la voz doblada ya es la de la referencia, no se toca", async () => {
    const video = await videoWithAudio();
    expect((await mount(video.id)).outcome).toBe("done");
    expect(speechCalls()).toHaveLength(0);
  });

  it("las indicaciones de «¿Qué quieres cambiar?» rehacen la voz aunque ya hubiera un doblaje hecho, sin reutilizarlo y sin otro doblaje", async () => {
    const video = await videoWithAudio();
    expect((await mount(video.id)).outcome).toBe("done");
    expect(speechCalls()).toHaveLength(0);
    const voz = [{ hablante: "mujer" as const, genero: "mujer" as const, energia: "alta" as const, notas: "que no susurre, que imite la emoción de la referencia", at: "2026-11-30T08:50:00.000Z" }];
    await getDb().update(schema.videos).set({ editOverride: { pendiente: null, rotulos: null, cambios: [], voz } }).where(eq(schema.videos.id, video.id));
    const again = await mount(video.id);
    expect(again.outcome).toBe("done");
    expect(again.row.notes).toContain("Indicaciones de voz nuevas: la voz doblada de esas frases se vuelve a generar");
    expect(speechCalls()).toHaveLength(1);
    expect(speechCalls()[0].args.speech).toMatchObject({ gender: "mujer", energy: "alta" });
    expect(dubCalls()).toHaveLength(1);
    // Con las mismas indicaciones, el siguiente montaje reutiliza el doblaje ya rehecho (sin gastar otra vez).
    const third = await mount(video.id);
    expect(third.row.notes).toContain("Diálogo en alemán: el doblaje ya hecho de este vídeo (sin gastar otra vez)");
    expect(speechCalls()).toHaveLength(1);
    // Una indicación nueva (aunque diga lo mismo) se vuelve a aplicar.
    await getDb().update(schema.videos).set({ editOverride: { pendiente: null, rotulos: null, cambios: [], voz: [{ ...voz[0], at: "2026-11-30T09:00:00.000Z" }] } }).where(eq(schema.videos.id, video.id));
    await mount(video.id);
    expect(speechCalls()).toHaveLength(2);
  });
});

describe("límite persistente del doblaje completo", () => {
  it("la voz doblada se guarda: montar con otra mezcla no pide otro doblaje (29/11/2026)", async () => {
    const video = await videoWithAudio({ dubDialogue: true });
    expect((await mount(video.id)).outcome).toBe("done");
    const [first] = await dubRows();
    expect((first.raw as { vozKey?: string }).vozKey).toBe(`doblajes/${video.id}/${first.id}-voz.mp4`);
    // Se retira la mezcla (p. ej. por un cambio en cómo se mezcla) y se vuelve a montar: misma voz, sin ElevenLabs.
    await getDb().update(schema.dubs).set({ status: "failed", error: "Retirado: mezcla anterior" }).where(eq(schema.dubs.id, first.id));
    const again = await mount(video.id);
    expect(again.outcome).toBe("done");
    expect(again.row.notes).toContain("Diálogo en alemán: la voz doblada ya hecha, mezclada otra vez (sin otro doblaje)");
    expect(dubCalls()).toHaveLength(1);
  });

  it("la comprobación final permite un segundo intento y después para sin pagar otro", async () => {
    const video = await videoWithAudio({ dubDialogue: true });
    expect((await mount(video.id)).outcome).toBe("done");
    const audio = path.join(sampleDir, "limite-original.m4a");
    fs.writeFileSync(audio, ORIGINAL);
    const leak = [{ desde: 0.5, hasta: 1.8, texto: "Three, two, one" }];
    expect(await requireRedub(video.id, audio, "de", leak)).toBe(true);
    expect((await mount(video.id)).outcome).toBe("done");
    expect(await requireRedub(video.id, audio, "de", leak)).toBe(false);
    expect(dubCalls()).toHaveLength(2);
    await mount(video.id);
    expect(dubCalls()).toHaveLength(2);
  });
});

describe("la voz de la música solo es diálogo si está clara (lote 14)", () => {
  it("trozos de canción del lote 14 no se doblan; la voz de la pista de voz sí", async () => {
    const { musicPhraseIsSpeech } = await import("@/server/videos/doblaje");
    expect(musicPhraseIsSpeech({ pista: "music", confianza: -0.68, texto: "Yes! Last one!", conversacional: true, desde: 2.6, hasta: 6.75 })).toBe(false);
    expect(musicPhraseIsSpeech({ pista: "music", confianza: -0.9, texto: "PLEASE", conversacional: true, desde: 0, hasta: 2.6 })).toBe(false);
    expect(musicPhraseIsSpeech({ pista: "music", confianza: -0.46, texto: "Yeah.", conversacional: true, desde: 5.65, hasta: 7.65 })).toBe(false);
    expect(musicPhraseIsSpeech({ pista: "music", confianza: -0.77, texto: "It's like some foodie", conversacional: true, desde: 1, hasta: 13.6 })).toBe(false);
    // Diálogo real que el separador dejó en la música (vídeo 22): sí se dobla.
    expect(musicPhraseIsSpeech({ pista: "music", confianza: -0.8, texto: "Three, two, one, let's go!", conversacional: true, desde: 0, hasta: 3.5 })).toBe(true);
    expect(musicPhraseIsSpeech({ pista: "voz", confianza: -0.9, texto: "Yeah", conversacional: true })).toBe(true);
  });
});
