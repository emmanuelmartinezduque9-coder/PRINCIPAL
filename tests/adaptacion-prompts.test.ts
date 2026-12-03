import { describe, expect, it } from "vitest";
import type { ManifestItem, ManifestRefs } from "@/server/videos/manifest";
import { imageManifest } from "@/server/videos/manifest";
import { assembleFramePrompt, resolveFrameCitations } from "@/server/videos/frame-manifest";
import { checkAdaptationPrompt } from "@/server/videos/prompt-check";
import { countdownClipConstraint, countdownOpeningConstraint, isCountdownAdaptation, adaptationMechanicsSchema, validateAdaptationMechanics } from "@/server/videos/adaptation-rules";
import type { Video } from "@/server/videos/videos";
import type { ReferencePerson } from "@/lib/video-people";

const woman: ReferencePerson = { id: "mujer", opening: true, gender: "mujer", approxAge: 30, notes: "", appearances: [{ startS: 0, endS: 6 }] };
const video = { id: 1, avatarMode: "automatico", avatarPhotoId: null, environmentPhotoId: null } as Video;
const refs: ManifestRefs = { people: [woman], autoAvatars: [{ personId: woman.id, avatarId: 20 }], photos: [{ id: 31, role: "articulo", mime: "image/jpeg", size: 100 }, { id: 32, role: "embalaje", mime: "image/jpeg", size: 100 }], variant: { articlePhotoIds: [31], packagingPhotoId: 32 }, avatar: null };

describe("adaptaciones: manifiesto final bloqueante", () => {
  it("3: la variante rosa fija artículo y embalaje concretos en todas las apariciones", () => {
    const manifest = imageManifest(video, refs);
    const prompt = assembleFramePrompt("A woman demonstrates the exact selected product.", manifest, { approved: false, people: [woman] });
    expect(checkAdaptationPrompt(prompt, manifest, { people: [woman], productPhotoIds: [31, 32] })).toEqual([]);
    const otherVariant = manifest.map((item): ManifestItem => item.role === "embalaje" ? { ...item, source: { kind: "photo", photoId: 999 } } : item);
    expect(checkAdaptationPrompt(prompt, otherVariant, { people: [woman], productPhotoIds: [31, 32] }).some((e) => e.message.includes("no es una foto"))).toBe(true);
  });

  it("5: insertar un fondo antes del avatar conserva su referencia por papel", () => {
    const before = imageManifest(video, refs);
    const final = imageManifest(video, { ...refs, pinterest: ["room", "texture"], approvedMethod: true });
    const avatar = final.find((item) => item.role === "avatar")!;
    const original = before.find((item) => item.role === "avatar")!;
    const prompt = resolveFrameCitations(`The woman from image ${original.index}.`, before, final, true);
    expect(prompt).toBe(`The woman from image ${avatar.index}.`);
    expect(avatar.source).toEqual({ kind: "avatar", avatarId: 20 });
    expect(checkAdaptationPrompt(prompt, final, { people: [woman], productPhotoIds: [31, 32] })).toEqual([]);
  });

  it("6: realismo y composición nunca aportan identidad", () => {
    const manifest = imageManifest(video, { ...refs, pinterest: ["room", "texture"] });
    const texture = manifest.filter((item) => item.role === "pinterest").at(-1)!;
    expect(checkAdaptationPrompt(`The woman from image ${texture.index}.`, manifest).some((e) => e.message.includes("papel adjunto es pinterest"))).toBe(true);
    expect(checkAdaptationPrompt("The woman from image 1.", manifest).some((e) => e.message.includes("papel adjunto es composicion"))).toBe(true);
    expect(checkAdaptationPrompt("A woman.", manifest.filter((item) => item.role !== "avatar"), { people: [woman] }).some((e) => e.message.includes("no tiene referencia de identidad"))).toBe(true);
  });

  it("bloquea ordinales huérfanos, marca de origen y marcadores antes de enviar", () => {
    const manifest = imageManifest(video, refs);
    const errors = checkAdaptationPrompt("Use image [99] and <<<PRODUCT_ID>>> from EisWerk.", manifest, { forbiddenSourceTerms: ["EisWerk"] });
    expect(errors.map((e) => e.message).join(" ")).toMatch(/no existe.*marcadores.*EisWerk/);
    expect(() => resolveFrameCitations("Use image 99.", manifest, manifest, true)).toThrow("no tiene adjunto equivalente");
    expect(checkAdaptationPrompt("Use product id 55 with [IDIOMA] and {PRODUCTO}.", manifest, { forbiddenSourceIds: [55] }).map((e) => e.message).join(" ")).toMatch(/marcadores.*identificador comercial/);
  });
});

describe("cuenta atrás extraída del prompt real, nunca del nombre", () => {
  it("8: frame inicial con producto y caja completamente cubiertos", () => {
    expect(isCountdownAdaptation(["Three women in a living room say Eins… Zwei… Drei…"])).toBe(true);
    expect(isCountdownAdaptation(["Four employees at the store say Eins… Zwei… Drei…"])).toBe(true);
    expect(isCountdownAdaptation(["Concept named 1,2,3; a woman brushes her hair."])).toBe(false);
    expect(countdownOpeningConstraint()).toContain("completely covered");
    expect(countdownOpeningConstraint()).toContain("must not show the uncovered product or packaging");
  });

  it("9: revelado después de la frase completa o momento literal pedido, sin cortar diálogo", () => {
    const normal = countdownClipConstraint("alemán", null);
    expect(normal).toContain("Eins… Zwei… Drei…");
    expect(normal).toContain("Mal sehen, wie es geworden ist.");
    expect(normal).toContain("Only after the COMPLETE final sentence ends");
    expect(normal).toContain("never reveal early or cut the dialogue");
    expect(normal).toContain("applies only to this countdown");
    const requested = countdownClipConstraint("de", "revela al terminar Drei y sigue hablando");
    expect(requested).toContain("revela al terminar Drei y sigue hablando");
    expect(requested).toContain("Complete the dialogue without truncation");
  });
});


describe("4: mapa de funcionamiento y procedencia", () => {
  const mechanics = { atencion: "contraste", expectativa: "resultado", problema: "melena despeinada", quienProblema: "mujer detrás", quienSolucion: "mujer delante", oculto: "cepillo", accionRevelado: "saca el cepillo", resultadoVisible: "melena entera peinada", ordenImprescindible: ["cepillar", "resultado"], simultaneidad: "la persona detrás sigue despeinada", circunstancial: [], movimientoCompatible: false,
    mapaPorToma: [{ tramo: "clip", origen: "delante duerme con almohada", funcion: "contraste simultáneo", equivalenteDestino: "cepillar toda la melena", estadoInicial: "melena despeinada", accion: "pasadas por ambos lados y largos posteriores", resultadoVisible: "melena entera suave, persona detrás mantiene el problema" }],
    requisitos: [{ requisito: "Conservar contraste", procedencia: "inferido" as const, citaLiteral: null, tramo: "clip", referencia: "prompt aprobado", prompt: "video" as const, comprobacion: "persona detrás mantiene el problema" }] };
  it("guarda función, equivalente, estado y acción reconstruida sin atribuir inferencias al dueño", () => {
    const parsed = adaptationMechanicsSchema.parse(mechanics);
    expect(validateAdaptationMechanics(parsed, ["clip"], "")).toEqual([]);
    expect(parsed.mapaPorToma[0].accion).not.toContain("duerme");
    expect(parsed.movimientoCompatible).toBe(false);
    expect(validateAdaptationMechanics(parsed, ["clip", "clip:1"], "")).toContain("El mapa de adaptación no cubre clip:1.");
    expect(validateAdaptationMechanics({ ...parsed, requisitos: [{ ...parsed.requisitos[0], procedencia: "expreso", citaLiteral: "orden inventada" }] }, ["clip"], "nota real")).toContain("Un requisito expreso no cita literalmente la nota del dueño.");
  });
});
