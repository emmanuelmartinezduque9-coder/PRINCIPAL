import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { CorrectionForm } from "@/components/videos/correction-form";
import { CardInstructions as CardInstructionsForTest } from "@/components/batches/card-instructions";
import { describe, expect, it } from "vitest";
import {
  analysisState,
  pendingAction,
  unfinished,
  autoBatchName,
  generationState,
  needsReview,
  pollEvery,
  ready,
  frameRegenerable,
  linkNotice,
  referenceState,
  rowProblem,
  rowState,
  type BatchRowJson,
  type BatchViewJson,
} from "@/components/batches/labels";
import { planSend, sendPlan } from "@/components/batches/bulk-plan";
import { createLimiter, runPool } from "@/components/batches/run-pool";

type Gen = BatchRowJson["frame"];
const gen = (current: Partial<NonNullable<Gen["current"]>> | null, extra: Partial<Gen> = {}): Gen => ({
  round: current ? 1 : 0,
  regenerationsLeft: 2,
  approvedResultId: null,
  current: current
    ? { id: 1, status: "done", error: null, quotedCredits: 4, rejectReason: null, results: [{ id: 7, ok: true, url: null, hasThumb: true }], stuck: null, ...current }
    : null,
  ...extra,
});

const row = (over: Partial<BatchRowJson> = {}): BatchRowJson => ({
  frameCount: null, clipResolution: "480p", audioMode: "original", songId: null, avatarLibraryId: null, environmentPhotoId: null,
  pinterest: null,
  ownerCanRedo: false,
  redoPending: false,
  redo: null,
  id: 1,
  title: "Vídeo 1",
  productId: 1,
  productName: "P",
  note: null,
  adaptation: null,
  editReferenceUrl: null,
  clipModel: "auto",
  clipModelResolved: "hf_mult_motion_control",
  skipped: false,
  kind: "replicar",
  hookSeconds: 4,
  bodies: 0,
  needsAdaptation: false,
  mine: true,
  createdAt: "",
  updatedAt: "",
  referenceUrl: null,
  referenceStorageKey: null,
  referenceStatus: "ready",
  referenceError: null,
  referenceOutdated: false,
  link: null,
  avatarPhotoId: 3,
  avatarMode: "elegido",
  libraryAvatar: null,
  autoAvatar: null,
  variantId: null,
  questions: 0,
  song: null,
  dubDialogue: false,
  translationLanguage: "de",
  songEditable: true,
  analysis: { status: "done", error: null, stale: false, staleReason: null },
  risks: [],
  removable: true,
  frame: gen(null),
  clip: gen(null),
  costs: { higgsfieldCredits: 0, claudeMicros: 0 },
  clipReady: false,
  edit: { status: "none", error: null, latest: null, canStart: false },
  ...over,
});

describe("tablero del lote: qué filas cuenta cada acción", () => {
  it("desglosar con avatar de la biblioteca hace falta el avatar; con «Automático», no", () => {
    expect(ready.breakdown(row({ analysis: null, avatarMode: "biblioteca", avatarPhotoId: null, libraryAvatar: null }))).toBe(false);
    expect(ready.breakdown(row({ analysis: null, avatarMode: "biblioteca", avatarPhotoId: null, libraryAvatar: { id: 1, name: "mujer 1" } }))).toBe(true);
    expect(ready.breakdown(row({ analysis: null, avatarMode: "automatico", avatarPhotoId: null }))).toBe(true);
  });

  it("desglosar: referencia lista, avatar o nadie, y sin desglose vigente; nunca vídeos ajenos", () => {
    expect(ready.breakdown(row({ analysis: null }))).toBe(true);
    expect(ready.breakdown(row({ analysis: { status: "failed", error: "x", stale: false, staleReason: null } }))).toBe(true);
    expect(ready.breakdown(row({ analysis: { status: "done", error: null, stale: true, staleReason: "reference" } }))).toBe(true);
    expect(ready.breakdown(row())).toBe(false);
    expect(ready.breakdown(row({ analysis: { status: "running", error: null, stale: true, staleReason: "reference" } }))).toBe(false);
    expect(ready.breakdown(row({ analysis: null, referenceStatus: "processing" }))).toBe(false);
    expect(ready.breakdown(row({ analysis: null, avatarPhotoId: null }))).toBe(false);
    expect(ready.breakdown(row({ analysis: null, avatarPhotoId: null, avatarMode: "nadie" }))).toBe(true);
    expect(ready.breakdown(row({ analysis: null, avatarPhotoId: null, avatarMode: "sin_sustitucion" }))).toBe(true);
    // Una adaptación sin «Qué adaptación quieres» no se puede desglosar.
    expect(ready.breakdown(row({ analysis: null, kind: "adaptacion_concepto", needsAdaptation: true }))).toBe(false);
    expect(ready.breakdown(row({ analysis: null, kind: "adaptacion_concepto" }))).toBe(true);
    // Un desglose de otras indicaciones se repite, igual que uno de otra referencia.
    expect(ready.breakdown(row({ analysis: { status: "done", error: null, stale: true, staleReason: "brief" } }))).toBe(true);
    expect(ready.breakdown(row({ analysis: null, mine: false }))).toBe(false);
  });

  it("una referencia preparada con otro gancho hay que volver a subirla: ni se desglosa ni cuenta como lista", () => {
    const outdated = row({ kind: "solo_gancho", referenceOutdated: true, analysis: { status: "done", error: null, stale: true, staleReason: "brief" } });
    expect(ready.breakdown(outdated)).toBe(false);
    expect(referenceState(outdated, { kind: "idle" })).toMatchObject({ label: "Resubir", tone: "error" });
    expect(needsReview(outdated)).toBe(true);
    // Mientras se sube la nueva, manda la subida.
    expect(referenceState(outdated, { kind: "uploading", fraction: 0.5 })).toMatchObject({ label: "Subiendo 50 %", tone: "busy" });
    expect(referenceState(row({ kind: "solo_gancho" }), { kind: "idle" })).toMatchObject({ label: "Lista", tone: "ok" });
  });

  it("imágenes: desglose vigente y ronda disponible; un clip enviado ata la imagen", () => {
    expect(ready.frame(row())).toBe(true);
    expect(ready.frame(row({ analysis: { status: "done", error: null, stale: true, staleReason: "reference" } }))).toBe(false);
    expect(ready.frame(row({ frame: gen({ status: "submitted" }) }))).toBe(false);
    expect(ready.frame(row({ frame: gen({ rejectReason: "feas" }) }))).toBe(true);
    expect(ready.frame(row({ frame: gen({ rejectReason: "feas" }, { regenerationsLeft: 0 }) }))).toBe(false);
    expect(ready.frame(row({ frame: gen({ status: "failed" }), clip: gen({ status: "submitted" }) }))).toBe(false);
  });

  it("revisar y clips", () => {
    expect(ready.review(row({ frame: gen({}) }))).toBe(true);
    expect(ready.review(row({ frame: gen({}, { approvedResultId: 7 }) }))).toBe(false);
    expect(ready.review(row({ frame: gen({ rejectReason: "no" }) }))).toBe(false);
    expect(ready.clip(row({ frame: gen({}, { approvedResultId: 7 }) }))).toBe(true);
    expect(ready.clip(row({ frame: gen({}, { approvedResultId: 7 }), clip: gen({ status: "submitting" }) }))).toBe(false);
    expect(ready.clip(row({ frame: gen({}, { approvedResultId: 7 }), mine: false }))).toBe(false);
  });

  it("estados en palabras", () => {
    expect(analysisState(row({ analysis: { status: "done", error: null, stale: true, staleReason: "brief" } }))).toMatchObject({
      label: "Repetir",
      detail: "Las indicaciones han cambiado.",
    });
    expect(analysisState(row({ analysis: { status: "done", error: null, stale: true, staleReason: "reference" } })).detail).toBe("La referencia ha cambiado.");
    expect(referenceState(row({ referenceStatus: "none" }), { kind: "uploading", fraction: 0.42 }).label).toBe("Subiendo 42 %");
    expect(referenceState(row({ referenceStatus: "none" }), { kind: "uploading", fraction: 0, queued: true }).label).toBe("En cola");
    expect(referenceState(row({ referenceStatus: "failed", referenceError: "Formato" }), { kind: "idle" })).toMatchObject({ tone: "error", detail: "Formato" });
    expect(generationState(gen({}), "frame")).toMatchObject({ label: "Revisar", tone: "review" });
    expect(generationState(gen({}, { approvedResultId: 7 }), "frame").label).toBe("Aprobada");
    expect(generationState(gen({ status: "not_sent", error: "El precio ha cambiado" }), "clip")).toMatchObject({ tone: "error", detail: "El precio ha cambiado" });
    // Clip bloqueado que el dueño ya corrigió («hazlo con wan 3.0 prime»): se está rehaciendo, no es un error.
    expect(generationState(gen({ status: "failed", error: "Higgsfield ha bloqueado el resultado", rejectReason: "Corrección automática: del dueño: hazlo con wan 3.0 prime" }), "clip")).toMatchObject({ label: "Corrigiendo…", tone: "busy" });
    expect(generationState(gen({ status: "failed", error: "Higgsfield ha bloqueado el resultado" }), "clip")).toMatchObject({ label: "Error", tone: "error" });
  });

  it("se vuelve a pedir mientras algo está en marcha y para cuando no", () => {
    const view = (rows: BatchRowJson[], status = "borrador") =>
      ({ batch: { id: 1, name: "", createdAt: "", createdBy: 1, mine: true }, rows, auto: { status } }) as BatchViewJson;
    expect(pollEvery(view([row()]), false)).toBe(false);
    // «Enviar lote» en marcha: el servidor avanza solo, el tablero se vuelve a pedir.
    expect(pollEvery(view([row()], "imagenes"), false)).toBe(5000);
    expect(pollEvery(view([row()], "listo"), false)).toBe(false);
    expect(pollEvery(view([row()], "pausado"), false)).toBe(false);
    expect(pollEvery(view([row()]), true)).toBe(3000);
    expect(pollEvery(view([row(), row({ frame: gen({ status: "submitted" }) })]), false)).toBe(3000);
    expect(pollEvery(view([row({ analysis: { status: "queued", error: null, stale: false, staleReason: null } })]), false)).toBe(3000);
    expect(pollEvery(view([row({ clip: gen({ status: "unknown" }) })]), false)).toBe(15_000);
  });
});

describe("runPool", () => {
  it("como mucho N a la vez, en orden, y un fallo no para a los demás", async () => {
    let active = 0;
    let peak = 0;
    const results = await runPool([1, 2, 3, 4, 5], 2, async (n) => {
      active += 1;
      peak = Math.max(peak, active);
      await new Promise((resolve) => setTimeout(resolve, 5 * (6 - n)));
      active -= 1;
      if (n === 3) throw new Error("tres");
      return n * 10;
    });
    expect(peak).toBe(2);
    expect(results.map((r) => (r.ok ? r.value : (r.error as Error).message))).toEqual([10, 20, "tres", 40, 50]);
  });
});

describe("envío en bloque", () => {
  it("cada fila se envía con SU precio; la que no tiene precio se queda con su motivo", async () => {
    const { send, skipped } = planSend(
      [{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }],
      {
        1: { ok: true, value: { credits: 4, balance: 100 } },
        2: { ok: false, error: new Error("Quita «cinematic»: es una palabra vetada.") },
        3: { ok: true, value: { credits: 90, balance: 100 } },
      },
      "No se pudo calcular el precio.",
    );
    expect(send).toEqual([
      { id: 1, expectedCredits: 4 },
      { id: 3, expectedCredits: 90 },
    ]);
    expect(skipped).toEqual({ 2: "Quita «cinematic»: es una palabra vetada.", 4: "No se pudo calcular el precio." });

    const bodies: Array<[number, number]> = [];
    const states: string[] = [];
    const report = await sendPlan(
      send,
      async (id, expectedCredits) => {
        bodies.push([id, expectedCredits]);
        if (id === 3) throw new Error("El precio ha cambiado: ahora son 120 créditos. Revísalo y confirma de nuevo.");
      },
      (id, state) => states.push(`${id}:${state.kind}`),
    );
    expect(bodies.sort()).toEqual([
      [1, 4],
      [3, 90],
    ]);
    expect(report).toEqual({ 1: null, 3: "El precio ha cambiado: ahora son 120 créditos. Revísalo y confirma de nuevo." });
    expect(states).toEqual(expect.arrayContaining(["1:sending", "3:sending", "1:sent", "3:error"]));
  });

  it("el aviso de una fila caduca cuando la fila cambia de estado", () => {
    const before = row({ frame: gen({ status: "failed" }) });
    expect(rowState(before)).toBe(rowState(row({ frame: gen({ status: "failed" }) })));
    expect(rowState(before)).not.toBe(rowState(row({ frame: gen({ status: "submitted" }) })));
    expect(rowState(before)).not.toBe(rowState(row({ frame: gen({ status: "failed" }), updatedAt: "otra" })));
  });
});

describe("createLimiter", () => {
  it("un solo turno de 2 para tareas que llegan de sitios distintos", async () => {
    const turn = createLimiter(2);
    let active = 0;
    let peak = 0;
    const task = (ms: number) =>
      turn(async () => {
        active += 1;
        peak = Math.max(peak, active);
        await new Promise((resolve) => setTimeout(resolve, ms));
        active -= 1;
        return ms;
      });
    const all = await Promise.all([task(10), task(5), task(1), task(3), task(2), task(4)]);
    expect(all).toEqual([10, 5, 1, 3, 2, 4]);
    expect(peak).toBe(2);
  });
});

describe("lote v2: «Por revisar» y nombre automático", () => {
  it("por revisar: error, candidatas sin aprobar o generación en duda (el desglose va por dentro: nunca cuenta)", () => {
    expect(needsReview(row())).toBe(false);
    expect(needsReview(row({ analysis: { status: "failed", error: "x", stale: false, staleReason: null } }))).toBe(false);
    expect(needsReview(row({ analysis: { status: "done", error: null, stale: true, staleReason: "brief" } }))).toBe(false);
    expect(needsReview(row({ frame: gen({}) }))).toBe(true);
    expect(needsReview(row({ frame: gen({ status: "unknown" }) }))).toBe(true);
    expect(needsReview(row({ clip: gen({ status: "failed" }) }))).toBe(true);
    expect(needsReview(row({ referenceStatus: "failed", referenceError: "Formato" }))).toBe(true);
    expect(needsReview(row({ referenceStatus: "none" }), { kind: "failed", message: "Sin red" })).toBe(true);
    // Un rechazo queda por revisar para escribir la corrección; en marcha no cuenta.
    expect(needsReview(row({ frame: gen({ rejectReason: "feas" }) }))).toBe(true);
    expect(needsReview(row({ analysis: { status: "running", error: null, stale: false, staleReason: null } }))).toBe(false);
    // Las candidatas de un vídeo ajeno no se revisan aquí.
    expect(needsReview(row({ mine: false, frame: gen({}) }))).toBe(false);
  });

  it("enlaces pegados: la fila dice si el Mac lo tiene en cola o lo está descargando, y el fallo se puede reintentar", () => {
    const idle = { kind: "idle" } as const;
    const REEL = "https://www.instagram.com/reel/abc/";
    const queued = { url: REEL, status: "queued", error: null } as const;
    const downloading = { url: REEL, status: "downloading", error: null } as const;
    const failed = { url: REEL, status: "failed", error: "Enlace no disponible" } as const;

    // Un vídeo nuevo esperando su enlace no es una subida interrumpida.
    expect(referenceState(row({ referenceStatus: "uploading", link: queued }), idle)).toEqual({ label: "En cola", tone: "busy" });
    expect(referenceState(row({ referenceStatus: "uploading", link: downloading }), idle)).toEqual({ label: "Descargando en el Mac…", tone: "busy" });
    expect(referenceState(row({ referenceStatus: "uploading", link: null }), idle)).toMatchObject({ label: "Interrumpida" });
    // Sobre una referencia lista también se ve que el Mac está en ello; al fallar, la referencia sigue «Lista».
    expect(referenceState(row({ link: downloading }), idle).label).toBe("Descargando en el Mac…");
    expect(referenceState(row({ link: failed }), idle)).toEqual({ label: "Lista", tone: "ok" });
    expect(referenceState(row({ referenceStatus: "processing", link: null }), idle).label).toBe("Preparando");
    // La subida de un archivo en este navegador manda sobre el enlace.
    expect(referenceState(row({ link: queued }), { kind: "uploading", fraction: 0.5 }).label).toBe("Subiendo 50 %");

    // Sin referencia, el enlace fallido es el problema de la fila: un estado neutro («No disponible», sin
    // rojo), con «Reintentar» y «Cambiar enlace»; la fila sigue en «Por revisar».
    const states = (r: BatchRowJson) => [referenceState(r, idle), analysisState(r), generationState(r.frame, "frame"), generationState(r.clip, "clip")];
    const noReference = row({ referenceStatus: "failed", referenceError: failed.error, link: failed, analysis: null });
    expect(referenceState(noReference, idle)).toEqual({ label: "No disponible", tone: "off" });
    expect(rowProblem(noReference, states(noReference))).toEqual({ message: "Enlace no disponible", link: REEL, neutral: true });
    expect(linkNotice(noReference)).toBeNull();
    expect(needsReview(noReference)).toBe(true);
    // En un vídeo ajeno se ve el fallo, pero no se ofrece reintentar.
    const foreign = row({ referenceStatus: "failed", referenceError: failed.error, link: failed, analysis: null, mine: false });
    expect(rowProblem(foreign, states(foreign))).toEqual({ message: failed.error, link: null, neutral: true });

    // Sobre una referencia que sigue lista no es un fallo de la fila: un aviso aparte, y el problema
    // de la fila (si lo hay) sigue siendo el de sus pasos.
    const overReady = row({ link: failed });
    expect(rowProblem(overReady, states(overReady))).toBeNull();
    expect(linkNotice(overReady)).toEqual({ message: "El enlace nuevo no se pudo traer; sigue la referencia anterior.", link: REEL });
    expect(linkNotice(row({ link: failed, mine: false }))).toMatchObject({ link: null });
    const withStepError = row({ link: failed, analysis: { status: "failed", error: "Falta la clave de Claude.", stale: false, staleReason: null } });
    expect(rowProblem(withStepError, states(withStepError))).toEqual({ message: "Falta la clave de Claude.", link: null });
    expect(linkNotice(withStepError)).not.toBeNull();
    expect(linkNotice(row())).toBeNull();
    expect(linkNotice(row({ link: queued }))).toBeNull();
    // Sin enlace, el problema es el del paso que falló, sin nada que reintentar.
    const broken = row({ referenceStatus: "failed", referenceError: "No se pudo preparar el vídeo. Vuelve a subirlo.", analysis: null });
    expect(rowProblem(broken, states(broken))).toEqual({ message: "No se pudo preparar el vídeo. Vuelve a subirlo.", link: null });
    expect(rowProblem(row(), states(row()))).toBeNull();
    expect(rowProblem(row({ link: queued }), states(row({ link: queued })))).toBeNull();

    // «Por revisar» no cuenta un enlace fallido sobre una referencia lista; el tablero se vuelve a pedir mientras el Mac trabaja.
    expect(needsReview(row({ link: failed }))).toBe(false);
    expect(needsReview(row({ link: downloading }))).toBe(false);
    const view = (rows: BatchRowJson[]) => ({ rows, auto: { status: "borrador" } }) as unknown as BatchViewJson;
    expect(pollEvery(view([row({ link: queued })]), false)).toBe(5000);
    expect(pollEvery(view([row({ link: downloading }), row({ referenceStatus: "processing" })]), false)).toBe(3000);
    expect(pollEvery(view([row({ link: failed })]), false)).toBe(false);
    expect(rowState(row({ link: queued }))).not.toBe(rowState(row({ link: downloading })));
  });

  it("nombre automático: día/mes y los productos, sin repetir y como mucho 100 caracteres", () => {
    expect(autoBatchName(new Date(2026, 10, 2), ["Lámpara Luna", "Botella", "Lámpara Luna"])).toBe("02/11 · Lámpara Luna, Botella");
    expect(autoBatchName(new Date(2026, 0, 15), [])).toBe("15/01");
    expect(autoBatchName(new Date(2026, 0, 15), ["x".repeat(200)])).toHaveLength(100);
  });
});

describe("«Volver a generar» tras rechazar la imagen (orden de Emmanuel, 29/11/2026)", () => {
  const owner = (over: Partial<BatchRowJson> = {}) => row({ ownerCanRedo: true, ...over });
  it("en cuanto él la rechaza aparece, aunque no queden regeneraciones", () => {
    expect(frameRegenerable(owner({ frame: gen({ rejectReason: "Otra luz" }, { regenerationsLeft: 0 }) }))).toBe(true);
  });
  it("no aparece sin rechazo, con otra en camino, con un «Rehacer» pendiente ni en el paso del efecto", () => {
    expect(frameRegenerable(owner({ frame: gen({}) }))).toBe(false);
    expect(frameRegenerable(owner({ frame: gen({ status: "submitted", rejectReason: null }) }))).toBe(false);
    expect(frameRegenerable(owner({ redoPending: true, frame: gen({ rejectReason: "Otra luz" }) }))).toBe(false);
    expect(frameRegenerable(owner({ frame: gen({ rejectReason: "Corrección automática: paso del efecto (1)" }) }))).toBe(false);
    expect(frameRegenerable(row({ frame: gen({ rejectReason: "Otra luz" }) }))).toBe(false);
  });
});


describe("vídeos pendientes y su acción", () => {
  it("cuenta el rechazado, el excluido y el montaje fallido, aunque haya una versión anterior", () => {
    const completed = row({ edit: { ...row().edit, status: "hecho" } });
    const rejected = row({ ...completed, frame: gen({ rejectReason: "Cambiar luz" }), ownerCanRedo: true });
    const excluded = row({ ...completed, skipped: true });
    const failed = row({ ...completed, edit: { ...completed.edit, status: "fallido" } });
    expect([completed, rejected, excluded, failed].filter(unfinished)).toHaveLength(3);
    expect([completed, rejected, excluded, failed].map(pendingAction)).toEqual([null, "Escribir corrección", "Volver a incluir", "Responder"]);
    expect(needsReview(rejected)).toBe(true);
  });
  it("un vídeo montado con nota «No cumple» está terminado; en revisión todavía no", () => {
    const con = (status: string) => row({ edit: { ...row().edit, status: "hecho", review: { status, checkedEditRunId: 1, issues: [], repairs: 0, at: "2026-12-16T04:00:00Z" } as never } });
    expect(["ok", "no_cumple", "pendiente", "reparando"].map((s) => unfinished(con(s)))).toEqual([false, false, true, true]);
    expect(pendingAction(con("no_cumple"))).toBe("Ver vídeo");
  });
  it("una petición ya enviada muestra el avance, no otra corrección", () => {
    expect(pendingAction(row({ redoPending: true, frame: gen({ rejectReason: "Cambiar luz" }) }))).toBe("Ver avance");
  });
});

it("la corrección está en la tarjeta: campo etiquetado, obligatorio y envío deshabilitado sin texto", () => {
  const html = renderToStaticMarkup(createElement(CorrectionForm, { pending: false, onSend: async () => {} }));
  expect(html).toContain("¿Qué corrijo?");
  // Caja de varias líneas y sin tope de 300 caracteres (orden de Emmanuel, 30/11/2026).
  expect(html).toMatch(/<textarea[^>]*required/);
  expect(html).not.toMatch(/maxLength|maxlength="300"/);
  expect(html).toMatch(/<button[^>]*disabled/);
  expect(html).toContain("Corregir y volver a generar");
  expect(html).not.toContain('role="dialog"');
});

it("las indicaciones de la tarjeta se ven enteras tras enviar el lote (botón «Ver indicaciones»)", () => {
  const long = "replica los dos primeros clips con Genjutsu Motion Transfer. El resto con Seedance 2.5: " + "x".repeat(400);
  const html = renderToStaticMarkup(createElement(CardInstructionsForTest, { row: row({ note: "fondo de Action", adaptation: long, kind: "adaptacion_concepto" }) }));
  expect(html).toContain("Ver indicaciones");
  expect(html).toContain("Genjutsu Motion Transfer");
  expect(html).toContain("fondo de Action");
  expect(renderToStaticMarkup(createElement(CardInstructionsForTest, { row: row({ note: null, adaptation: null }) }))).toBe("");
});
