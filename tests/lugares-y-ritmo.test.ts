import { describe, expect, it } from "vitest";
import { conLugaresDeLaReferencia } from "@/server/videos/desde-cero";
import { lugaresCambiados, referenceTimeline, ritmoDeTomas, withoutMicroTakes } from "@/server/videos/tomas";

// Vídeo 567 de WimpernSchwung (19/12/2026): ocho tomas de la misma mujer en el mismo salón salieron con tres imágenes.
const cortes = [0, 2.933, 5.233, 8.033, 13.933, 16.067, 23.1, 27.133, 32.167];
const takes = cortes.slice(1).map((hastaS, i) => ({ desdeS: cortes[i], hastaS, duracionS: hastaS - cortes[i], queSeVe: "x", camara: "macro", lugar: "salon" }));
const shot = (sitio: string, more = {}) => ({ sitio, place: sitio, search: sitio, ownerEnvironment: false, imagePrompt: `img ${sitio}`, videoPrompt: "she applies it", ...more });
const sitios = ["macro-ojo", "macro-ojo", "mesa-tocador", "salon", "salon", "salon", "salon", "salon"];

describe("Una imagen por lugar físico", () => {
  it("detecta los primeros planos y el tocador inventado, y los devuelve al único lugar", () => {
    const shots = sitios.map((s) => shot(s));
    const cambiados = lugaresCambiados(shots, takes, "replica este video");
    expect(cambiados.map((c) => c.index)).toEqual([2, 3, 4, 5, 6, 7]);
    const out = conLugaresDeLaReferencia(shots as never, cambiados) as ReturnType<typeof shot>[];
    expect(new Set(out.map((s) => s.sitio)).size).toBe(1);
    expect(new Set(out.map((s) => s.place)).size).toBe(1);
    expect(out.filter((s) => s.imagePrompt)).toHaveLength(2); // la segunda la vacía normalizeScenes
    expect(out[2].videoPrompt).toContain("SAME place as shot 1");
  });
  it("respeta un lugar que el dueño pide con sus palabras, pero no una cita inventada", () => {
    const pedido = (cita: string) => lugaresCambiados([shot("salon"), shot("baño", { sitioPedido: cita })], takes.slice(0, 2), "la segunda toma en el baño");
    expect(pedido("en el baño")).toEqual([]);
    expect(pedido("en un tocador")).toHaveLength(1);
  });
  it("dos lugares de la referencia siguen siendo dos, y volver al primero no crea otro", () => {
    const t = ["coche", "tienda", "coche"].map((lugar, i) => ({ ...takes[i], lugar }));
    expect(lugaresCambiados([shot("a"), shot("b"), shot("a")], t, "replica")).toEqual([]);
    expect(lugaresCambiados([shot("a"), shot("b"), shot("c")], t, "replica")).toEqual([{ index: 2, debeSer: "a", comoToma: 0 }]);
  });
  it("adaptar solo el concepto deja los lugares a la idea, y sin lugares verificados no cambia nada", () => {
    expect(lugaresCambiados(sitios.map((s) => shot(s)), takes, "adapta el concepto")).toEqual([]);
    expect(lugaresCambiados(sitios.map((s) => shot(s)), takes.map((t) => ({ ...t, lugar: undefined })), "replica")).toEqual([]);
  });
  it("el lugar llega entero desde la verificación, también al juntar tomas mínimas", () => {
    const line = referenceTimeline(takes, 32167, cortes.map((s) => s * 1000));
    expect(line.every((t) => t.lugar === "salon")).toBe(true);
    expect(withoutMicroTakes([{ ...takes[0], hastaS: 0.2 }, { ...takes[1], desdeS: 0.2 }])[0].lugar).toBe("salon");
  });
});

describe("Ritmo de la cuenta de estilo con una referencia lenta", () => {
  const shots = takes.map((t) => ({ startS: t.desdeS, endS: t.hastaS }));
  it("la de 32 s baja a menos de 18 s con las mismas tomas", () => {
    const ms = ritmoDeTomas(shots);
    expect(ms).toHaveLength(8);
    expect(ms.reduce((a, b) => a + b, 0)).toBeLessThan(18000);
    expect(Math.max(...ms.slice(1, -1))).toBeLessThanOrEqual(2000);
  });
  it("nunca corta una frase ni alarga una toma", () => {
    const ms = ritmoDeTomas(shots.map((s, i) => (i === 5 ? { ...s, speech: "Eine Bürste für Länge und eine für ganz viel Volumen" } : s)));
    expect(ms[5]).toBeGreaterThan(3800);
    ms.forEach((v, i) => expect(v).toBeLessThanOrEqual(Math.round(takes[i].duracionS * 1000)));
  });
  it("una referencia rápida, o un ritmo pedido por el dueño, conserva sus duraciones exactas", () => {
    const fast = [{ startS: 0, endS: 3 }, { startS: 3, endS: 4.2 }, { startS: 4.2, endS: 5.4 }];
    expect(ritmoDeTomas(fast)).toEqual([3000, 1200, 1200]);
    expect(ritmoDeTomas(shots, true)[5]).toBe(7033);
  });
});
