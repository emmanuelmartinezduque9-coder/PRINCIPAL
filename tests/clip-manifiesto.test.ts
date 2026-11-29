import { describe, expect, it } from "vitest";
import type { AutoPersonAvatar, ReferencePerson } from "@/lib/video-people";
import type { ClipModel } from "@/lib/clip-models";
import { NO_FLOATING_LOGOS } from "@/server/videos/localization";
import { productEverywhere, wholeVideoPreamble } from "@/server/videos/clip";
import {
  analysisClipManifest,
  assembleClipPrompt,
  clipPromptFromAnalysis,
  clipSlots,
  expandImageLists,
  resolveClipCitations,
} from "@/server/videos/clip-manifest";
import { clipManifest, genjutsuImageTag, implicitVariant, SOURCE_VIDEO_TAG, type ManifestItem, type ManifestRefs } from "@/server/videos/manifest";
import { checkClipPrompt, isPromptProblem } from "@/server/videos/prompt-check";
import type { Video } from "@/server/videos/videos";
import reales from "./fixtures/clips-reales-20261129.json";

/**
 * Peticiones de clip reales de producción (29/11/2026, solo lectura). Los números del prompt coincidían con los
 * `image_references` enviados, pero los papeles se contradecían: el texto del desglose y, pegada detrás, una frase
 * de Codex por cada adjunto que «no citaba» (las listas «Images [4], [5]» no contaban como cita).
 */

type Real = (typeof reales.videos)[keyof typeof reales.videos];
const errors = (issues: Array<{ level: string; message: string }>) => issues.filter((i) => i.level === "error").map((i) => i.message);
const MODEL: ClipModel = "hf_mult_motion_control";

function videoOf(real: Real): Video {
  return { avatarMode: real.avatarMode, avatarPhotoId: null, environmentPhotoId: null, frameUse: real.frameUse, clipModel: real.clipModel, segmentDurationMs: real.segmentDurationMs, variantId: real.variantId } as unknown as Video;
}

/** Lo que daría hoy `manifestRefsFor` (variante elegida o, sin elegir, UNA: la primera; canciones sin artículo). */
function refsOf(real: Real): ManifestRefs {
  const cancion = !real.photos.some((p) => p.role === "articulo");
  const chosen = real.variantId === null ? implicitVariant(real.variants, null) : real.variants.find((v) => v.id === real.variantId) ?? null;
  return {
    photos: real.photos.map((p) => ({ id: p.id, role: p.role, mime: "image/jpeg", size: 1 })) as ManifestRefs["photos"],
    variant: chosen && !cancion ? { articlePhotoIds: chosen.articlePhotoIds, packagingPhotoId: chosen.packagingPhotoId } : null,
    variantId: chosen?.id ?? null,
    avatar: { kind: "library", avatarId: Number(real.autoAvatarId) },
    people: real.people as ReferencePerson[],
    autoAvatars: real.autoAvatars as AutoPersonAvatar[],
    importedOpening: false,
    pinterest: [],
    manualEnvironmentRefs: [],
  };
}

/** Como `buildClipRequest` (sin base de datos): manifiesto final, prompt resuelto, sitios con dos fotos y cierre. */
function rebuild(real: Real) {
  const video = videoOf(real);
  const refs = refsOf(real);
  const manifest = clipManifest(video, refs, undefined, MODEL);
  const { prompt: base, unknown } = clipPromptFromAnalysis(real.videoPrompt, video, refs, MODEL, manifest);
  const paragraphs: string[] = [];
  real.places.slice(1).forEach((place, i) => {
    const first = manifest.length;
    for (const sha of [`p${i}a`, `p${i}b`]) manifest.push({ index: manifest.length, tag: genjutsuImageTag(manifest.length), source: { kind: "pinterest", sha256: sha }, role: "entorno" });
    paragraphs.push(`From ${place.startS}s to ${place.endS}s the scene takes place in ${place.place}: rebuild that setting from images [${first}]..[${manifest.length - 1}] (real photos of it), localized to the target country; keep the action (${place.action}) and ${place.keepObjects.join(", ")}. Image [1] only supplies the opening cast, the product, the outfit and the look; follow the per-person identity schedule for later entrants; do not carry its background there.`);
  });
  const prompt = `${wholeVideoPreamble(MODEL, real.segmentDurationMs)}${base}${paragraphs.length ? `\n\n${paragraphs.join("\n\n")}` : ""}${productEverywhere(MODEL, manifest, real.variantId !== null)}\n\n${NO_FLOATING_LOGOS}`;
  return { video, refs, manifest, prompt, unknown };
}

/** El manifiesto que de verdad llevaba una petición enviada (papeles por posición, como los montaba el código de entonces). */
function sentManifest(roles: Array<ManifestItem["role"]>, people: ReferencePerson[] = []): ManifestItem[] {
  let person = 0;
  return [
    { index: 1, tag: SOURCE_VIDEO_TAG, source: { kind: "reference_video" }, role: "video_referencia" },
    ...roles.map((role, i): ManifestItem => ({
      index: i + 1,
      tag: genjutsuImageTag(i + 1),
      role,
      source: role === "imagen_aprobada" ? { kind: "approved_frame" } : { kind: "photo", photoId: i },
      ...(role === "avatar" && people[person] ? { person: people[person++] } : {}),
    })),
  ];
}

describe("peticiones de clip reales: los números coinciden, los papeles no", () => {
  it("las cuatro peticiones citan exactamente los image_references que se enviaron", () => {
    for (const clip of Object.values(reales.clips)) {
      const images = clip.medias.filter((m) => m === "image_references").length;
      const cited = new Set([...expandImageLists(clip.prompt).matchAll(/image\s*\[(\d+)\]/giu)].map((m) => Number(m[1])));
      expect(Math.max(...cited)).toBe(images);
    }
  });

  it("vídeo 111 (clip 562): «other variants» y además «todo el producto» con image [4], [5] y [6]", () => {
    const real = reales.videos["111"];
    const manifest = sentManifest(["imagen_aprobada", "avatar", "articulo", "articulo", "articulo", "articulo", "embalaje", "embalaje", "entorno", "entorno"], real.people as ReferencePerson[]);
    const found = errors(checkClipPrompt(reales.clips["562"].prompt, manifest, { people: real.people as ReferencePerson[] }));
    expect(found).toContain("Dos fotos distintas como todo el producto: image [4], image [5], image [6].");
    expect(found.some((m) => m.startsWith("Frase incompatible") && m.includes("other variants"))).toBe(true);
  });

  it("vídeo 116 (clip 553): «usa la rosa de image [3]» y debajo «todo el producto es image [4]» y «es image [5]»", () => {
    const real = reales.videos["116"];
    const manifest = sentManifest(["imagen_aprobada", "avatar", "articulo", "articulo", "articulo", "embalaje"], real.people as ReferencePerson[]);
    expect(errors(checkClipPrompt(reales.clips["553"].prompt, manifest, { people: real.people as ReferencePerson[] }))).toContain("Dos fotos distintas como todo el producto: image [4], image [5].");
  });

  it("vídeos 131 y 132 (clips 520 y 521): «la mujer no es el avatar» y debajo «image [3] es la identidad de la mujer»", () => {
    for (const [id, clip] of [["131", "520"], ["132", "521"]] as const) {
      const people = reales.videos[id].people as ReferencePerson[];
      const manifest = sentManifest(["imagen_aprobada", "avatar", "avatar", "articulo", "articulo", "embalaje"], people);
      const found = errors(checkClipPrompt(reales.clips[clip].prompt, manifest, { people }));
      expect(found.some((m) => m.startsWith("Frase incompatible")), `${id}: ${found.join(" | ")}`).toBe(true);
    }
  });
});

describe("el mismo vídeo hoy: un manifiesto, citas resueltas una vez y validador limpio", () => {
  for (const id of ["115", "131", "132", "133", "134"] as const) {
    it(`vídeo ${id}: cada adjunto con un papel y sin contradicciones`, () => {
      const real = reales.videos[id];
      const { manifest, prompt, unknown, refs } = rebuild(real);
      expect(unknown).toEqual([]);
      expect(errors(checkClipPrompt(prompt, manifest, { people: refs.people }))).toEqual([]);
      for (const person of real.people as ReferencePerson[]) {
        const tag = manifest.find((item) => item.person?.id === person.id)!.tag;
        expect(prompt).toContain(`Use ${tag} only as the identity of person ${person.id}`);
      }
      expect(prompt).not.toMatch(/not the avatar|no avatar|a different (?:adult |teenage )?(?:man|woman|adolescent)|own consistent identity|other variants/i);
      expect(prompt).not.toMatch(/overrides any earlier/i);
    });
  }

  it("vídeo 115 (dos personas, variante Lavanda): el producto y la caja pasan de image [3]/[4] a image [4]/[5]", () => {
    const real = reales.videos["115"];
    const { manifest, prompt } = rebuild(real);
    expect(clipSlots(manifest).map((s) => [s.tag, s.role])).toEqual([
      ["image [1]", "apertura"], ["image [2]", "avatar"], ["image [3]", "avatar"], ["image [4]", "producto"], ["image [5]", "caja"],
      ["image [6]", "entorno"], ["image [7]", "entorno"], ["image [8]", "entorno"], ["image [9]", "entorno"],
    ]);
    expect(prompt).toContain("image [4] is the exact selected product, a lavender and white ice cream maker, and image [5] is its exact retail packaging");
    expect(prompt).toContain("the exact product of image [4]");
    // «Replace persons with the identity of image [2] and a different adult man» se quita: el hombre tiene image [3].
    expect(prompt).not.toContain("a different adult man");
    expect(prompt).toContain("Use image [3] only as the identity of person hombre_carrito");
  });

  it("vídeo 133 (canción, madre e hijo): «the teenage boy is a different adolescent» se quita; el hijo es image [3]", () => {
    const { prompt } = rebuild(reales.videos["133"]);
    expect(prompt).not.toContain("different adolescent");
    expect(prompt).toContain("Use image [2] only as the identity of person madre");
    expect(prompt).toContain("Use image [3] only as the identity of person hijo");
  });

  it("vídeo 111: su desglose se escribió con todas las variantes (image [4]…[8]); no se resuelve a ciegas, se rehace", () => {
    const { unknown } = rebuild(reales.videos["111"]);
    expect(unknown).toEqual([4, 5, 6, 7, 8]);
    expect(isPromptProblem("El prompt del clip cita image [4], que no estaba en las referencias del desglose: se rehace el desglose.")).toBe(true);
  });
});

describe("piezas", () => {
  it("expande listas y rangos a citas sueltas", () => {
    expect(expandImageLists("Images [4], [5], [6] and [8] are other variants")).toBe("Image [4], image [5], image [6] and image [8] are other variants");
    expect(expandImageLists("rebuild it from images [9]..[11]")).toBe("rebuild it from image [9], image [10] and image [11]");
    expect(expandImageLists("Image [1] is the opening and image 2 the avatar")).toBe("Image [1] is the opening and image 2 the avatar");
  });

  it("renumera por papel también dentro de una lista", () => {
    const video = videoOf(reales.videos["115"]);
    const refs: ManifestRefs = { ...refsOf(reales.videos["116"]), variant: null, people: undefined, autoAvatars: undefined };
    const from = analysisClipManifest(video, refs, MODEL);
    const to = clipManifest(video, { ...refs, people: reales.videos["115"].people as ReferencePerson[], autoAvatars: reales.videos["115"].autoAvatars as AutoPersonAvatar[] }, undefined, MODEL);
    expect(resolveClipCitations("Images [3], [4] and [5] are the exact selected product.", from, to).text).toBe("Image [4], image [5] and image [6] are the exact selected product.");
  });

  it("varias fotos del producto: una sola frase (vistas del mismo producto), nunca «todo el producto es image [4]» y «es image [5]»", () => {
    const manifest = sentManifest(["imagen_aprobada", "articulo", "articulo", "embalaje"]);
    const prompt = assembleClipPrompt("Use the source video. image [1] is the approved opening. No text overlays, no captions.", manifest);
    expect(prompt).toContain("with the exact selected product shown in image [2] and image [3] (the same product from different views)");
    expect(prompt.endsWith("No text overlays, no captions.")).toBe(true);
    expect(errors(checkClipPrompt(prompt, manifest))).toEqual([]);
  });

  it("el validador avisa de números que no existen y de adjuntos sin papel", () => {
    const manifest = sentManifest(["imagen_aprobada", "articulo"]);
    expect(errors(checkClipPrompt("image [1] is the approved opening; image [3] is the exact selected product.", manifest))).toEqual([
      "image [3] no existe: este clip lleva 2 imágenes.",
      "Falta decir para qué sirve image [2] (el producto de la variante).",
    ]);
  });

  it("un número con un papel que no es el suyo", () => {
    const manifest = sentManifest(["imagen_aprobada", "avatar", "articulo"]);
    expect(errors(checkClipPrompt("image [1] is the approved opening. image [2] is the exact selected product. image [3] gives the identity.", manifest))).toEqual(expect.arrayContaining([
      expect.stringContaining("image [2] se usa como el producto"),
      expect.stringContaining("image [3] se usa como la identidad de una persona"),
    ]));
  });
});
