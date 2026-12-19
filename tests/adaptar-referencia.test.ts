import { describe, expect, it, vi } from "vitest";
import { HAPPY_WAN, resolveVideoClipModel } from "@/lib/clip-models";
import { checkKindInput } from "@/server/videos/brief";
import { hearsReference } from "@/server/videos/habla-referencia";
import { buildVoiceTrack } from "@/server/videos/voces-desde-cero";
import { agruparGancho, marca, rangoGancho, revisarAdaptacion, tiemposRevision, referenciaGancho } from "@/server/videos/adaptar-control";

const kind = "adaptar_referencia";
const cortes = [0, 1.7, 3.7, 4.3, 5.07];
const tramos = ["rodillos", "tijeras", "abrir", "enseñar"].map((quePasa, i) => ({ desde: cortes[i], hasta: cortes[i + 1], quePasa }));
const gancho = {
  papel: "gancho" as const, tramos, revisionFps: 6, fotogramaInicio: 0.17,
  startS: 0, endS: 5.07, action: "Abre el regalo", speech: "Danke!", generateAudio: true,
  videoPrompt: tramos.map(t => marca(t) + t.quePasa).join(" ") + " Danke!",
};
const cuerpo = {
  papel: "cuerpo" as const, fuenteCuerpo: "body_recipe" as const, startS: 5.07, endS: 7,
  action: "Echa los ingredientes", videoPrompt: "Pour cream.", speech: "",
};

describe("Adaptar referencia", () => {
  it("conserva los rodillos de la niña antes de las tijeras", () => {
    expect(revisarAdaptacion([gancho, cuerpo])).toEqual([]);
    expect(revisarAdaptacion([{ ...gancho, tramos: tramos.slice(1) }, cuerpo]).join()).toContain("desde 0");
    expect(revisarAdaptacion([{ ...gancho, tramos: tramos.slice(0, 3) }, cuerpo])).not.toEqual([]);
  });
  it.each([{ revisionFps: 2 }, { fotogramaInicio: 0.31 }, { generateAudio: false }, { speech: "Hallo!" },
    { videoPrompt: gancho.videoPrompt.replace("1.7-3.7", "") }, { videoPrompt: gancho.videoPrompt + " No speech" }])("bloquea %o", cambio => {
    expect(revisarAdaptacion([{ ...gancho, ...cambio }, cuerpo]).length).toBeGreaterThan(0);
  });
  it("exige cuerpo con fuente y acción", () => {
    expect(revisarAdaptacion([gancho])).not.toEqual([]);
    expect(revisarAdaptacion([gancho, { ...cuerpo, fuenteCuerpo: undefined, action: "" }])).toHaveLength(2);
  });
  it("adjunta video_references desde cero, salvo la cuenta atrás con manta", async () => {
    expect(rangoGancho(gancho)).toEqual({ startMs: 0, endMs: 5070 });
    const recortar = vi.fn(async () => "tramo");
    expect(await referenciaGancho(gancho, recortar)).toEqual({ role: "video_references", value: "tramo" });
    expect(recortar).toHaveBeenCalledWith({ startMs: 0, endMs: 5070 });
    expect(await referenciaGancho({ ...gancho, cuentaAtrasConManta: true }, recortar)).toBeNull();
    expect(recortar).toHaveBeenCalledTimes(1);
    expect(rangoGancho({ ...gancho, cuentaAtrasConManta: true })).toBeNull();
    expect(rangoGancho(cuerpo)).toBeNull();
  });
  it("agrupa los cortes del gancho y conserva el cuerpo", () => {
    const tomas = [...tramos, { desde: 5.07, hasta: 7, quePasa: "cuerpo" }].map(t => ({
      desdeS: t.desde, hastaS: t.hasta, duracionS: t.hasta - t.desde, queSeVe: t.quePasa, camara: "móvil",
    }));
    expect(agruparGancho(tomas, 5.07).map(t => t.hastaS)).toEqual([5.07, 7]);
    expect(tiemposRevision(7000)).toHaveLength(38);
  });
  it("acepta la idea vacía y usa Muse Video 2.0", () => {
    expect(checkKindInput({ kind, adaptation: "" })).toEqual({ kind, adaptation: null });
    expect(resolveVideoClipModel({ kind })).toBe("muse_video_2_0");
  });
  it("transcribe aunque haya plan y nunca genera pista de ElevenLabs", async () => {
    expect(hearsReference({ kind, model: HAPPY_WAN, hasConcept: false, planHasDialogue: true, hasReference: true })).toBe(true);
    const doblar = vi.fn();
    const track = await buildVoiceTrack({ kind, parts: [{ speech: { text: "Danke!", gender: "mujer" }, durationMs: 900, offsetMs: 0, file: "voz" }],
      totalMs: 900, language: "de", dir: "", userId: 1, notes: [], doblar });
    expect(track).toBeNull();
    expect(doblar).not.toHaveBeenCalled();
  });
});

describe("una imagen por sitio (lote 174)", () => {
  it("las tomas del mismo sofá comparten escena aunque su descripción cambie", async () => {
    const { escenasPorSitio } = await import("@/server/videos/adaptar-control");
    const tomas = escenasPorSitio([
      { sitio: "regalo-alfombra", place: "Salón con alfombra crema" },
      { sitio: "cocina-congelador", place: "Cocina con congelador" },
      { sitio: "salon-sofa", place: "Salón de noche en el sofá" },
      { sitio: "salon-sofa", place: "El mismo sofá navideño" },
      { sitio: "salon-sofa", place: "El mismo sofá, ahora con más salón a la vista" },
    ] as Array<{ sitio: string; place: string; sceneIndex?: number }>);
    expect(tomas.map(t => t.sceneIndex)).toEqual([0, 1, 2, 2, 2]);
  });
});
