import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { getDb, schema } from "@/db/client";
import { stopWorker } from "@/jobs/boss";
import { LocalStore, setObjectStoreForTests } from "@/lib/object-store";
import type { LlmGateway } from "@/llm/gateway";
import type { ElevenLabsPort } from "@/connectors/elevenlabs";
import { uploadSong } from "@/server/songs";
import { createVideo, getVideoFor } from "@/server/videos/videos";
import { startEdit, type EditSpec } from "@/server/videos/edits";
import { claimRun, runEdit, type MontajeDeps } from "@/server/videos/montaje-nube";
import { makeProduct, makeUser } from "./helpers/fixtures";
import { truncateAll } from "./helpers/global-setup";
import { makeSampleAudio } from "./helpers/sample-audio";
import { makeSampleVideo } from "./helpers/sample-video";

/**
 * Vídeo 77 de EisWerk (id 301, 09/12/2026): «desde cero» con Wan 3.0 Prime. El montaje se oía con una voz de ElevenLabs
 * pegada encima («Leute, das müsst ihr unbedingt sehen!») en vez de la voz alemana que el clip de Wan ya decía, y con la
 * música de la referencia que Wan había metido en sus clips. Con el arreglo: el clip pasa por la separación antes del
 * montador (sin su música; con su voz) y, como el clip ya habla, ElevenLabs no se llama nunca.
 */

let sampleDir: string;
let mp4: Buffer;
let mp3: Buffer;
let store: LocalStore;

/** `doblar.py` de prueba: `separar` deja voz (alemana), efectos y música; lo apunta en `separados.txt`. */
const DOBLAR_SEPARA = `
import json, subprocess, sys
from pathlib import Path
args = sys.argv[1:]
out = Path(args[args.index('--resultado') + 1]); args = args[args.index('--resultado') + 2:]
if args[0] == 'separar':
    d = Path(args[2]); d.mkdir(parents=True, exist_ok=True)
    for name, src in (('speech', 'sine=f=300:d=3'), ('sfx', 'anullsrc=r=48000:cl=stereo'), ('music', 'sine=f=900:d=3')):
        subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'lavfi', '-i', src, '-t', '3', '-ar', '48000', '-ac', '2', str(d / f'{name}.wav')], check=True)
    with open(Path(__file__).parent / 'separados.txt', 'a') as f:
        f.write(args[1] + '\\n')
    r = {'ok': True, 'speech_db': -20, 'voz': {'hay': True, 'idioma': 'de', 'probabilidad': 0.97, 'texto': 'Bitte', 'frases': []}, 'candidatas': []}
elif args[0] == 'verificar':
    r = {'ok': True, 'comprobado': True, 'quedan': [], 'frases': []}
else:
    r = {'ok': False, 'error': 'no se usa en esta prueba'}
out.write_text(json.dumps(r))
`;

/** El montador de prueba copia el primer clip (ya limpio) como salida y guarda la ficha que recibió. */
const FAKE_MONTADOR = `
import json, shutil, sys
from pathlib import Path
spec = json.loads(Path(sys.argv[1]).read_text())
work = Path(sys.argv[2])
(work / 'ficha-recibida.json').write_text(json.dumps(spec))
shutil.copy(spec['clips'][0]['path'], work / 'salida.mp4')
(work / 'resultado.json').write_text(json.dumps({'ok': True, 'avisos': [], 'autocomprobacion': {'ok': True, 'avisos': [], 'planos': 1, 'cortesEnBeat': '0/0', 'intentos': 1}}))
`;

/** La comprobación de diálogo NO confirma la frase (Whisper oye otra cosa): antes, esto llamaba a ElevenLabs. */
const AUDIO_PROPIO_NO_CONFIRMA = `
import json, sys
from pathlib import Path
args = sys.argv[1:]
Path(args[args.index('--resultado') + 1]).write_text(json.dumps({'ok': True, 'bien': False, 'problemas': ['mujer: no hay voz comprobada en de'], 'comprobadas': []}))
`;

beforeAll(async () => {
  sampleDir = fs.mkdtempSync(path.join(os.tmpdir(), "voz-nativa-montaje-"));
  mp4 = fs.readFileSync(await makeSampleVideo(sampleDir, { seconds: 3 }));
  mp3 = fs.readFileSync(await makeSampleAudio(sampleDir, "mp3", { seconds: 12 }));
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
});

it("desde cero con Wan: el clip entra sin su música y con su voz; ElevenLabs no se pega encima (vídeo 301)", async () => {
  const desdeCero = await import("@/server/videos/desde-cero");
  const splice = vi.spyOn(desdeCero, "splicePlan").mockResolvedValue([{ index: 0, durationMs: 3000 }]);
  try {
    const dueno = await makeUser("dueno");
    const product = await makeProduct(dueno, { name: "EisWerk", language: "de" });
    const { song } = await uploadSong(dueno, mp3, { title: "Jingle Bell Rock" });
    const created = await createVideo(dueno, product.id);
    await getDb().update(schema.videos).set({ kind: "desde_cero", referenceStatus: "not_required", adaptation: "Gancho: la mujer suplica en alemán", avatarMode: "nadie", songId: song.id, audioMode: "cancion" }).where(eq(schema.videos.id, created.id));
    const [gen] = await getDb().insert(schema.generations).values({ videoId: created.id, kind: "clip", round: 1, status: "done", userId: dueno.id, request: {}, count: 1, quotedCredits: 10 }).returning({ id: schema.generations.id });
    await getDb().insert(schema.generationResults).values({ generationId: gen.id, index: 0, jobId: `job-${gen.id}`, ok: true, url: "https://d1abc.cloudfront.net/clip.mp4" });
    const video = await getVideoFor(dueno, created.id);
    const { runId } = await startEdit(dueno, video.id);
    // La ficha del método Wan con la frase de la toma (lo que construye `buildSpec` con Wan 3.0 Prime).
    const [row] = await getDb().select().from(schema.editRuns).where(eq(schema.editRuns.id, runId));
    const spec = row.spec as EditSpec;
    const wanSpec: EditSpec = {
      ...spec, metodoWan: true,
      clips: [{ role: "hook", jobId: `job-${gen.id}`, url: "https://d1abc.cloudfront.net/clip.mp4", speech: { text: "Bitte! Die wünsch ich mir zu Weihnachten!", gender: "mujer" } }],
      dialogueRequired: [{ speaker: "mujer", language: "de", text: "Bitte! Die wünsch ich mir zu Weihnachten!", startS: 0, endS: 3 }],
    };
    await getDb().update(schema.editRuns).set({ spec: wanSpec }).where(eq(schema.editRuns.id, runId));

    const montadorDir = path.join(sampleDir, `montador-${runId}`);
    fs.mkdirSync(montadorDir);
    fs.writeFileSync(path.join(montadorDir, "doblar.py"), DOBLAR_SEPARA);
    fs.writeFileSync(path.join(montadorDir, "montar_auto.py"), FAKE_MONTADOR);
    fs.writeFileSync(path.join(montadorDir, "audio_propio.py"), AUDIO_PROPIO_NO_CONFIRMA);
    const fontPath = path.join(sampleDir, "fuente.ttf");
    fs.writeFileSync(fontPath, "fuente de prueba");
    const speech = vi.fn(async () => Buffer.from("no debe llamarse"));
    const deps: MontajeDeps = {
      fetch: (async () => new Response(new Uint8Array(mp4), { headers: { "content-length": String(mp4.length) } })) as typeof fetch,
      python: "python3", reaPython: null, font: fontPath, montadorDir,
      runYtDlp: async () => ({ ok: false, error: "sin enlace" }),
      elevenlabs: { speech } as unknown as ElevenLabsPort,
      gateway: { call: async <T>() => ({ data: { rotulos: [] } as T, text: "", model: "fake", usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 }, costMicros: 0, spendEntryId: 0, ruleVersions: {}, webSources: [] }) } as LlmGateway,
    };
    expect(await runEdit((await claimRun(new Date()))!, deps)).toBe("done");

    const [done] = await getDb().select().from(schema.editRuns).where(eq(schema.editRuns.id, runId));
    const notes = (done.notes ?? []).join("\n");
    // El clip pasó por la separación antes del montador y se quedó con su voz, sin su música.
    expect(fs.readFileSync(path.join(montadorDir, "separados.txt"), "utf8").trim().split("\n")).toHaveLength(1);
    expect(notes).toMatch(/Voz nativa: clip 1 sin su música; conserva su voz/);
    // Aunque Whisper no confirme la frase, no se pega otra voz encima: pasa al revisor.
    expect(speech).not.toHaveBeenCalled();
    expect(notes).toMatch(/no se añade ElevenLabs encima/);
    expect(notes).not.toMatch(/respaldo ElevenLabs/);
  } finally { splice.mockRestore(); }
}, 120_000);
