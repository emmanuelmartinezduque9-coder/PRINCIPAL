import { describe, expect, it } from "vitest";
import type { ReferencePerson } from "@/lib/video-people";
import { NO_FLOATING_LOGOS } from "@/server/videos/localization";
import { NO_PEOPLE_PICTURES } from "@/server/videos/frame";
import {
  analysisImageManifest,
  assembleFramePrompt,
  frameSlots,
  resolveFrameCitations,
  sanitizeFramePrompt,
} from "@/server/videos/frame-manifest";
import { imageManifest, type ManifestItem, type ManifestRefs } from "@/server/videos/manifest";
import { checkFramePrompt, checkImagePrompt, isPromptProblem } from "@/server/videos/prompt-check";
import type { Video } from "@/server/videos/videos";
import auditoria from "./fixtures/auditoria-imagen-20261129.json";

/**
 * Auditoría de GPT del 29/11/2026: dos imágenes iniciales reales (coche b8fd7fba, supermercado
 * 2ea830a1) conservaron caras, cabina y pasillo de la referencia. Sus prompts decían «image 2 es el
 * avatar» con image 2 = foto de Pinterest, «image 3 es el producto» con image 3 = un retrato, y
 * «replicate it exactly» antes de los avatares. La comprobación de entonces solo miraba vocabulario y
 * los dejó pasar. Ahora el prompt se resuelve contra el manifiesto final y se valida antes de gastar.
 */

const errors = (issues: Array<{ level: string; message: string }>) => issues.filter((i) => i.level === "error").map((i) => i.message);

const person = (id: string, gender: "mujer" | "hombre", notes: string, extra: Partial<ReferencePerson> = {}): ReferencePerson =>
  ({ id, gender, approxAge: 30, notes, opening: true, appearances: [{ startS: 0, endS: 3, shot: 1 }], ...extra }) as ReferencePerson;

const video = { avatarMode: "automatico", avatarPhotoId: null, environmentPhotoId: null, frameUse: "start_image", clipModel: "hf_mult_motion_control" } as unknown as Video;

/** Coche: infoproducto (sin artículo), dos fotos de Pinterest y dos personas en la apertura. */
const cochePeople = [person("nieto", "hombre", "Joven de pelo rizado oscuro, conduce, camisa vaquera clara"), person("abuela", "mujer", "Anciana de pelo gris corto y gafas, rebeca granate de punto")];
const cocheRefs: ManifestRefs = {
  photos: [],
  variant: null,
  avatar: { kind: "pending" },
  people: cochePeople,
  autoAvatars: [{ personId: "nieto", avatarId: 31 }, { personId: "abuela", avatarId: 32 }],
  pinterest: ["calle-desde-coche", "otra-calle"],
  manualEnvironmentRefs: [],
  approvedMethod: true,
  productHidden: true,
  packagingHidden: true,
};

/** Supermercado: el producto y su caja no se ven en la apertura (no se adjuntan); una foto de Pinterest. */
const superPeople = [
  person("mujer_embarazada", "mujer", "Mujer embarazada, pelo castaño claro ondulado, expresión de sorpresa"),
  person("hombre_carrito", "hombre", "Hombre con barba rubia, empuja el carrito"),
];
const superRefs: ManifestRefs = {
  photos: [
    { id: 50, role: "articulo", mime: "image/jpeg", size: 1 },
    { id: 60, role: "embalaje", mime: "image/jpeg", size: 1 },
  ] as ManifestRefs["photos"],
  variant: null,
  avatar: { kind: "pending" },
  people: superPeople,
  autoAvatars: [{ personId: "mujer_embarazada", avatarId: 41 }, { personId: "hombre_carrito", avatarId: 42 }],
  pinterest: ["supermercado-frutas"],
  manualEnvironmentRefs: [],
  approvedMethod: true,
  productHidden: true,
  packagingHidden: true,
};

const coche = imageManifest(video, cocheRefs);
const supermercado = imageManifest(video, superRefs);

/** La parte del desglose de cada prompt real: lo que había antes de los párrafos añadidos por capas. */
const baseOf = (prompt: string) => prompt.slice(0, prompt.indexOf("\n\nThe place IS the place in"));

/** Lo que `frame.ts` envía, sin los sufijos de órdenes del dueño. */
const build = (video_: Video, refs: ManifestRefs, base: string, manifest: ManifestItem[]) =>
  `${assembleFramePrompt(resolveFrameCitations(base, analysisImageManifest(video_, refs), manifest), manifest, { approved: false, people: refs.people })} ${NO_PEOPLE_PICTURES} ${NO_FLOATING_LOGOS}`;

describe("manifiesto final de la imagen: los adjuntos reales de la auditoría", () => {
  it("coche: composición, entorno principal, dos avatares y la segunda calle solo como textura", () => {
    expect(frameSlots(coche).map((s) => [s.index, s.id, s.role])).toEqual([
      [1, "composicion", "composicion"],
      [2, "entorno:1", "entorno"],
      [3, "avatar:nieto", "avatar"],
      [4, "avatar:abuela", "avatar"],
      [5, "textura:1", "textura"],
    ]);
  });
  it("supermercado: el producto y la caja no se adjuntan; 3 y 4 son retratos", () => {
    expect(frameSlots(supermercado).map((s) => [s.index, s.role])).toEqual([[1, "composicion"], [2, "entorno"], [3, "avatar"], [4, "avatar"]]);
    // El desglose numeró contra otro manifiesto: 2 avatar, 3 producto, 4 caja.
    expect(analysisImageManifest(video, superRefs).map((m) => [m.index, m.role])).toEqual([[1, "composicion"], [2, "avatar"], [3, "articulo"], [4, "embalaje"]]);
  });
});

describe("los dos prompts reales de la auditoría", () => {
  it("hoy pasan la comprobación de vocabulario (por eso se gastaron créditos)", () => {
    expect(errors(checkImagePrompt(auditoria.coche.prompt, coche))).toEqual([]);
    expect(errors(checkImagePrompt(auditoria.supermercado.prompt, supermercado))).toEqual([]);
  });

  it("coche: el validador lo rechaza (image 2 como conductor y como sitio, «replicate it exactly», ropa «as in the source»)", () => {
    const found = errors(checkFramePrompt(auditoria.coche.prompt, coche));
    expect(found.some((m) => m.startsWith("image 2 se usa como la identidad de una persona"))).toBe(true);
    expect(found).toContain("image 2 tiene dos papeles en el prompt: la identidad de una persona y el entorno principal.");
    expect(found.some((m) => m.startsWith("image 5 se usa como el entorno principal"))).toBe(true);
    expect(found).toContain("Frase incompatible con las referencias: «replicate it exactly».");
    expect(found.some((m) => m.startsWith("Frase incompatible") && m.includes("as in the source"))).toBe(true);
    expect(found.every(isPromptProblem)).toBe(true);
  });

  it("supermercado: el validador lo rechaza (avatar en el fondo, producto y caja en dos retratos sin adjunto propio)", () => {
    const found = errors(checkFramePrompt(auditoria.supermercado.prompt, supermercado));
    expect(found.some((m) => m.startsWith("image 2 se usa como la identidad de una persona"))).toBe(true);
    expect(found.some((m) => m.startsWith("image 3 se usa como el producto") && m.endsWith("No se adjunta el producto."))).toBe(true);
    expect(found.some((m) => m.startsWith("image 4 se usa como la caja") && m.endsWith("No se adjunta la caja."))).toBe(true);
    expect(found.some((m) => m.includes("overrides any earlier instruction"))).toBe(true);
    expect(found.every(isPromptProblem)).toBe(true);
  });
});

describe("el mismo desglose resuelto contra el manifiesto final pasa", () => {
  it("coche: identidad del avatar, solo composición de image 1, un entorno principal y sin ropa del original", () => {
    const prompt = build(video, cocheRefs, baseOf(auditoria.coche.prompt), coche);
    expect(errors(checkFramePrompt(prompt, coche))).toEqual([]);
    expect(errors(checkImagePrompt(prompt, coche))).toEqual([]);
    expect(prompt).toContain("Use image 1 ONLY for the composition, camera and action: the same phone-video frame");
    expect(prompt).toContain("The young man is the man in image 3 and only him");
    expect(prompt).toContain("comes exclusively from the avatar in image 3, never from image 1");
    expect(prompt).not.toMatch(/replicate it exactly|as in the source|overrides any earlier/i);
    expect(prompt).toContain("The place IS the place in image 2:");
    expect(prompt).not.toContain("image 2 and image 5");
    expect(prompt).toContain("image 5 is realism reference only for photographic texture");
    expect(prompt).toContain("abuela: image 4; replace the person at this source position/role");
    expect(prompt).toContain("Image 1 is the source frame, used ONLY for composition");
  });

  it("supermercado: el producto y la caja que no se adjuntan desaparecen; cada número un papel", () => {
    const prompt = build(video, superRefs, baseOf(auditoria.supermercado.prompt), supermercado);
    expect(errors(checkFramePrompt(prompt, supermercado))).toEqual([]);
    expect(prompt).toContain("The woman is the woman in image 3 and only her");
    expect(prompt).not.toMatch(/image \d+\s*is the exact selected product|is its exact retail packaging/);
    expect(prompt).toContain("Do not show the exact selected product or any retail box at this opening");
    expect(prompt).not.toContain("\\n");
    // La orden de conservar la ropa del original («Keep her pregnant, with her fitted cream sweater…») se quita.
    expect(prompt).not.toContain("fitted cream sweater");
    expect(prompt).toContain("mujer_embarazada: image 3");
    expect(prompt).toContain("hombre_carrito: image 4");
    expect(prompt).toContain("image 2 is the main environment reference of this shot");
  });
});

describe("validador de la imagen contra su manifiesto", () => {
  const product = imageManifest({ ...video, avatarMode: "nadie" } as unknown as Video, {
    photos: [{ id: 50, role: "articulo", mime: "image/jpeg", size: 1 }, { id: 60, role: "embalaje", mime: "image/jpeg", size: 1 }] as ManifestRefs["photos"],
    variant: null,
    avatar: null,
    pinterest: ["sala"],
  });
  const good =
    "Use image 1 ONLY for the opening action: two hands hold the box. image 2 is the exact selected product. image 3 is its exact retail packaging. The place IS the place in image 4: a bright kitchen.";

  it("un prompt coherente pasa", () => {
    expect(product.map((m) => m.role)).toEqual(["composicion", "articulo", "embalaje", "pinterest"]);
    expect(errors(checkFramePrompt(good, product))).toEqual([]);
  });
  it("números que no existen y adjuntos sin papel", () => {
    expect(errors(checkFramePrompt(`${good} Image 7 shows the lid.`, product))).toContain("image 7 no existe: esta imagen lleva 4 referencias.");
    expect(errors(checkFramePrompt(good.replace("image 3 is its exact retail packaging.", ""), product))).toContain("Falta decir para qué sirve la image 3 (la caja de la variante).");
  });
  it("un número con dos papeles", () => {
    expect(errors(checkFramePrompt(`${good} image 2 is its exact retail packaging.`, product))).toContain("image 2 tiene dos papeles en el prompt: el producto y la caja.");
  });
  it("«replicate image 1 exactly» solo es incompatible si algo se sustituye", () => {
    expect(errors(checkFramePrompt(`${good} Replicate image 1 exactly.`, product))).toContain("Frase incompatible con las referencias: «Replicate image 1 exactly».");
    const onlyFrame = [{ index: 1, tag: "image 1", source: { kind: "reference_frame" }, role: "composicion" }] as ManifestItem[];
    expect(errors(checkFramePrompt("Replicate image 1 exactly, with the woman in image 1.", onlyFrame))).toEqual([]);
  });
  it("sin avatares (personas de la referencia), «the woman in image 1» no es un error", () => {
    expect(errors(checkFramePrompt(`${good} The woman in image 1 keeps her pose.`, product))).toEqual([]);
  });
  it("las negaciones no dan papel («never from image 1»)", () => {
    expect(errors(checkFramePrompt(`${good} The result must not look like the room of image 1.`, product))).toEqual([]);
  });
  it("la reescritura local quita lo incompatible sin tapar una frase con otra", () => {
    const slots = frameSlots(coche);
    expect(sanitizeFramePrompt("Use image 1 as the base and replicate it exactly: same crop. Keep their original clothing. The car is grey.", slots)).toBe(
      "Use image 1 ONLY for the composition, camera and action: same crop. The car is grey.",
    );
  });
});

describe("caja visible con el artículo oculto (PlusterMaler, vídeo 4 del lote 39)", () => {
  it("se adjunta la caja real aunque el artículo no se vea", () => {
    const manifest = imageManifest(video, { ...superRefs, productHidden: true, packagingHidden: false });
    expect(manifest.map((m) => m.role)).toContain("embalaje");
    expect(manifest.map((m) => m.role)).not.toContain("articulo");
  });
  it("con la caja oculta tampoco se adjunta", () => {
    expect(imageManifest(video, superRefs).map((m) => m.role)).not.toContain("embalaje");
  });
});
