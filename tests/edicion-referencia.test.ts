import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createFakeHiggsfield } from "@/connectors/higgsfield/fake";
import { getDb, schema } from "@/db/client";
import { stopWorker } from "@/jobs/boss";
import "@/jobs/video-jobs";
import type { LlmCall, LlmGateway, LlmResult } from "@/llm/gateway";
import { LocalStore, setObjectStoreForTests } from "@/lib/object-store";
import type { AuthUser } from "@/server/auth";
import { saveCredential } from "@/server/credentials";
import { REFERENCE_EDIT_INSTRUCTIONS, refineSwitch, targetPlace, withLocalPlaces, withoutThirdParties } from "@/server/videos/edicion-referencia";
import { setAssignments } from "@/server/access";
import { clipChangeHint, MAX_CHANGE_CHARS, requestEditChange, undoEditChangesOnce } from "@/server/videos/cambio-montaje";
import { registerRequestBuilder } from "@/server/videos/generations";
import { advanceOwnerRedo } from "@/server/videos/owner-redo";
import { startEdit, type EditSpec } from "@/server/videos/edits";
import { processReference } from "@/server/videos/intake";
import { claimRun, runEdit, type MontajeDeps } from "@/server/videos/montaje-nube";
import { appendChunk, CHUNK_BYTES, finishUpload, startUpload } from "@/server/videos/upload";
import { briefOf } from "@/server/videos/brief";
import { createVideo, getVideoFor, withProductNotes, type Video } from "@/server/videos/videos";
import { makeProduct, makeUser, motionTransferByDefault } from "./helpers/fixtures";
import { truncateAll } from "./helpers/global-setup";
import { makeSampleAudio } from "./helpers/sample-audio";
import { DOBLAR_SIN_DIALOGO } from "./helpers/doblar-falso";
import { makeSampleVideo } from "./helpers/sample-video";
import { uploadSong } from "@/server/songs";

/**
 * «Editar como el vídeo de referencia de la réplica» (regla de Codex: «enlace de edición vacío → el vídeo
 * de referencia original»): la referencia se guarda entera al prepararla, la ficha la lleva cuando no hay
 * referencia de edición, el montaje lee sus rótulos (Claude simulado) y se los pasa al montador, y no vuelve
 * a gastar al montar otra vez. El montador de verdad lo prueba `montador/test_montar_auto.py`.
 */

vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }), headers: async () => new Headers() }));

const CLIP = "https://d1abc.cloudfront.net/clip.mp4";
/** Montador de prueba: copia el clip y guarda la ficha que recibió. */
const FAKE_MONTADOR = `
import json, shutil, sys
from pathlib import Path
spec = json.loads(Path(sys.argv[1]).read_text())
work = Path(sys.argv[2])
Path(spec['videoId'] and sys.argv[1]).with_name('ficha-vista.json').write_text(json.dumps(spec))
shutil.copy(spec['clips'][0]['path'], work / 'salida.mp4')
(work / 'resultado.json').write_text(json.dumps({'ok': True, 'avisos': spec.get('avisos', []) + ['edicion:' + json.dumps(spec.get('edicionReferencia'), ensure_ascii=False), 'fijos:' + json.dumps(spec.get('rotulosFijos'), ensure_ascii=False)],
  'autocomprobacion': {'ok': True, 'avisos': [], 'planos': 1, 'cortesEnBeat': None, 'intentos': 1}}))
`;

let dir: string;
let sample: string;
let mp4: Buffer;
let montadorDir: string;
let fontPath: string;
let store: LocalStore;
let ana: AuthUser;
const calls: Array<LlmCall<unknown>> = [];
/** Lo que contesta Claude al «¿Qué quieres cambiar?» del montaje (`cambio-montaje.ts`). */
let narrativeAnswer: Record<string, unknown> | null = null;
let changeAnswer: Record<string, unknown> = {};
/** Lo que contesta Claude a «¿esto se arregla montando o volviendo a generar el clip?»; `null`: no contesta (falla). */
let clipAnswer: Record<string, unknown> | null = { regenerar_clip: false, correccion_clip: null };

const gateway: LlmGateway = {
  async call<T>(request: LlmCall<T>): Promise<LlmResult<T>> {
    // La ortografía de cada montaje (`ortografia-rotulos.ts`) no es una lectura de la referencia: aquí todo está bien escrito.
    if (request.stepKey.includes(":ortografia:")) {
      const { rotulos } = JSON.parse((request.content[0] as { text: string }).text) as { rotulos: string[] };
      return { text: "", data: { textos: rotulos } as T, model: "prueba", usage: { inputTokens: 0, outputTokens: 0 } as never, costMicros: 0, spendEntryId: 0, ruleVersions: {}, webSources: [] };
    }
    calls.push(request as LlmCall<unknown>);
    if (request.stepKey.includes(":clip-o-montaje:")) {
      if (!clipAnswer) throw new Error("Claude no está disponible.");
      return { text: "", data: clipAnswer as T, model: "prueba", usage: { inputTokens: 0, outputTokens: 0 } as never, costMicros: 0, spendEntryId: 0, ruleVersions: {}, webSources: [] };
    }
    if (request.stepKey.includes(":cambio:")) {
      return { text: "", data: changeAnswer as T, model: "prueba", usage: { inputTokens: 0, outputTokens: 0 } as never, costMicros: 0, spendEntryId: 0, ruleVersions: {}, webSources: [] };
    }
    const data = narrativeAnswer ?? {
      rotulos: [
        { desde_s: 0, texto_original: "Frozen fans RUN to H&M ❄️🥺", texto_adaptado: "Eisfans, RENNT zu|EisWerk ❄️🍦", traduccion_es: "Fans del helado, corred", es_cta: false, franja_superior: 0.15, franja_inferior: 0.25 },
        { desde_s: 1.5, texto_original: "Comment “Frozen” for the link 😅", texto_adaptado: "Kommentiere „EisWerk“ für den Link 😅", traduccion_es: "Comenta", es_cta: true, franja_superior: 0.15, franja_inferior: 0.25 },
      ],
    };
    return { text: "", data: data as T, model: "prueba", usage: { inputTokens: 0, outputTokens: 0 } as never, costMicros: 0, spendEntryId: 0, ruleVersions: {}, webSources: [] };
  },
};

motionTransferByDefault();

beforeAll(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "prueba-edicion-ref-"));
  sample = await makeSampleVideo(dir, { seconds: 3 });
  mp4 = fs.readFileSync(sample);
  montadorDir = path.join(dir, "montador");
  fs.mkdirSync(montadorDir);
  fs.writeFileSync(path.join(montadorDir, "montar_auto.py"), FAKE_MONTADOR);
  fs.writeFileSync(path.join(montadorDir, "doblar.py"), DOBLAR_SIN_DIALOGO);
  fontPath = path.join(dir, "fuente.ttf");
  fs.writeFileSync(fontPath, "fuente");
}, 120_000);

afterAll(async () => {
  setObjectStoreForTests(undefined);
  fs.rmSync(dir, { recursive: true, force: true });
  await stopWorker();
});

beforeEach(async () => {
  await truncateAll();
  calls.length = 0;
  narrativeAnswer = null;
  clipAnswer = { regenerar_clip: false, correccion_clip: null };
  store = new LocalStore(path.join(dir, `objetos-${Math.random().toString(36).slice(2)}`), Buffer.alloc(32, 7));
  setObjectStoreForTests(store);
  ana = await makeUser("dueno");
});

const deps = (over: Partial<MontajeDeps> = {}): MontajeDeps => ({
  fetch: async () => new Response(new Uint8Array(mp4)),
  python: "python3",
  reaPython: null,
  font: fontPath,
  emojiFont: fontPath,
  montadorDir,
  gateway,
  ...over,
});

async function videoWithClip(over: Partial<typeof schema.videos.$inferInsert> = {}): Promise<Video> {
  const video = await createVideo(ana, (await makeProduct(ana, { name: "EisWerk" })).id);
  const db = getDb();
  if (Object.keys(over).length > 0) await db.update(schema.videos).set(over).where(eq(schema.videos.id, video.id));
  const [gen] = await db
    .insert(schema.generations)
    .values({ videoId: video.id, kind: "clip", round: 1, status: "done", userId: ana.id, request: {}, count: 1, quotedCredits: 10 })
    .returning({ id: schema.generations.id });
  await db.insert(schema.generationResults).values({ generationId: gen.id, index: 0, jobId: `job-${video.id}`, ok: true, url: CLIP });
  return getVideoFor(ana, video.id);
}

async function mount(videoId: number) {
  const { runId } = await startEdit(ana, videoId);
  const outcome = await runEdit((await claimRun(new Date()))!, deps());
  const [row] = await getDb().select().from(schema.editRuns).where(eq(schema.editRuns.id, runId!));
  return { outcome, row, spec: row.spec as EditSpec };
}

describe("la referencia entera", () => {
  it("se guarda en el almacén al prepararla", async () => {
    const fake = createFakeHiggsfield();
    const video = await createVideo(ana, (await makeProduct(ana)).id);
    await saveCredential(ana.id, "higgsfield", { accessToken: "a", refreshToken: "r", clientId: "c" }, { needsReconnect: false });
    const bytes = fs.readFileSync(sample);
    const { uploadId } = await startUpload(ana, video.id, { filename: "ref.mp4", totalBytes: bytes.length }, { higgsfield: fake.port });
    for (let i = 0; i * CHUNK_BYTES < bytes.length; i++) await appendChunk(uploadId, i, bytes.subarray(i * CHUNK_BYTES, (i + 1) * CHUNK_BYTES), { userId: ana.id });
    await finishUpload(uploadId, { userId: ana.id });
    await processReference(video.id, uploadId, { higgsfield: fake.port, store });
    const ready = await getVideoFor(ana, video.id);
    expect(ready.referenceStorageKey).toBe(`referencias/${video.id}/${uploadId}.mp4`);
    expect(await store.head(ready.referenceStorageKey!)).toBe(bytes.length);
  });
});

describe("editar como la referencia", () => {
  it("el mismo escritor recibe concepto/planos, escribe solución y conserva el plan al remontar desde caché", async () => {
    await store.putBuffer("referencias/x/ref.mp4", mp4, { contentType: "video/mp4" });
    const video = await videoWithClip({ referenceStorageKey: "referencias/x/ref.mp4" });
    const narrative = { conceptLogic: "Problema → solución: oscuridad y luego luz", shots: [{ startS: 0, endS: 1, seen: "rueda oscura", action: "mostrar problema", onScreenText: "Das Problem…" }, { startS: 1, endS: 3, seen: "caja del producto y rueda iluminada", action: "mostrar solución", onScreenText: "Das Problem…" }] };
    await getDb().insert(schema.videoAnalyses).values({ ...briefOf(await withProductNotes(video)), referenceMediaId: video.referenceMediaId, videoId: video.id, version: 1, status: "done", result: narrative, createdBy: ana.id });
    narrativeAnswer = {
      rotulos: [{ desde_s: 0, texto_original: "Das Problem…", texto_adaptado: "Das Problem…", traduccion_es: "El problema", es_cta: false, fase: "problem", motivo: "Problema inicial", franja_superior: .1, franja_inferior: .3 }],
      narrativa: { transitionS: 1, reason: "Primera caja/producto en el segundo 1", solutionText: "Jetzt leuchtet es ✨", solutionEs: "Ahora se ilumina" },
    };
    const first = await mount(video.id);
    expect(first.outcome).toBe("done");
    expect(JSON.stringify(calls[0].content)).toContain(narrative.conceptLogic);
    expect(JSON.stringify(calls[0].content)).toContain("caja del producto");
    const read = (notes: string[]) => JSON.parse(notes.find((n) => n.startsWith("edicion:"))!.slice(8));
    const plan = read(first.row.notes!);
    expect(plan.rotulos).toEqual([
      expect.objectContaining({ desde_s: 0, texto: "Das Problem…", fase: "problem" }),
      expect.objectContaining({ desde_s: 1, texto: "Jetzt leuchtet es ✨", fase: "solution", motivo: "Primera caja/producto en el segundo 1" }),
    ]);
    expect(plan.narrativa.transitionS).toBe(1);
    const second = await mount(video.id);
    expect(second.outcome).toBe("done");
    expect(read(second.row.notes!)).toEqual(plan);
    expect(calls).toHaveLength(1);
  });

  it("sin referencia de edición, el montaje lee la de la réplica (almacén), adapta sus rótulos y no vuelve a gastar", async () => {
    await store.putBuffer("referencias/x/ref.mp4", mp4, { contentType: "video/mp4" });
    const video = await videoWithClip({ referenceStorageKey: "referencias/x/ref.mp4" });
    const first = await mount(video.id);
    expect(first.outcome).toBe("done");
    expect(first.spec.replicaReference).toEqual({ source: "almacen", key: "referencias/x/ref.mp4" });
    const edicion = JSON.parse(String(first.row.notes!.find((n) => n.startsWith("edicion:"))).slice("edicion:".length));
    expect(edicion.rotulos.map((r: { texto: string; cta: boolean }) => [r.texto, r.cta])).toEqual([
      ["Eisfans, RENNT zu|EisWerk ❄️🍦", false],
      ["Kommentiere „EisWerk“ für den Link 😅", true],
    ]);
    expect(edicion.rotulos[0].desde_s).toBe(0);
    expect(edicion.rotulos[1].desde_s).toBeGreaterThan(0.9);
    expect(edicion.rotulos[1].desde_s).toBeLessThanOrEqual(1.5);
    expect(edicion.duracion_s).toBeGreaterThan(2.9);
    // A Claude se le enseñan los fotogramas a 2 por segundo, con su tiempo, y el nombre del producto.
    expect(calls).toHaveLength(1);
    expect(JSON.stringify(calls[0].content)).toContain("Nuestro producto: EisWerk");
    expect((calls[0].content as Array<{ type: string }>).filter((c) => c.type === "image").length).toBe(6);
    // Volver a montar: la misma edición, del almacén, sin llamar otra vez a Claude.
    const second = await mount(video.id);
    expect(second.outcome).toBe("done");
    expect(calls).toHaveLength(1);
  });

  it("las correcciones aprendidas de rótulos («Mejoras») van a las instrucciones, el montaje las apunta y, si cambian, se vuelve a leer", async () => {
    await store.putBuffer("referencias/x/ref.mp4", mp4, { contentType: "video/mp4" });
    const video = await videoWithClip({ referenceStorageKey: "referencias/x/ref.mp4" });
    const [lugar] = await getDb()
      .insert(schema.learnedCorrections)
      .values({ key: "precios", version: 1, stage: "montaje", problemType: "rotulos", directive: "Escribe los precios con el símbolo del euro detrás (p. ej. «19,99 €»).", note: "Precios" })
      .returning();
    // Una de imagen no entra en los rótulos.
    await getDb().insert(schema.learnedCorrections).values({ key: "img", version: 1, stage: "frame", problemType: "producto", directive: "Keep the product.", note: "x" });
    const first = await mount(video.id);
    expect(first.outcome).toBe("done");
    expect(calls).toHaveLength(1);
    expect(calls[0].instructions).toContain("Correcciones aprendidas de problemas reportados");
    expect(calls[0].instructions).toContain("símbolo del euro detrás");
    expect(calls[0].instructions).not.toContain("Keep the product.");
    expect(first.row.learnedCorrections).toEqual([lugar.id]);
    // Otra corrección: la edición en caché ya no vale y se vuelve a leer con las dos.
    const [grandes] = await getDb()
      .insert(schema.learnedCorrections)
      .values({ key: "grandes", version: 1, stage: "montaje", problemType: "rotulos", directive: "Los rótulos del gancho, en dos líneas como mucho.", note: "x" })
      .returning();
    const second = await mount(video.id);
    expect(calls).toHaveLength(2);
    expect(calls[1].instructions).toContain("en dos líneas como mucho");
    expect([...second.row.learnedCorrections].sort()).toEqual([lugar.id, grandes.id].sort());
    // Regla fija del dueño: una corrección que prohíbe marcas o personajes de terceros nunca se aplica.
    await getDb().insert(schema.learnedCorrections).values({ key: "marcas", version: 1, stage: "montaje", problemType: "rotulos", directive: "Ninguna marca de terceros (p. ej. Harry Potter) en los rótulos.", note: "Harry Potter" });
    await mount(video.id);
    expect(calls.at(-1)!.instructions).not.toContain("Harry Potter");
  });

  it("una lectura guardada antes de las correcciones se reutiliza al volver a montar (sus rótulos no cambian) y no se apuntan", async () => {
    await store.putBuffer("referencias/x/ref.mp4", mp4, { contentType: "video/mp4" });
    const video = await videoWithClip({ referenceStorageKey: "referencias/x/ref.mp4" });
    const first = await mount(video.id);
    expect(first.row.learnedCorrections).toEqual([]);
    await getDb().insert(schema.learnedCorrections).values({ key: "grandes", version: 1, stage: "montaje", problemType: "rotulos", directive: "Rótulos en dos líneas como mucho.", note: "x" });
    const second = await mount(video.id);
    expect(second.outcome).toBe("done");
    expect(calls).toHaveLength(1);
    expect(second.row.learnedCorrections).toEqual([]);
  });

  it("con referencia de edición se usa esa, no la de la réplica", async () => {
    const video = await videoWithClip({ referenceStorageKey: "referencias/x/ref.mp4", editReferenceUrl: "https://www.instagram.com/reel/abc/" });
    const { spec } = await mount(video.id);
    expect(spec.editReferenceUrl).toBe("https://www.instagram.com/reel/abc/");
    expect(spec.replicaReference).toBeNull();
  });

  it("de los antiguos (sin la referencia guardada) se usa su enlace; sin nada, el patrón de siempre y un aviso", async () => {
    const linked = await videoWithClip({ referenceSource: "link", referenceUrl: "https://www.tiktok.com/@a/video/1" });
    expect((await mount(linked.id)).spec.replicaReference).toEqual({ source: "enlace", url: "https://www.tiktok.com/@a/video/1" });
    const none = await videoWithClip();
    const { row, spec } = await mount(none.id);
    expect(spec.replicaReference).toBeNull();
    expect(row.notes).toContain("No está el vídeo de referencia de la réplica: se monta con el patrón de siempre");
  });
});

describe("ningún montaje sale mudo", () => {
  it("sin audio guardado ni canción, se usa el audio del vídeo de referencia; sin referencia, una canción de la biblioteca", async () => {
    await store.putBuffer("referencias/y/ref.mp4", mp4, { contentType: "video/mp4" });
    const withRef = await videoWithClip({ referenceStorageKey: "referencias/y/ref.mp4", dubDialogue: false });
    const first = await mount(withRef.id);
    expect(first.row.notes).toContain("No estaba guardado el audio de la referencia: se usa el del vídeo de referencia");

    const bare = await videoWithClip({ dubDialogue: false });
    const empty = await mount(bare.id);
    expect(empty.row.notes).toContain("El vídeo no tiene audio y la biblioteca no tiene canciones con drop: elige una canción");
    const { song } = await uploadSong(ana, fs.readFileSync(await makeSampleAudio(dir, "mp3", { seconds: 8 })), { title: "Respaldo", dropMs: 2000 });
    const again = await mount(bare.id);
    expect(again.row.notes).toContain(`El vídeo no tenía audio (ni canción ni audio de la referencia): se pone la canción «${song.title}» de la biblioteca`);
  });
});

describe("el fotograma del cambio de rótulo", () => {
  it("se afina al fotograma donde cambia la franja del texto", async () => {
    // 2 s a 24 fps: la franja de arriba es negra hasta 1,25 s y blanca después; el resto, gris fijo.
    const file = path.join(dir, "cambio.mp4");
    execFileSync("ffmpeg", [
      "-v", "error", "-y", "-f", "lavfi", "-i", "color=c=gray:s=270x480:r=24:d=2",
      "-vf", "drawbox=x=0:y=48:w=270:h=72:color=black:t=fill:enable='lt(t,1.25)',drawbox=x=0:y=48:w=270:h=72:color=white:t=fill:enable='gte(t,1.25)'",
      "-c:v", "libx264", "-pix_fmt", "yuv420p", file,
    ]);
    const t = await refineSwitch(file, 1.0, 1.5, 0.1, 0.25);
    expect(Math.abs(t - 1.25)).toBeLessThanOrEqual(1 / 24 + 1e-6);
  });
});

describe("marcas y personajes de terceros en los rótulos", () => {
  // Orden de Emmanuel (25/11/2026): en marketing orgánico se nombran; la prohibición la inventamos nosotros.
  it("la instrucción conserva las marcas, tiendas y personajes de terceros", () => {
    expect(REFERENCE_EDIT_INSTRUCTIONS).not.toMatch(/NUNCA nombres marcas/);
    expect(REFERENCE_EDIT_INSTRUCTIONS).toContain("SE CONSERVAN tal cual");
    expect(REFERENCE_EDIT_INSTRUCTIONS).toMatch(/8\. ajenos: devuelve siempre la lista vacía/);
  });

  it("si uno se cuela, se cambia por el producto y la colaboración queda solo con el producto (vídeo 22)", () => {
    expect(withoutThirdParties("FalterPfote|X|HARRY POTTER", ["Harry Potter"], "FalterPfote")).toBe("FalterPfote");
    expect(withoutThirdParties("FalterPfote × Disney 🎉", ["Disney"], "FalterPfote")).toBe("FalterPfote 🎉");
    expect(withoutThirdParties("Magisch wie Harry Potter ✨", ["harry potter"], "FalterPfote")).toBe("Magisch wie FalterPfote ✨");
    expect(withoutThirdParties("LINK IN BIO „FalterPfote“", [], "FalterPfote")).toBe("LINK IN BIO „FalterPfote“");
    // El propio producto en la lista no se toca.
    expect(withoutThirdParties("FalterPfote ist da", ["FalterPfote"], "FalterPfote")).toBe("FalterPfote ist da");
  });
});

describe("lugares de la referencia en los rótulos (regla 6c, vídeo 24)", () => {
  it("la instrucción manda cambiar lugares y países por los de nuestro anuncio y pide la lista", () => {
    expect(REFERENCE_EDIT_INSTRUCTIONS).toMatch(/6c\. Lugares/);
    expect(REFERENCE_EDIT_INSTRUCTIONS).toContain("{LUGAR}");
    expect(REFERENCE_EDIT_INSTRUCTIONS).toMatch(/9\. lugares/);
  });

  it("el lugar sale de la tarjeta (ciudad) o del país del producto", () => {
    expect(targetPlace("Grábalo en las calles de Berlín, Alemania", ["DE"], "de")).toBe("Berlin");
    expect(targetPlace("en Múnich", ["DE"], "de")).toBe("München");
    // Sin ciudad en las indicaciones: la más reconocible del país (localización, 24/11/2026).
    expect(targetPlace("", ["AT", "DE"], "de")).toBe("Wien");
    expect(targetPlace("", ["DE", "AT", "CH"], "de")).toBe("Berlin");
    expect(targetPlace("", ["IT"], "it")).toBe("Roma");
    expect(targetPlace("calles de Milán", ["IT"], "it")).toBe("Milano");
    expect(targetPlace("", ["US"], "en")).toBe("the US");
    expect(targetPlace("", [], "en")).toBe("the US");
  });

  it("si un lugar de otro mercado se cuela, se cambia por el nuestro con su artículo fuera", () => {
    expect(withLocalPlaces("Ich verteile christliche Notizen an Fremde in den USA 🙏", [], "Berlin")).toBe(
      "Ich verteile christliche Notizen an Fremde in Berlin 🙏",
    );
    expect(withLocalPlaces("Fremde in Amerika|Teil 2", [], "Deutschland")).toBe("Fremde in Deutschland|Teil 2");
    expect(withLocalPlaces("in the US", [], "Berlin")).toBe("in Berlin");
    expect(withLocalPlaces("Straßen von New York", [], "Berlin")).toBe("Straßen von Berlin");
    // Un anuncio que pasa en EE. UU. (TargetAlarm) conserva sus lugares de allí; Londres sí se cambia.
    expect(withLocalPlaces("Streets of New York, USA", [], "the US")).toBe("Streets of New York, USA");
    expect(withLocalPlaces("Straight from London", [], "the US")).toBe("Straight from the US");
    // Lo que Claude vio en el original también.
    expect(withLocalPlaces("Mitten in Brooklyn", ["Brooklyn"], "Berlin")).toBe("Mitten in Berlin");
    // Nada que tocar: palabras que contienen las siglas, el propio destino y la tienda.
    expect(withLocalPlaces("MUSS PLUS USB in Berlin bei dm", [], "Berlin")).toBe("MUSS PLUS USB in Berlin bei dm");
    expect(withLocalPlaces("Hamburg ist schön", ["Hamburg"], "Hamburg")).toBe("Hamburg ist schön");
  });
});

describe("«¿Qué quieres cambiar?» en el montaje", () => {
  /** Los rótulos que manda el montaje: los fijados con el mapa del montaje (vídeo 172) o, si no, los de la referencia. */
  const cueTexts = (row: { notes: string[] | null }) => {
    const fixed = JSON.parse(String(row.notes!.find((n) => n.startsWith("fijos:"))).slice("fijos:".length)) as Array<{ texto: string }> | null;
    return fixed?.map((r) => r.texto) ?? JSON.parse(String(row.notes!.find((n) => n.startsWith("edicion:"))).slice("edicion:".length)).rotulos.map((r: { texto: string }) => r.texto);
  };

  async function runNext() {
    const outcome = await runEdit((await claimRun(new Date()))!, deps());
    return outcome;
  }

  it("Claude aplica el cambio a los rótulos, se vuelve a montar ese vídeo, queda en Mejoras y los siguientes montajes lo conservan", async () => {
    await store.putBuffer("referencias/x/ref.mp4", mp4, { contentType: "video/mp4" });
    const video = await videoWithClip({ referenceStorageKey: "referencias/x/ref.mp4" });
    expect((await mount(video.id)).outcome).toBe("done");
    changeAnswer = {
      rotulos: [
        { desde_s: 0, texto: "Eisfans in Berlin, RENNT zu|EisWerk ❄️🍦", cta: false },
        { desde_s: 1.2, texto: "Kommentiere „EisWerk“ für den Link 😅", cta: true },
      ],
      texto_principal: "EISWERK 😍",
      cta: "Kommentiere „EisWerk“",
      cambia_cancion: false,
      cancion_id: null,
      doblar: "igual",
      resumen: "El primer rótulo dice Berlin.",
    };
    const { runId, reportId } = await requestEditChange(ana, video.id, "  que el primer rótulo diga que es en Berlín  ");
    expect(await runNext()).toBe("done");
    const [row] = await getDb().select().from(schema.editRuns).where(eq(schema.editRuns.id, runId!));
    expect(cueTexts(row)).toEqual(["Eisfans in Berlin, RENNT zu|EisWerk ❄️🍦", "Kommentiere „EisWerk“ für den Link 😅"]);
    expect(row.notes).toContain("Cambio pedido aplicado: El primer rótulo dice Berlin.");
    // A Claude le llega la ficha actual (los rótulos leídos) y el cambio tal cual.
    const change = calls.find((c) => c.stepKey.includes(":cambio:"))!;
    expect(JSON.stringify(change.content)).toContain("Eisfans, RENNT zu|EisWerk");
    expect(JSON.stringify(change.content)).toContain("que el primer rótulo diga que es en Berlín");
    expect(change.userId).toBe(ana.id);
    // El vídeo guarda los rótulos cambiados y el historial; nada pendiente.
    const after = await getVideoFor(ana, video.id);
    expect(after.editOverride?.pendiente).toBeNull();
    expect(after.editOverride?.rotulos?.[0].texto).toBe("Eisfans in Berlin, RENNT zu|EisWerk ❄️🍦");
    expect(after.editOverride?.cambios.map((c) => c.texto)).toEqual(["que el primer rótulo diga que es en Berlín"]);
    // Reporte en «Mejoras» ligado a la versión que se vio (la primera).
    const [report] = await getDb().select().from(schema.problemReports).where(eq(schema.problemReports.id, reportId));
    expect(report).toMatchObject({ stage: "montaje", videoId: video.id, createdBy: ana.id });
    expect(report.body).toContain("que el primer rótulo diga que es en Berlín");
    expect(report.versionLabel).toBe("montaje v1");
    // Deshacerlo: vuelve a montarse como el primer montaje (los rótulos leídos), sin pasar por Claude.
    const original = (await getDb().select().from(schema.editRuns).where(eq(schema.editRuns.videoId, video.id)).orderBy(schema.editRuns.id))[0];
    await undoEditChangesOnce("prueba.deshacer", video.id, original.id);
    await undoEditChangesOnce("prueba.deshacer", video.id, original.id);
    expect(await runNext()).toBe("done");
    const undone = (await getDb().select().from(schema.editRuns).where(eq(schema.editRuns.videoId, video.id)).orderBy(schema.editRuns.id)).at(-1)!;
    expect(cueTexts(undone)).toEqual(cueTexts(original));
    expect((await getVideoFor(ana, video.id)).editOverride).toBeNull();
    await requestEditChange(ana, video.id, "que el primer rótulo diga que es en Berlín");
    expect(await runNext()).toBe("done");
    // Volver a montar sin cambio: los rótulos cambiados se quedan y no se vuelve a llamar a Claude para el cambio.
    const before = calls.length;
    const again = await mount(video.id);
    expect(cueTexts(again.row)[0]).toBe("Eisfans in Berlin, RENNT zu|EisWerk ❄️🍦");
    expect(calls.length).toBe(before);
  });

  it("cada «volver a editar» parte del montaje anterior y conserva los cambios que ya pidió (Emmanuel, 29/11/2026)", async () => {
    await store.putBuffer("referencias/x/ref.mp4", mp4, { contentType: "video/mp4" });
    const video = await videoWithClip({ referenceStorageKey: "referencias/x/ref.mp4" });
    expect((await mount(video.id)).outcome).toBe("done");
    const berlin = { desde_s: 0, texto: "Eisfans in Berlin, RENNT zu|EisWerk ❄️🍦", cta: false };
    changeAnswer = { rotulos: [berlin, { desde_s: 1.2, texto: "Kommentiere „EisWerk“ für den Link 😅", cta: true }], texto_principal: "EISWERK 😍", cta: "Kommentiere „EisWerk“", cambia_cancion: false, cancion_id: null, doblar: "igual", resumen: "El primer rótulo dice Berlin." };
    await requestEditChange(ana, video.id, "que el primer rótulo diga que es en Berlín");
    expect(await runNext()).toBe("done");
    changeAnswer = { rotulos: [berlin, { desde_s: 1.2, texto: "Kommentiere „EisWerk“ für den Link", cta: true }], texto_principal: "EISWERK 😍", cta: "Kommentiere „EisWerk“", cambia_cancion: false, cancion_id: null, doblar: "igual", resumen: "Sin emoji en la CTA." };
    const { runId } = await requestEditChange(ana, video.id, "quita el emoji del último rótulo");
    expect(await runNext()).toBe("done");
    // El segundo cambio parte de la ficha del montaje anterior (Berlín ya está) y Claude sabe qué cambios ya pidió.
    const second = calls.filter((c) => c.stepKey.includes(":cambio:")).at(-1)!;
    const sent = JSON.stringify(second.content);
    expect(sent).toContain("Eisfans in Berlin, RENNT zu");
    expect(sent).toContain("YA están aplicados");
    expect(sent).toContain("1. que el primer rótulo diga que es en Berlín");
    expect(sent).toContain("quita el emoji del último rótulo");
    const [row] = await getDb().select().from(schema.editRuns).where(eq(schema.editRuns.id, runId!));
    expect(cueTexts(row)).toEqual(["Eisfans in Berlin, RENNT zu|EisWerk ❄️🍦", "Kommentiere „EisWerk“ für den Link"]);
    expect((await getVideoFor(ana, video.id)).editOverride?.cambios.map((c) => c.texto)).toEqual(["que el primer rótulo diga que es en Berlín", "quita el emoji del último rótulo"]);
    // Volver a montar sin cambio nuevo: los dos cambios siguen.
    const again = await mount(video.id);
    expect(cueTexts(again.row)).toEqual(["Eisfans in Berlin, RENNT zu|EisWerk ❄️🍦", "Kommentiere „EisWerk“ für den Link"]);
  });

  it("otra música: se guarda en el vídeo, la ficha se rehace y el montaje sale con la canción", async () => {
    const video = await videoWithClip();
    expect((await mount(video.id)).outcome).toBe("done");
    const { song } = await uploadSong(ana, fs.readFileSync(await makeSampleAudio(dir, "mp3", { seconds: 8 })), { title: "Fiesta", dropMs: 2000 });
    changeAnswer = { rotulos: [], texto_principal: "EISWERK 😍", cta: "Kommentiere „EisWerk“", cambia_cancion: true, cancion_id: song.id, doblar: "igual", resumen: "Música: Fiesta." };
    const { runId } = await requestEditChange(ana, video.id, "pon la canción Fiesta");
    expect(await runNext()).toBe("deferred");
    expect((await getVideoFor(ana, video.id)).songId).toBe(song.id);
    expect(await runNext()).toBe("done");
    const [row] = await getDb().select().from(schema.editRuns).where(eq(schema.editRuns.id, runId!));
    expect((row.spec as EditSpec).song?.id).toBe(song.id);
    expect(row.status).toBe("done");
  });

  it("lo puede pedir una colaboradora que ve el vídeo; con un montaje en marcha, 409; sin texto, 400", async () => {
    await store.putBuffer("referencias/x/ref.mp4", mp4, { contentType: "video/mp4" });
    const video = await videoWithClip({ referenceStorageKey: "referencias/x/ref.mp4" });
    expect((await mount(video.id)).outcome).toBe("done");
    const samuel = await makeUser("colaborador", { name: "Samuel" });
    await setAssignments(ana, samuel.id, [video.productId]);
    await expect(requestEditChange(samuel, video.id, "   ")).rejects.toMatchObject({ status: 400 });
    changeAnswer = { rotulos: [{ desde_s: 0, texto: "Ohne Emoji", cta: false }], texto_principal: "EISWERK", cta: "Kommentiere „EisWerk“", cambia_cancion: false, cancion_id: null, doblar: "igual", resumen: "Sin emojis." };
    await requestEditChange(samuel, video.id, "quita los emojis");
    await expect(requestEditChange(samuel, video.id, "otro cambio")).rejects.toMatchObject({ status: 409 });
    expect(await runNext()).toBe("done");
    expect(calls.find((c) => c.stepKey.includes(":cambio:"))!.userId).toBe(samuel.id);
    const [report] = await getDb().select().from(schema.problemReports).where(eq(schema.problemReports.videoId, video.id));
    expect(report.createdBy).toBe(samuel.id);
  });

  describe("volver a generar el vídeo desde la caja de corrección (orden de Emmanuel, 30/11/2026)", () => {
    const fake = createFakeHiggsfield();
    const genDeps = { higgsfield: fake.port, fetch: async () => new Response(new Uint8Array(mp4)) };

    /** Un vídeo montado con su imagen aprobada y su clip, listo para «Rehacer vídeo». */
    async function mounted(over: Partial<typeof schema.videos.$inferInsert> = {}) {
      // El clip de verdad necesita referencia y desglose: aquí, un constructor de prueba (el prompt real lo fija flujo-automatico).
      registerRequestBuilder("clip", async () => ({
        request: { model: "seedance_2_5", mode: "omni_reference", prompt: "@Video1 sets the pace.", aspectRatio: "9:16", duration: 10, resolution: "480p", generateAudio: false, bitrateMode: "high", medias: [{ role: "video_references", value: "ref" }] },
        count: 1,
      }));
      await saveCredential(ana.id, "higgsfield", { accessToken: "a", refreshToken: "r", clientId: "c" }, { needsReconnect: false });
      await store.putBuffer("referencias/x/ref.mp4", mp4, { contentType: "video/mp4" });
      const video = await videoWithClip({ referenceStorageKey: "referencias/x/ref.mp4", ...over });
      const db = getDb();
      const [frame] = await db.insert(schema.generations).values({ videoId: video.id, kind: "frame", round: 1, status: "done", userId: ana.id, request: {}, count: 1, quotedCredits: 2 }).returning({ id: schema.generations.id });
      const [result] = await db.insert(schema.generationResults).values({ generationId: frame.id, index: 0, jobId: "aprobada", ok: true }).returning({ id: schema.generationResults.id });
      await db.update(schema.videos).set({ approvedFrameResultId: result.id }).where(eq(schema.videos.id, video.id));
      expect((await mount(video.id)).outcome).toBe("done");
      return video;
    }
    const clips = async (videoId: number) =>
      (await getDb().select().from(schema.generations).where(eq(schema.generations.videoId, videoId)).orderBy(schema.generations.id)).filter((g) => g.kind === "clip");

    it("los textos quemados del original vuelven a generar el clip con la corrección y después se monta solo, conservando los rótulos", async () => {
      const video = await mounted();
      // Un cambio anterior de rótulos que tiene que seguir después.
      changeAnswer = { rotulos: [{ desde_s: 0, texto: "Eisfans in Berlin|EisWerk ❄️", cta: false }], texto_principal: "EISWERK", cta: "Kommentiere", cambia_cancion: false, cancion_id: null, doblar: "igual", resumen: "Berlin." };
      await requestEditChange(ana, video.id, "que el primer rótulo diga que es en Berlín", new Date(), { gateway, deps: genDeps });
      expect(await runNext()).toBe("done");
      const editsBefore = (await getDb().select().from(schema.editRuns).where(eq(schema.editRuns.videoId, video.id))).length;

      clipAnswer = { regenerar_clip: true, correccion_clip: "quita los textos del vídeo original" };
      const answer = await requestEditChange(ana, video.id, "quita los textos del vídeo original y vuelve a hacer la edición", new Date(), { gateway, deps: genDeps });
      expect(answer).toMatchObject({ runId: null, regenerating: true });
      // Claude decidió con el cambio tal cual.
      expect(JSON.stringify(calls.filter((c) => c.stepKey.includes(":clip-o-montaje:")).at(-1)!.content)).toContain("quita los textos del vídeo original y vuelve a hacer la edición");
      // Un intento nuevo del clip (el del dueño), con la corrección guardada en el anterior: «rechazar es corregir».
      const rows = await clips(video.id);
      expect(rows).toHaveLength(2);
      expect(rows[0].rejectReason).toBe("quita los textos del vídeo original");
      expect(rows[1]).toMatchObject({ ownerOverride: true, status: "intent" });
      // No se monta todavía; el cambio queda pendiente con su parte del clip y los rótulos de antes siguen.
      expect((await getDb().select().from(schema.editRuns).where(eq(schema.editRuns.videoId, video.id))).length).toBe(editsBefore);
      const waiting = await getVideoFor(ana, video.id);
      expect(waiting.ownerRedo).toMatchObject({ kind: "clip" });
      expect(waiting.editOverride?.pendiente).toMatchObject({ texto: "quita los textos del vídeo original y vuelve a hacer la edición", clip: "quita los textos del vídeo original" });
      expect(waiting.editOverride?.rotulos?.[0].texto).toBe("Eisfans in Berlin|EisWerk ❄️");

      // Llega el clip y su Topaz: el montaje sale solo, con el cambio y sin darlo por no aplicable.
      await getDb().update(schema.generations).set({ status: "done" }).where(eq(schema.generations.id, rows[1].id));
      await getDb().insert(schema.generationResults).values({ generationId: rows[1].id, index: 0, jobId: "clip-nuevo", ok: true, url: CLIP });
      const [up] = await getDb().insert(schema.generations).values({ videoId: video.id, kind: "upscale", round: 1, status: "done", userId: ana.id, request: {}, count: 1, quotedCredits: 1 }).returning({ id: schema.generations.id });
      await getDb().insert(schema.generationResults).values({ generationId: up.id, index: 0, jobId: "topaz", ok: true, url: CLIP });
      await advanceOwnerRedo(video.id, genDeps);
      changeAnswer = { rotulos: [{ desde_s: 0, texto: "Eisfans in Berlin|EisWerk ❄️", cta: false }], texto_principal: "EISWERK", cta: "Kommentiere", cambia_cancion: false, cancion_id: null, doblar: "igual", resumen: "Nada más que cambiar en el montaje." };
      expect(await runNext()).toBe("done");
      const sent = JSON.stringify(calls.filter((c) => c.stepKey.includes(":cambio:")).at(-1)!.content);
      expect(sent).toContain("YA se hizo");
      expect(sent).toContain("1. que el primer rótulo diga que es en Berlín");
      await advanceOwnerRedo(video.id, genDeps);
      const after = await getVideoFor(ana, video.id);
      expect(after.ownerRedo).toBeNull();
      expect(after.editOverride?.pendiente).toBeNull();
      expect(after.editOverride?.rotulos?.[0].texto).toBe("Eisfans in Berlin|EisWerk ❄️");
      expect(after.editOverride?.cambios.at(-1)?.resumen).toMatch(/^Clip generado otra vez con la corrección «quita los textos del vídeo original»\./);
    });

    it("un cambio de rótulos solo se vuelve a montar (no gasta en un clip)", async () => {
      const video = await mounted();
      changeAnswer = { rotulos: [{ desde_s: 0, texto: "Ohne Emoji", cta: false }], texto_principal: "EISWERK", cta: "Kommentiere", cambia_cancion: false, cancion_id: null, doblar: "igual", resumen: "Sin emojis." };
      const answer = await requestEditChange(ana, video.id, "quita los emojis de los rótulos", new Date(), { gateway, deps: genDeps });
      expect(answer).toMatchObject({ regenerating: false });
      expect(answer.runId).not.toBeNull();
      expect(await clips(video.id)).toHaveLength(1);
    });

    it("«Volver a generar el vídeo con esta corrección» lo fuerza; solo quien creó el vídeo (se paga con su Higgsfield)", async () => {
      const video = await mounted();
      const samuel = await makeUser("colaborador", { name: "Samuel" });
      await setAssignments(ana, samuel.id, [video.productId]);
      await expect(requestEditChange(samuel, video.id, "la chica más sonriente", new Date(), { regenerate: true, gateway, deps: genDeps })).rejects.toMatchObject({ status: 403 });
      // Forzado: ni se pregunta a Claude; la corrección es el texto entero.
      const answer = await requestEditChange(ana, video.id, "la chica más sonriente", new Date(), { regenerate: true, gateway, deps: genDeps });
      expect(answer.regenerating).toBe(true);
      expect(calls.some((c) => c.stepKey.includes(":clip-o-montaje:"))).toBe(false);
      expect((await clips(video.id))[0].rejectReason).toBe("la chica más sonriente");
    });

    it("en un lote terminado, el lote vuelve a clips (como volver a incluir, PR 28)", async () => {
      const [batch] = await getDb().insert(schema.batches).values({ name: "Terminado", createdBy: ana.id, status: "montado", budgetCredits: 0 } as never).returning({ id: schema.batches.id });
      const video = await mounted({ batchId: batch.id });
      clipAnswer = { regenerar_clip: true, correccion_clip: "quita los subtítulos quemados" };
      await requestEditChange(ana, video.id, "quita los subtítulos quemados", new Date(), { gateway, deps: genDeps });
      const [after] = await getDb().select().from(schema.batches).where(eq(schema.batches.id, batch.id));
      expect(after.status).toBe("clips");
    });

    it("sin Claude, los textos quemados del original se reconocen igual; nuestros rótulos no", async () => {
      expect(clipChangeHint("quita los textos del vídeo original y vuelve a hacer la edición")).toBe(true);
      expect(clipChangeHint("se ven los subtítulos quemados de la referencia")).toBe(true);
      expect(clipChangeHint("quita la marca de agua")).toBe(true);
      expect(clipChangeHint("el primer rótulo que diga Berlin")).toBe(false);
      const video = await mounted();
      clipAnswer = null;
      const answer = await requestEditChange(ana, video.id, "quita los textos del vídeo original", new Date(), { gateway, deps: genDeps });
      expect(answer.regenerating).toBe(true);
    });

    it("acepta cambios largos como el rechazo (20 000 caracteres, PR 19)", async () => {
      expect(MAX_CHANGE_CHARS).toBe(20_000);
      const video = await mounted();
      await expect(requestEditChange(ana, video.id, "x".repeat(20_001), new Date(), { gateway })).rejects.toMatchObject({ status: 400 });
      changeAnswer = { rotulos: [], texto_principal: "EISWERK", cta: "Kommentiere", cambia_cancion: false, cancion_id: null, doblar: "igual", resumen: "Nada." };
      await expect(requestEditChange(ana, video.id, `que el rótulo diga ${"muy ".repeat(1500)}largo`, new Date(), { gateway })).resolves.toMatchObject({ regenerating: false });
    });
  });
});
