import fs from "node:fs";
import { describe, expect, it } from "vitest";
import type { Catalog } from "../src/server/concept-library/catalog";
import type { ConceptSnapshot } from "../src/lib/concept-snapshot";
import type { CardPlan } from "../src/server/videos/card-plan";
import { requiredDialogue } from "../src/server/videos/dialogue-contract";
import { imageManifest, clipManifest, type ManifestRefs } from "../src/server/videos/manifest";
import type { Video } from "../src/server/videos/videos";
import type { PhotoInfo } from "../src/server/photos";
import { COUNTDOWN_GERMAN, conceptAnalysisInstructions, conceptLiteralContent, conceptOutputProblems, conceptTimelineProblems, conceptPreflight, executableConceptPrompt, withConceptPlan } from "../src/server/videos/concept-execution";
const catalog = JSON.parse(fs.readFileSync("reglas/biblioteca-conceptos.json", "utf8")) as Catalog;
const snapshot: ConceptSnapshot = { template: catalog.versions.find(v => v.name === "1,2,3" && !v.sourceAccount)!, scope: "solo_gancho" };
const base: CardPlan = { version: 1, orders: [], bodySource: "library", segments: [] };
const destination = { language: "de", notes: "Una mujer en casa con la variante amarilla y su caja exacta", model: "seedance_2_5", variantId: 9 };
const preflight = { snapshot, kind: "solo_gancho", hookSeconds: 6, model: "seedance_2_5", language: "de", notes: "", hasReference: false };

describe("biblioteca: contrato de ejecución sin proveedor", () => {
  it("usa fotos de variante/caja y avatar exactos sin fuente ficticia, y respeta un fondo propio", () => {
    const video = { conceptSnapshot: snapshot, kind: "solo_gancho", referenceStatus: "not_required", clipModel: "seedance_2_5", avatarMode: "elegido", avatarPhotoId: 1, environmentPhotoId: 6, frameUse: "start_image" } as unknown as Video;
    const refs: ManifestRefs = {
      photos: [{ id: 1, role: "avatar" }, { id: 2, role: "articulo" }, { id: 3, role: "embalaje" }, { id: 4, role: "articulo" }, { id: 5, role: "embalaje" }, { id: 6, role: "entorno" }] as PhotoInfo[],
      variant: { articlePhotoIds: [4], packagingPhotoId: 5 }, avatar: null, pinterest: ["a".repeat(64)],
    };
    const image = imageManifest(video, refs);
    expect(image.map(item => item.source)).toEqual([{ kind: "photo", photoId: 1 }, { kind: "photo", photoId: 4 }, { kind: "photo", photoId: 5 }, { kind: "photo", photoId: 6 }]);
    expect(image.at(-1)?.ownerSelected).toBe(true);
    expect(image.some(item => item.source.kind === "pinterest" || item.source.kind === "reference_frame")).toBe(false);
    const clip = clipManifest(video, refs);
    expect(clip.some(item => item.source.kind === "reference_video")).toBe(false);
    expect(clip.filter(item => item.role === "articulo" || item.role === "embalaje").map(item => item.source)).toEqual([{ kind: "photo", photoId: 4 }, { kind: "photo", photoId: 5 }]);
  });
  it("entrega el prompt literal de la versión exacta y separa notas documentales", () => {
    expect(JSON.parse(conceptLiteralContent(snapshot))).toMatchObject({ version: snapshot.template.version, promptHash: snapshot.template.promptHash, prompt_literal: executableConceptPrompt(snapshot.template.originalPrompt) });
    expect(executableConceptPrompt("Literal\n\nNOTAS (nunca se envían al motor)\nNo enviar")).toBe("Literal\n\n");
    expect(executableConceptPrompt("<!-- NOTAS (nunca se envian al motor)\nPrivado\n-->\nLiteral")).toBe("\nLiteral");
    expect(snapshot.template.originalPrompt).toContain("Mal sehen, wie es geworden ist.");
  });
  it("congela voz alemana, variante y ocultación en el contrato existente", () => {
    const plan = withConceptPlan(base, snapshot, destination);
    expect(requiredDialogue(plan)).toEqual([{ speaker: "principal", language: "de", text: COUNTDOWN_GERMAN, startS: 0, endS: 6 }]);
    expect(plan.segments![0]).toMatchObject({ variantId: 9, effectiveModel: "seedance_2_5", reuse: false, endS: 6 });
    expect(plan.segments![0].prompt).toContain("fully hidden throughout all three motions");
    expect(plan.segments![0].prompt).toContain("Only after the COMPLETE final sentence ends");
    expect(plan.segments![0].audio.music).toContain("None");
  });
  it("detecta duración, silencio, tela y falta de fuente antes de gastar", () => {
    expect(conceptPreflight(preflight)).toBeNull();
    expect(conceptPreflight({ ...preflight, hookSeconds: 4 })).toContain("seis segundos");
    expect(conceptPreflight({ ...preflight, notes: "sin tela" })).toContain("contradice");
    expect(conceptPreflight({ ...preflight, notes: "sin diálogo" })).toContain("contradice");
    expect(conceptPreflight({ ...preflight, model: "hf_mult_motion_control" })).toContain("vídeo fuente");
  });
  it("conserva una corrección expresa de revelado y rechaza dos momentos incompatibles", () => {
    const plan = withConceptPlan(base, snapshot, { ...destination, notes: "Revelar durante la frase final" });
    expect(plan.segments![0].prompt).toContain("Reveal timing requested by the owner: Revelar durante la frase final");
    expect(plan.segments![0].prompt).not.toContain("Only after the COMPLETE");
    expect(conceptPreflight({ ...preflight, notes: "Revelar antes de la frase.\nDestapar después de terminarla." })).toContain("incompatibles");
  });
  it("preserva cuerpo y modelo propios y no crea otra solicitud para cuerpos reutilizados", () => {
    const countdown = withConceptPlan(base, snapshot, destination).segments![0];
    const body = { ...countdown, id: "cuerpo-elegido", part: "body" as const, startS: 6, endS: 12, effectiveModel: undefined, reuse: true };
    const plan = withConceptPlan({ ...base, segments: [{ ...countdown, part: "whole" }, body] }, { ...snapshot, scope: "completo" }, destination);
    expect(plan.segments).toHaveLength(2);
    expect(plan.segments![1]).toEqual(body);
    expect(() => withConceptPlan({ ...base, segments: [{ ...countdown, endS: 12, part: "whole" }] }, snapshot, destination)).toThrow("mezcla");
  });
  it("reconstruye para prenda/una persona en casa y rechaza contexto de fuente residual", () => {
    const plan = withConceptPlan(base, snapshot, destination);
    const output = { imagePrompt: "One woman at home, opaque cloth covering the exact yellow garment packaging.", videoPrompt: "Reveal the selected yellow garment and its exact packaging.", adaptation: [{ original: "display", equivalent: "garment" }], cardPlan: plan };
    expect(conceptOutputProblems(snapshot, output, destination.notes, "de")).toEqual([]);
    expect(conceptOutputProblems(snapshot, { ...output, videoPrompt: "Both employees push a shopping cart with zielalarm." }, destination.notes, "de").length).toBeGreaterThan(0);
    expect(conceptOutputProblems(snapshot, { ...output, videoPrompt: "One woman at home. No shopping cart. Without store employees. Remove zielalarm." }, destination.notes, "de")).toEqual([]);
    expect(conceptOutputProblems(snapshot, { ...output, videoPrompt: "Both employees push a shopping cart." }, destination.notes + " Sin empleados ni carrito.", "de").length).toBeGreaterThan(0);
    expect(conceptAnalysisInstructions(snapshot, "de", destination.notes)).toContain("Una referencia propia de fondo manda");
    expect(conceptAnalysisInstructions(snapshot, "de", destination.notes)).toContain("caja exactas mandan");
  });
  it("comprueba el límite del gancho contra tomas reales y mantiene el cuerpo fuera del tope", () => {
    const plan = withConceptPlan(base, snapshot, destination);
    expect(conceptTimelineProblems(snapshot, [{ startS: 0, endS: 6 }], plan)).toEqual([]);
    expect(conceptTimelineProblems(snapshot, [{ startS: 0, endS: 15 }], plan).length).toBeGreaterThan(0);
    const body = { ...plan.segments![0], id: "body", startS: 6, endS: 12, part: "body" as const };
    expect(conceptTimelineProblems({ ...snapshot, scope: "completo" }, [{ startS: 0, endS: 6 }, { startS: 6, endS: 12 }], { ...plan, segments: [...plan.segments!, body] })).toEqual([]);
  });
  it("no generaliza recetas de un aparato a otro producto", () => {
    const recipe = catalog.versions.find(v => v.family === "DISCO NEVERA")!;
    expect(conceptPreflight({ ...preflight, snapshot: { template: recipe, scope: "completo" }, productName: "Camiseta" })).toContain("específica");
  });
  it("un cambio posterior del catálogo no altera el literal congelado del encargo", () => {
    const frozen = structuredClone(snapshot);
    const changed = structuredClone(snapshot);
    changed.template.originalPrompt = "Prompt nuevo";
    expect(conceptLiteralContent(frozen)).not.toEqual(conceptLiteralContent(changed));
    expect(frozen.template.originalPrompt).toBe(snapshot.template.originalPrompt);
  });
});
