import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { eq } from "drizzle-orm";
import { getDb, schema } from "@/db/client";
import { stopWorker } from "@/jobs/boss";
import { createGateway } from "@/llm/gateway";
import { isOwnerText, promptSnippet } from "@/lib/comprobacion";
import { CORRECTION_INSTRUCTIONS, learnFromCorrection, learnFromCorrections, learningOf, stagesFor } from "@/server/videos/aprendizaje/correccion";
import { learningSweep } from "@/server/videos/aprendizaje/destilar";
import { preferencesFor } from "@/server/videos/aprendizaje/preferencias";
import { collectSignals } from "@/server/videos/aprendizaje/senales";
import { correctionsPrompt, lastSystemReason, ownerCorrections } from "@/server/videos/pinterest";
import { indicators, rejectionUses, setPreferenceActive } from "@/server/videos/comprobacion";
import { createVideo } from "@/server/videos/videos";
import { fakeMessages } from "./helpers/fake-llm";
import { makeProduct, makeUser } from "./helpers/fixtures";
import { truncateAll } from "./helpers/global-setup";

afterAll(stopWorker);

/**
 * Orden de Emmanuel (29/11/2026): «Quiero que los rechazos sean yo corrigiendo para que cada corrección sea como un
 * aprendizaje… cada corrección sea una mejora y una mejora». Textos reales de sus rechazos de los lotes 15 y 17.
 */
const LOTE15 = {
  v113: "salen dos putas manos y no cambiaste el puto fondo",
  v115a: "cambia los putos avatares y fondo",
  v115b: "cambia correctamente los avatares y el fondo",
  v116: "no es lo que pedi",
  v122: "te pedi que las 3 personas que estan paradas fueran musulmanes",
  v123: "se ve asquerosamente falso",
};
const SISTEMA = [
  "Rehacer con las mismas indicaciones de la tarjeta (arreglo de personas y notas, 29/11)",
  "Rehacer tras ajustar la comprobación de personas (29/11)",
  "Higgsfield bloqueó el clip: la imagen lleva un cuadro o póster con una persona o una figura reconocible; se rehace sin él.",
  "Plan de la tarjeta: Las indicaciones de la tarjeta cambiaron durante el montaje; hay que aplicar el plan vigente antes de gastar",
  "Corrección automática: falso cambio del plan de la tarjeta durante el montaje (no cuenta)",
  "Corrección automática: personas: sobrevive una cara de la referencia.",
  "Corrige solo montaje: #3: El render mide un único corte en 3542 ms",
];

async function fixture() {
  const user = await makeUser("dueno");
  const product = await makeProduct(user, { countries: ["DE"] });
  const other = await makeProduct(user, { name: "Otro", countries: ["DE"] });
  const [batch] = await getDb().insert(schema.batches).values({ name: "Lote 15", createdBy: user.id }).returning();
  const a = await createVideo(user, product.id, { batchId: batch.id });
  const b = await createVideo(user, product.id, { batchId: batch.id });
  const elsewhere = await createVideo(user, other.id, { batchId: batch.id });
  return { user, product, other, batch, a, b, elsewhere };
}

async function reject(videoId: number, userId: number, reason: string, round: number, kind = "frame") {
  await getDb().insert(schema.generations).values({ videoId, userId, kind, round, status: "done", rejectReason: reason, request: {}, count: 1, quotedCredits: 0 });
  await getDb().update(schema.videos).set({ updatedAt: new Date() }).where(eq(schema.videos.id, videoId));
}

const answer = (over: Partial<{ aplicable: boolean; motivo: string; topic: string; stages: string[]; directive: string; directiveEn: string; refuerza: number | null }> = {}) =>
  JSON.stringify({ aplicable: true, motivo: "Vale para cualquier imagen de este producto.", topic: "manos-y-fondo", stages: ["imagen"], directive: "Que no salgan dos manos y que el fondo cambie de verdad.", directiveEn: "Never show two extra hands; the background must really change.", refuerza: null, ...over });

describe("correcciones del dueño: quién las escribió", () => {
  it("puros: sus textos reales cuentan; los del sistema y los de los chats no", () => {
    for (const text of Object.values(LOTE15)) expect(isOwnerText(text)).toBe(true);
    for (const text of SISTEMA) expect(isOwnerText(text)).toBe(false);
    expect(isOwnerText("Cambio pedido en el montaje: quita el emoji")).toBe(true);
    expect(isOwnerText("Corrección automática: del dueño: la caja entera")).toBe(true);
  });

  it("puros: las fases de lo aprendido se quedan en la familia de la corrección", () => {
    expect(stagesFor("imagen", ["clip", "imagen", "pinterest"])).toEqual(["imagen", "pinterest"]);
    expect(stagesFor("clip", ["imagen"])).toEqual(["clip"]);
    expect(stagesFor("montaje", ["rotulos", "clip"])).toEqual(["rotulos"]);
    expect(stagesFor("montaje", [])).toEqual(["rotulos", "montaje"]);
  });

  it("puros: el trozo del prompt donde se aplicó", () => {
    const prompt = `${"x".repeat(200)} Owner preferences: - Never show two extra hands. ${"y".repeat(200)}`;
    expect(promptSnippet(prompt, "Never show two extra hands")).toContain("Never show two extra hands");
    expect(promptSnippet(prompt, "nada de esto")).toBeNull();
  });
});

describe("acumulación en el mismo vídeo (vídeo 115 del lote 15)", () => {
  beforeEach(truncateAll);
  it("el intento nuevo lleva sus dos correcciones en orden y no las de los chats ni las del sistema", async () => {
    const { user, a } = await fixture();
    await reject(a.id, user.id, LOTE15.v115a, 1);
    await reject(a.id, user.id, "Corrección automática: personas: sobrevive una cara de la referencia.", 2);
    await reject(a.id, user.id, "Rehacer con las mismas indicaciones de la tarjeta (29/11)", 3);
    await reject(a.id, user.id, LOTE15.v115b, 4);
    const list = await ownerCorrections(a.id, "frame");
    expect(list).toEqual([LOTE15.v115a, LOTE15.v115b]);
    const text = correctionsPrompt(list, "image");
    expect(text).toContain(`1. ${LOTE15.v115a}`);
    expect(text).toContain(`2. ${LOTE15.v115b}`);
    expect(text).toContain("the later one wins");
    // Lo del sistema no se numera como suyo; si es el último intento, va aparte, como antes.
    await reject(a.id, user.id, SISTEMA[2], 5);
    expect(await ownerCorrections(a.id, "frame")).toEqual([LOTE15.v115a, LOTE15.v115b]);
    expect(await lastSystemReason(a.id, "frame")).toBe(SISTEMA[2]);
    await reject(a.id, user.id, SISTEMA[0], 6);
    expect(await lastSystemReason(a.id, "frame")).toBeNull();
    // Con una sola, la frase de siempre.
    expect(correctionsPrompt([LOTE15.v113], "clip")).toBe(`Owner correction for this new clip: ${LOTE15.v113}`);
  });
});

describe("aprendizaje inmediato de cada corrección", () => {
  beforeEach(truncateAll);

  it("al minuto (barrido), sin esperar al lote: su corrección es una preferencia de SU producto que lleva el siguiente vídeo del lote", async () => {
    const { user, product, batch, a, b, elsewhere } = await fixture();
    await reject(a.id, user.id, LOTE15.v113, 1);
    const fake = fakeMessages([{ text: answer({ stages: ["imagen", "clip"] }) }]);
    // El lote NO está montado: el destilado del lote no corre; la corrección se aprende igual.
    await learningSweep({ gateway: createGateway({ client: fake.client }) });
    expect(fake.calls).toHaveLength(1);
    expect(JSON.stringify(fake.calls[0].messages)).toContain(LOTE15.v113);
    const [p] = await getDb().select().from(schema.learnedPreferences);
    expect(p).toMatchObject({ scope: "producto", scopeValue: String(product.id), stages: ["imagen"], supports: 1, status: "activa", firstBatchId: batch.id });
    expect(p.weight).toBeCloseTo(2 / 3);
    // El siguiente vídeo del mismo producto la lleva; el de otro producto, no; y el mismo vídeo no la recibe dos veces
    // (ya lleva su corrección literal).
    expect((await preferencesFor("imagen", { videoId: b.id })).text).toContain(p.directiveEn);
    expect((await preferencesFor("imagen", { videoId: elsewhere.id })).text).toBe("");
    expect((await preferencesFor("imagen", { videoId: a.id })).text).toBe("");
    // En la señal queda en qué se convirtió.
    const [signal] = await getDb().select().from(schema.learningSignals).where(eq(schema.learningSignals.kind, "rechazado"));
    expect(learningOf(signal.value)).toMatchObject({ estado: "preferencia", preferenceId: p.id });
    expect(signal.distilledAt).not.toBeNull();
    // Otra pasada no vuelve a llamar a Claude ni duplica.
    await learningSweep({ gateway: createGateway({ client: fake.client }) });
    expect(fake.calls).toHaveLength(1);
    expect(await getDb().select().from(schema.learnedPreferences)).toHaveLength(1);
  });

  it("lo que solo vale para ese vídeo se dice y no se convierte en nada; lo del sistema ni se pregunta", async () => {
    const { user, a, b } = await fixture();
    await reject(a.id, user.id, LOTE15.v116, 1);
    await reject(b.id, user.id, "Rehacer con las mismas indicaciones de la tarjeta (arreglo de personas y notas, 29/11)", 1);
    await collectSignals({ videoId: a.id });
    await collectSignals({ videoId: b.id });
    const fake = fakeMessages([{ text: answer({ aplicable: false, motivo: "No dice qué cambiar: solo vale para ese vídeo.", directive: "", directiveEn: "", stages: [] }) }]);
    await learnFromCorrections({ gateway: createGateway({ client: fake.client }) });
    expect(fake.calls).toHaveLength(1);
    expect(await getDb().select().from(schema.learnedPreferences)).toHaveLength(0);
    const signals = await getDb().select().from(schema.learningSignals).orderBy(schema.learningSignals.id);
    expect(signals.map((s) => learningOf(s.value)?.estado)).toEqual(["solo_este_video", "descartada"]);
    expect(learningOf(signals[0].value)?.motivo).toContain("solo vale para ese vídeo");
  });

  it("la misma corrección en otro vídeo del producto refuerza la preferencia (más peso), no crea otra", async () => {
    const { user, a, b } = await fixture();
    await reject(a.id, user.id, LOTE15.v115a, 1);
    await collectSignals({ videoId: a.id });
    await learnFromCorrections({ gateway: createGateway({ client: fakeMessages([{ text: answer({ topic: "avatares-y-fondo", directive: "Cambiar los avatares y el fondo.", directiveEn: "Change the people and the background." }) }]).client }) });
    const [first] = await getDb().select().from(schema.learnedPreferences);
    await reject(b.id, user.id, LOTE15.v115b, 1);
    await collectSignals({ videoId: b.id });
    await learnFromCorrections({ gateway: createGateway({ client: fakeMessages([{ text: answer({ topic: "otro-nombre", refuerza: first.id }) }]).client }) });
    const prefs = await getDb().select().from(schema.learnedPreferences);
    expect(prefs).toHaveLength(1);
    expect(prefs[0].supports).toBe(2);
    expect(prefs[0].weight).toBeGreaterThan(first.weight);
    expect(prefs[0].sourceSignalIds).toHaveLength(2);
  });

  it("nada aprendido prohíbe marcas o personajes de terceros (regla fija suya): se dice por qué", async () => {
    const { user, a } = await fixture();
    await reject(a.id, user.id, "quita el logo de Lidl", 1);
    await collectSignals({ videoId: a.id });
    await learnFromCorrections({ gateway: createGateway({ client: fakeMessages([{ text: answer({ directive: "Nunca mostrar marcas de terceros como Lidl.", directiveEn: "Never show third-party brands like Lidl." }) }]).client }) });
    expect(await getDb().select().from(schema.learnedPreferences)).toHaveLength(0);
    const [signal] = await getDb().select().from(schema.learningSignals);
    expect(learningOf(signal.value)?.estado).toBe("descartada");
  });

  it("si Claude falla, la corrección sigue pendiente y no para el barrido", async () => {
    const { user, a } = await fixture();
    await reject(a.id, user.id, LOTE15.v123, 1);
    await collectSignals({ videoId: a.id });
    expect(await learnFromCorrections({ gateway: createGateway({ client: fakeMessages([{ error: new Error("sin red") }]).client }) })).toBe(0);
    const [signal] = await getDb().select().from(schema.learningSignals);
    expect(signal.distilledAt).toBeNull();
  });
});

describe("Comprobación → Tus correcciones (lo puede comprobar él)", () => {
  beforeEach(truncateAll);
  it("qué escribió, en qué quedó, en qué intentos y vídeos se aplicó con el trozo del prompt; la desactiva y deja de aplicarse; rondas por semana", async () => {
    const { user, a, b } = await fixture();
    const helper = await makeUser("colaborador");
    await reject(a.id, user.id, LOTE15.v113, 1);
    // El intento siguiente del mismo vídeo, con su corrección en el prompt.
    await getDb().insert(schema.generations).values({ videoId: a.id, userId: user.id, kind: "frame", round: 2, status: "done", request: { prompt: `Scene… ${correctionsPrompt([LOTE15.v113], "image")}` }, count: 1, quotedCredits: 0, intentAt: new Date() });
    await collectSignals({ videoId: a.id });
    await learnFromCorrections({ gateway: createGateway({ client: fakeMessages([{ text: answer() }]).client }) });
    const [p] = await getDb().select().from(schema.learnedPreferences);
    // El vídeo siguiente del producto la recibe en su prompt.
    const carried = await preferencesFor("imagen", { videoId: b.id });
    await getDb().insert(schema.generations).values({ videoId: b.id, userId: user.id, kind: "frame", round: 1, status: "done", request: { prompt: `Scene of b.${carried.text}` }, count: 1, quotedCredits: 0, intentAt: new Date() });
    const [row] = await rejectionUses(user);
    expect(row).toMatchObject({ reason: LOTE15.v113, stage: "imagen", conversion: { estado: "preferencia" }, preference: { id: p.id, directive: p.directive, status: "activa" }, canEdit: true });
    expect(row.sameVideo).toHaveLength(1);
    expect(row.sameVideo[0].where).toBe("imagen · intento 2");
    expect(row.sameVideo[0].snippet).toContain(LOTE15.v113);
    expect(row.appliedIn).toHaveLength(1);
    expect(row.appliedIn[0]).toMatchObject({ videoId: b.id, how: "preferencia", where: "imagen · intento 1" });
    expect(row.appliedIn[0].snippet).toContain(p.directiveEn);
    // Solo él la desactiva; desactivada, el siguiente vídeo ya no la lleva.
    await expect(setPreferenceActive(helper, p.id, false)).rejects.toMatchObject({ status: 403 });
    await setPreferenceActive(user, p.id, false);
    expect((await preferencesFor("imagen", { videoId: b.id })).text).toBe("");
    expect((await rejectionUses(user))[0].preference).toMatchObject({ status: "retirada", retiredBy: "dueno" });
    await setPreferenceActive(user, p.id, true);
    expect((await preferencesFor("imagen", { videoId: b.id })).text).toContain(p.directiveEn);
    // Medida: rondas de corrección suyas por vídeo, por semana (3 vídeos, 1 corrección).
    const all = (await indicators(user)).find((r) => r.productId === null)!;
    expect(all.corrections.total).toBe(1);
    expect(all.corrections.perVideo).toBeCloseTo(1 / 3);
  });
});

describe("frontera: fallos de ejecución sí, lo que pedía ese vídeo no (revisión del coordinador, 29/11/2026)", () => {
  beforeEach(truncateAll);
  it("con las respuestas reales de Claude en producción (lote 15): 122 se queda en su vídeo; 113, 123 y 115 se aprenden", async () => {
    expect(CORRECTION_INSTRUCTIONS).toContain("FALLOS DE EJECUCIÓN");
    expect(CORRECTION_INSTRUCTIONS).toContain("te pedí que las 3 personas de pie fueran musulmanes");
    const real: Array<{ video: number; text: string; respuesta: string }> = JSON.parse(readFileSync(new URL("./fixtures/correcciones-lote15-claude.json", import.meta.url), "utf8"));
    const { user, product } = await fixture();
    const [batch] = await getDb().insert(schema.batches).values({ name: "Lote 15", createdBy: user.id }).returning();
    const result = new Map<string, string>();
    for (const r of real) {
      const v = await createVideo(user, product.id, { batchId: batch.id });
      await reject(v.id, user.id, r.text, 1);
      const [signal] = await collectSignals({ videoId: v.id });
      result.set(r.text, await learnFromCorrection(signal, { gateway: createGateway({ client: fakeMessages([{ text: r.respuesta }]).client }) }));
    }
    expect(result.get(LOTE15.v122)).toBe("solo_este_video");
    expect(result.get(LOTE15.v113)).toBe("preferencia");
    expect(result.get(LOTE15.v123)).toBe("preferencia");
    expect(["preferencia", "refuerzo"]).toContain(result.get(LOTE15.v115a));
    expect(result.get(LOTE15.v116)).toBe("solo_este_video");
    // Nada de lo aprendido habla de la gente de ese vídeo.
    for (const p of await getDb().select().from(schema.learnedPreferences)) expect(p.directive.toLowerCase()).not.toContain("musulm");
  });
});
