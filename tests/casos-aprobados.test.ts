/**
 * Banco de casos aprobados (docs/casos-aprobados.md): cada archivo de `casos-aprobados/` guarda los datos reales de un
 * vídeo que Emmanuel aprobó y lo que ese resultado cumple. Esta prueba comprueba, sin llamadas de pago (funciones puras y
 * dobles de Claude, de la web musical y de Higgsfield), que el código actual sigue produciendo lo mismo.
 *
 * - `estado: "protegido"`: tiene que cumplirse; si un cambio lo rompe, la prueba falla.
 * - `estado: "pendiente"`: el código de hoy NO lo reproduce (se hizo a mano). Corre con `it.fails`: el día que el código
 *   lo cumpla, la prueba avisa para pasarlo a «protegido».
 * - `sinAutomatizar`: pasos hechos a mano sin código que probar; salen como `it.todo`.
 */
import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { LlmGateway } from "@/llm/gateway";
import type { ReferencePerson } from "@/lib/video-people";

const saved = vi.hoisted(() => new Map<string, unknown>());
vi.mock("@/jobs/steps", async (original) => ({
  ...(await original<typeof import("@/jobs/steps")>()),
  runStep: async (_ctx: unknown, key: string, fn: () => Promise<unknown>) => {
    if (!saved.has(key)) saved.set(key, await fn());
    return saved.get(key);
  },
}));

import { lastOrFirstShots, bodyTrimFromNote } from "@/server/videos/body-note-trims";
import { allowsLibraryBody, bodyRangeFromPlan, cardPlanOf, ensureCardPlan, phaseOrders, type CardPlan } from "@/server/videos/card-plan";
import { anchorTiming, composeSong, normalizeTiming, referenceAnchors, type Transcript } from "@/server/videos/canciones";
import { personRequirements } from "@/server/videos/person-requirements";
import { openingPeoplePrompt, type ManifestItem } from "@/server/videos/manifest";
import { pickAvatar, requirementTag, type ChoosableAvatar } from "@/lib/avatar-choice";
import { lyricFragments, musicPhraseIsSpeech } from "@/server/videos/doblaje";
import { createHiggsfieldPort, HIGGSFIELD_DUBBING_FORBIDDEN } from "@/connectors/higgsfield/adapter";
import { normalizeReplicaLimit, type Analysis } from "@/server/videos/analysis";
import { bodyShotsOf, colorMismatch, multiShotsOf, productionPlanOf } from "@/server/videos/tomas";
import { briefOf } from "@/server/videos/brief";

const DIR = path.resolve(__dirname, "../casos-aprobados");
const TIPOS = ["historia-muse", "tramo-cuerpo", "limite-replica", "cancion-sincronia", "doblaje-solo-dialogo", "sin-higgsfield-doblaje", "personas", "personas-sin-notas", "plan-tarjeta", "cuerpo-generado", "plan-produccion"] as const;
type Tipo = typeof TIPOS[number];

interface VideoCaso {
  id: number; titulo: string; producto: string; tipo: string; nota: string | null; adaptacion: string | null;
  duracionMs: number; cortesMs: number[]; segundosGancho: number | null;
  cuerpos?: Array<{ id: number; cortesS: number[]; duracionS: number }>;
}
// Cada tipo lee sus propios campos del JSON (ver docs/casos-aprobados.md).
type Comprobacion = { tipo: Tipo; que: string; estado: "protegido" | "pendiente"; motivo?: string } & Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
interface Caso { caso: string; titulo: string; aprobado: { fecha: string; palabras: string; resultado: string }; video: VideoCaso | null; comprobaciones: Comprobacion[]; sinAutomatizar?: string[] }

const casos: Caso[] = fs.readdirSync(DIR).filter((f) => f.endsWith(".json") && !f.startsWith("._")).sort()
  .map((f) => JSON.parse(fs.readFileSync(path.join(DIR, f), "utf8")) as Caso);

const noClaude = { call: vi.fn(async () => { throw new Error("Este caso no debe llamar a Claude."); }) } as unknown as LlmGateway;
const gatewayDe = (data: unknown) => ({ call: vi.fn(async (request: unknown) => { void request; return { data }; }) });
const ctx = { jobName: "video.desglose", userId: 1, productId: 1 };

beforeEach(() => saved.clear());
afterAll(() => vi.unstubAllEnvs());

const verificar: Record<Tipo, (c: Comprobacion, caso: Caso) => Promise<void> | void> = {
  /** «los N últimos/primeros clips» del cuerpo: se calcula con los cortes, sin Claude, igual en el plan y en el montaje. */
  async "tramo-cuerpo"(c, caso) {
    const cuerpo = caso.video!.cuerpos!.find((b) => b.id === c.cuerpo)!;
    const limites = [0, ...cuerpo.cortesS, cuerpo.duracionS];
    expect(lastOrFirstShots(c.nota, limites)).toEqual(c.esperado);
    expect(await bodyTrimFromNote({ note: c.nota, bodyId: cuerpo.id, userId: 1, productId: 1, gateway: noClaude,
      inspect: async () => ({ durationS: cuerpo.duracionS, cutsS: cuerpo.cortesS }) })).toEqual({ ...c.esperado, automatic: true });
    const plan: CardPlan = { version: 1, bodySource: "library", orders: [{ id: 1, text: c.nota, phases: ["montaje"], verification: "cortes reales" }] };
    expect(bodyRangeFromPlan(plan, limites)).toEqual(c.esperado);
  },
  /**
   * El plan de producción antes de gastar (29/11/2026, vídeos 125, 143 y 144): qué tramo se replica (calculado con los
   * cortes) y qué tomas se generan con Seedance 2.5, en el orden de la tarjeta. `cuerpoModelo` es la respuesta del
   * desglose (doble de Claude) y `limiteVisualS` el momento que señala; el resto lo fija el código.
   */
  async "historia-muse"(c) {
    const { historiaPrompt } = await import("@/server/videos/desde-cero");
    let fin = 0;
    const places = c.tomas.map((t: { duracion: number; estado: number; videoPrompt: string }) => ({
      ...t, historia: true, sitio: "aparcamiento", sceneIndex: 0, continuidad: c.continuidad,
      estado: c.estados[t.estado], startS: fin, endS: fin += t.duracion,
    }));
    const modelo = "muse_video_2_0";
    const plan = productionPlanOf({ kind: "desde_cero", clipModel: modelo, segmentDurationMs: 30000, cutsMs: [] }, { places }, modelo);
    expect(plan.generated.map(g => g.index)).toEqual([0, 1]);
    const prompt = historiaPrompt(places, 1);
    expect(prompt).toContain("eight shots with hard cuts, ONE story");
    expect(prompt.match(/^Shot /gm)).toHaveLength(8);
    for (const texto of [c.continuidad, ...c.estados, "Never mix them."]) expect(prompt).toContain(texto);
  },
  "plan-produccion"(c, caso) {
    const v = caso.video!;
    const brief = { note: v.nota, adaptation: v.adaptacion, productNotes: null, answers: null };
    const body = (c.cuerpoModelo as Array<{ descripcion: string; durationS: number; speech?: string }>).map((shot) => ({
      durationS: shot.durationS, description: shot.descripcion, place: "place", action: shot.descripcion, keepObjects: [], peopleIds: [],
      productVisible: true, packagingVisible: false, workingVisible: true, search: "sitio", videoPrompt: shot.descripcion, speech: shot.speech ?? "",
    }));
    const result = normalizeReplicaLimit({ replicarHastaS: c.limiteVisualS ?? null, generatedBody: body } as unknown as Analysis, { cutsMs: v.cortesMs, segmentDurationMs: v.duracionMs }, brief);
    const plan = productionPlanOf({ kind: v.tipo, clipModel: c.modelo, segmentDurationMs: v.duracionMs, cutsMs: v.cortesMs }, result as unknown as Record<string, unknown>, c.modelo);
    expect(plan.replicated).toEqual(c.esperado.replicado);
    // Un clip por modelo y vídeo (orden de Emmanuel, 29/11/2026): UN clip de Muse por defecto con todas las escenas dentro.
    expect(plan.generated).toHaveLength(1);
    expect(plan.generated[0].model).toBe("muse_video_2_0");
    expect(plan.generated[0].scenes!.map((scene) => scene.description)).toEqual(c.esperado.tomas);
    expect(plan.generated[0].clipSeconds).toBeLessThanOrEqual(15);
    // Trazabilidad: qué frase de la tarjeta cubre cada escena (y ninguna de la parte de después cae en la réplica).
    if (c.cobertura) {
      const traced = productionPlanOf({ kind: v.tipo, clipModel: c.modelo, segmentDurationMs: v.duracionMs, cutsMs: v.cortesMs }, { ...(result as unknown as Record<string, unknown>), cardCoverage: c.cobertura }, c.modelo);
      expect(traced.generated[0].scenes!.map((scene) => scene.covers)).toEqual(c.esperado.cubre);
      for (const phrase of c.esperado.noEnLaReplica ?? []) expect(traced.replicatedCovers).not.toContain(phrase);
    }
    // Los colores que enumera la tarjeta, en su orden, son los de las escenas (comprobación determinista antes de gastar).
    const card = [v.nota, v.tipo === "adaptacion_concepto" ? v.adaptacion : null].filter(Boolean).join("\n");
    const conLuz = c.cuerpoModelo as Array<{ descripcion: string; luz?: string | null }>;
    expect(colorMismatch(card, conLuz.map((s) => ({ description: s.descripcion, ...(conLuz.some((x) => "luz" in x) ? { lightColor: s.luz ?? null } : {}) })))).toBeNull();
  },
  /** Hasta dónde se replica la referencia (clip y montaje usan este mismo valor). */
  "limite-replica"(c, caso) {
    const v = caso.video!;
    const brief = c.textoDeLaTarjeta
      ? { note: v.nota, adaptation: v.adaptacion, productNotes: null, answers: null }
      : { note: c.texto as string, adaptation: null, productNotes: null, answers: null };
    const result = normalizeReplicaLimit({ replicarHastaS: c.limiteVisualS } as Analysis, { cutsMs: v.cortesMs, segmentDurationMs: v.duracionMs }, brief);
    expect(result.replicarHastaS ?? null).toBe(c.esperadoS);
  },
  /** La letra nueva se ancla a las frases de la referencia y la web musical recibe la intro y la sección en su sitio. */
  async "cancion-sincronia"(c) {
    const transcript = c.transcripcion as Transcript;
    const timing = normalizeTiming(anchorTiming(c.timingModelo, referenceAnchors(transcript)), c.duracionMs);
    const tol = c.toleranciaS * 1000;
    expect(Math.abs(timing[0].atMs - c.nombreReferenciaS * 1000)).toBeLessThanOrEqual(tol);
    expect(timing[0].atMs).toBeGreaterThanOrEqual(c.introMinS * 1000);
    expect(Math.abs(timing[1].atMs - c.segundaSeccionS * 1000)).toBeLessThanOrEqual(tol);
    vi.stubEnv("WEB_MUSICAL_URL", "https://musical.test");
    vi.stubEnv("WEB_MUSICAL_INTERNAL_KEY", "clave-solo-prueba");
    const enviados: Array<{ timing: Array<{ atMs: number }>; leadMs: number }> = [];
    const fetcher = vi.fn(async (_url: unknown, init?: RequestInit) => {
      enviados.push(JSON.parse(String(init!.body)));
      return Response.json({ id: "doble", title: "doble", durationMs: c.duracionMs, sections: ["x"], words: [{ word: "x", startMs: 0, endMs: 1 }], timingReport: [{ atMs: 0, text: "x", actualMs: 0, offsetMs: 0 }] }, { status: 201 });
    }) as unknown as typeof fetch;
    await composeSong({ recipientName: "x", relationship: "hermano", story: "x", lyrics: timing.map((e) => e.text).join("\n"), timing, genre: "pop", styles: [], mood: "x", voice: "x", language: "de", durationSeconds: c.duracionMs / 1000 }, fetcher);
    const [primera, segunda] = enviados[0].timing;
    // La web adelanta cada sección `leadMs` y solo pone intro instrumental si la primera queda a 3 s o más.
    const cantaEn = primera.atMs - enviados[0].leadMs;
    expect(cantaEn).toBeGreaterThanOrEqual(c.introMinS * 1000);
    expect(Math.abs(cantaEn - c.nombreReferenciaS * 1000)).toBeLessThanOrEqual(tol);
    expect(Math.abs(segunda.atMs - c.segundaSeccionS * 1000)).toBeLessThanOrEqual(tol);
  },
  /** Solo se dobla el diálogo: lo que la decisión da por canto (o la pista de música sin habla clara) se queda original. */
  "doblaje-solo-dialogo"(c) {
    const frases = c.frases as Array<{ desde: number; hasta: number; texto: string; pista: string; tipo: "habla" | "canto"; conversacional: boolean; confianza: number }>;
    const tipos = lyricFragments(frases, frases.map((f) => f.tipo), frases.map((f) => f.conversacional))
      .map((tipo, i) => (tipo === "habla" && !musicPhraseIsSpeech(frases[i]) ? "canto" : tipo));
    expect(tipos).toEqual(c.esperado);
  },
  async "sin-higgsfield-doblaje"() {
    const port = createHiggsfieldPort({ open: async () => { throw new Error("No debe abrir Higgsfield."); } });
    await expect((port.submitDubbing as (...args: unknown[]) => Promise<unknown>)(1, {})).rejects.toThrow(HIGGSFIELD_DUBBING_FORBIDDEN);
  },
  /** Requisitos del cuerpo filtran el avatar; la ropa y el papel solo van al prompt de la imagen. */
  async personas(c) {
    const gateway = gatewayDe({ complete: true, people: c.respuestaModelo });
    const personas = c.personas as ReferencePerson[];
    const result = await personRequirements(personas, c.notas, { analysisId: c.videoId, videoId: c.videoId, userId: 1, productId: 1, batchId: null }, gateway as unknown as LlmGateway);
    const request = gateway.call.mock.calls[0][0] as { instructions: string; content: unknown };
    for (const nota of c.notas) expect(JSON.stringify(request.content)).toContain(JSON.stringify(nota).slice(1, -1));
    expect(request.instructions).toContain("Nunca deduzcas rasgos de la referencia");
    expect(request.instructions).toContain("Nunca copies la ropa o los colores de la referencia");
    expect(request.instructions).toContain("nunca se exigen a la foto del avatar");
    for (const [id, esperado] of Object.entries(c.esperado as Record<string, { requisitos: string[]; ropa: string[] }>)) {
      const p = result.find((x) => x.id === id)!;
      expect(p.hardRequirements).toEqual(esperado.requisitos);
      expect(p.wardrobe).toEqual(esperado.ropa);
      const target = { group: p.gender as "mujer" | "hombre", age: p.approxAge, source: "referencia" as const, label: null, hardRequirements: p.hardRequirements };
      const cualquiera: ChoosableAvatar = { id: 1, name: "sin etiquetas", group: target.group, number: 1, ageYears: p.approxAge, tags: ["aleman"] };
      const conEvidencia: ChoosableAvatar = { ...cualquiera, id: 2, name: "con evidencia", number: 2, tags: ["aleman", ...esperado.requisitos.map((r) => requirementTag(r))] };
      if (esperado.requisitos.length) {
        expect(pickAvatar(target, [cualquiera], ["DE"])).toBeNull();
        expect(pickAvatar(target, [cualquiera, conEvidencia], ["DE"])?.id).toBe(2);
      } else {
        // La ropa pedida (uniforme, vestimenta, maillot) nunca filtra el avatar.
        expect(pickAvatar(target, [cualquiera], ["DE"])?.id).toBe(1);
      }
      const item = { index: 2, tag: "image 2", person: { ...p, opening: true }, source: { kind: "avatar", avatarId: 1 }, role: "avatar" } as unknown as ManifestItem;
      const prompt = openingPeoplePrompt([item], [{ ...p, opening: true }]);
      if (esperado.ropa.length) expect(prompt).toContain(`Dress and present this person exactly as: ${esperado.ropa.join("; ")}.`);
      else expect(prompt).not.toContain("Dress and present this person");
      if (esperado.requisitos.length) expect(prompt).toContain(`Mandatory visible requirements: ${esperado.requisitos.join("; ")}.`);
      else expect(prompt).not.toContain("Mandatory visible requirements");
    }
  },
  async "personas-sin-notas"(c) {
    const result = await personRequirements(c.personas, [], { analysisId: c.videoId, videoId: c.videoId, userId: 1, productId: 1, batchId: null }, noClaude);
    expect(result.every((p) => p.hardRequirements?.length === 0 && p.wardrobe?.length === 0)).toBe(true);
    expect(noClaude.call).not.toHaveBeenCalled();
  },
  /** El plan de la tarjeta recibe la nota entera; con cuerpo generado el montaje no admite biblioteca. */
  async "plan-tarjeta"(c, caso) {
    const v = caso.video!;
    const brief = briefOf({ kind: v.tipo, avatarMode: "automatico", note: v.nota, adaptation: v.adaptacion, productNotes: null, answers: null, hookSeconds: v.segundosGancho ?? 4, segmentDurationMs: v.duracionMs } as unknown as Parameters<typeof briefOf>[0]);
    const gateway = gatewayDe(c.planModelo);
    const plan = await ensureCardPlan(ctx, { id: v.id, cutsMs: v.cortesMs, segmentDurationMs: v.duracionMs }, brief, gateway as unknown as LlmGateway);
    const request = gateway.call.mock.calls[0][0] as { instructions: string; content: string };
    expect(request.content).toContain(JSON.stringify(v.nota).slice(1, -1));
    expect(request.instructions).toContain("jamás library");
    expect(plan.bodySource).toBe("generated");
    expect(allowsLibraryBody(plan)).toBe(false);
    expect(cardPlanOf({ cardPlan: plan })).toEqual(plan);
    for (const fase of ["clip", "montaje"] as const) {
      const ordenes = phaseOrders(plan, fase);
      const posiciones = (c.colores as string[]).map((color) => ordenes.indexOf(color));
      expect(posiciones.every((p) => p >= 0)).toBe(true);
      expect([...posiciones].sort((a, b) => a - b)).toEqual(posiciones);
    }
    // Sin nada escrito, un «Solo gancho» sí va con biblioteca: lo que bloquea la biblioteca es la nota.
    const vacio = await ensureCardPlan(ctx, { id: v.id, cutsMs: v.cortesMs, segmentDurationMs: v.duracionMs }, { ...brief, note: null }, noClaude);
    expect(vacio.bodySource).toBe("library");
  },
  /** El resto generado es UN clip de Seedance con las escenas dentro, cada una con su duración y en el orden de la tarjeta. */
  "cuerpo-generado"(c) {
    const tomas = (c.tomas as string[]).map((description, i) => ({
      durationS: c.duracionesS[i], description, place: description, action: description, keepObjects: [], peopleIds: [],
      productVisible: true, packagingVisible: i === 0, workingVisible: i >= 2, search: description, videoPrompt: description,
    }));
    const shots = bodyShotsOf({ generatedBody: tomas }, c.segmentoMs)!;
    expect(shots).toHaveLength(2);
    expect([shots[0].startS, shots[0].endS]).toEqual([0, c.segmentoMs / 1000]);
    const scenes = shots[1].scenes!;
    expect(scenes.map((scene) => scene.description)).toEqual(c.tomas);
    scenes.forEach((scene, i) => {
      expect(scene.startS).toBeCloseTo(i === 0 ? 0 : scenes[i - 1].endS, 6);
      expect(scene.endS - scene.startS).toBeCloseTo(c.duracionesS[i], 6);
    });
    expect(shots[1].endS - shots[1].startS).toBeCloseTo(scenes.at(-1)!.endS, 6);
    expect(multiShotsOf("solo_gancho", { generatedBody: tomas }, c.segmentoMs)).toHaveLength(2);
  },
};

describe("banco de casos aprobados", () => {
  it("cada caso está completo: qué se aprobó, dónde está el resultado y al menos una comprobación conocida", () => {
    expect(casos.length).toBeGreaterThan(0);
    expect(new Set(casos.map((c) => c.caso)).size).toBe(casos.length);
    for (const caso of casos) {
      expect(caso.titulo, caso.caso).toBeTruthy();
      expect(caso.aprobado?.fecha, caso.caso).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(caso.aprobado?.resultado, caso.caso).toBeTruthy();
      expect(caso.comprobaciones.length, caso.caso).toBeGreaterThan(0);
      for (const c of caso.comprobaciones) {
        expect(TIPOS, `${caso.caso}: tipo ${c.tipo}`).toContain(c.tipo);
        expect(["protegido", "pendiente"], `${caso.caso}: estado`).toContain(c.estado);
        if (c.estado === "pendiente") expect(c.motivo, `${caso.caso}: un pendiente explica por qué`).toBeTruthy();
      }
    }
  });

  for (const caso of casos) {
    describe(`${caso.caso} — ${caso.titulo}`, () => {
      for (const c of caso.comprobaciones) {
        const run = c.estado === "pendiente" ? it.fails : it;
        run(`${c.estado === "pendiente" ? "[pendiente] " : ""}${c.que}`, () => verificar[c.tipo](c, caso));
      }
      for (const paso of caso.sinAutomatizar ?? []) it.todo(`[a mano] ${paso}`);
    });
  }
});
