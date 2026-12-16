import { describe, expect, it } from "vitest";
import { placeType, happyWanPlaces, happyWanPromptProblems, happyWanReplicaPrompt, happyWanShots } from "@/server/videos/happy-wan-replica";

// Método de Happy Wan Prime que funcionó a mano (TaschenKniff, 10/12/2026, job 6f173ea2): prompt corto toma por toma.
describe("Happy Wan Prime en réplica: el prompt corto", () => {
  const shots = happyWanShots([1200, 2400, 3200], 5000, [
    { startS: 0, endS: 1.3, action: "paga", clip: "her hand taps the card on the terminal." },
    { startS: 1.3, endS: 2.4, action: "coge la caja", clip: "she takes the box" },
    { startS: 2.4, endS: 3.1, action: "en el coche" },
    { startS: 3.1, endS: 5, action: "abre la caja", clip: "she opens the box" },
  ]);
  const tramos = [
    { index: 0, startMs: 0, endMs: 2400, place: "luxury boutique", action: "", keepObjects: [], ownerEnvironment: false, imagePrompt: "", videoPrompt: "", shortPlaces: [] },
    { index: 1, startMs: 2400, endMs: 3200, place: "kitchen", action: "", keepObjects: ["fridge"], ownerEnvironment: false, imagePrompt: "", videoPrompt: "", shortPlaces: [{ startMs: 2400, endMs: 3200, place: "kitchen", action: "", keepObjects: ["fridge"] }] },
    { index: 2, startMs: 3200, endMs: 5000, place: "car interior", action: "", keepObjects: [], ownerEnvironment: false, imagePrompt: "", videoPrompt: "", shortPlaces: [] },
  ];
  const places = happyWanPlaces(tramos, 5000, new Map([[2, { image: 4, owner: false }]]));
  const prompt = happyWanReplicaPrompt({ durationMs: 5000, shots, places, productImages: [2], boxImages: [3], variant: true });

  it("usa los cortes medidos y la acción adaptada de cada plano", () => {
    expect(shots.map((s) => [s.startMs, s.endMs])).toEqual([[0, 1200], [1200, 2400], [2400, 3200], [3200, 5000]]);
    expect(shots[0].action).toBe("her hand taps the card on the terminal");
    expect(shots[2].action).toBe("en el coche");
  });

  it("empieza con la cabecera del método y nombra la imagen del sitio en cada toma", () => {
    expect(prompt.startsWith("Replicate Video 1 shot by shot: same four shots, same cuts (1.2 s, 2.4 s, 3.2 s), same camera angles, framing and pacing. Change only what is listed; take nothing else from Video 1's places, people or products. Every place and every person is different from Video 1")).toBe(true);
    expect(prompt).toContain("Product: Image 2 is the exact chosen variant of the product");
    expect(prompt).toContain("Image 3 is its exact box.");
    expect(prompt).toContain("the product, box and colours of Video 1 never appear");
    expect(prompt).toContain("Shot 1 (0-1.2 s): starts exactly on Image 1, in the luxury boutique of Image 1:");
    expect(prompt).toContain("Shot 2 (1.2-2.4 s): same luxury boutique of Image 1: she takes the box; every box is the one of Image 3.");
    // Tras la prueba real (copia del vídeo 370): sin nombrar la imagen, volvía la caja de la referencia en el coche.;
    // La toma corta sin foto (el coche de la copia del vídeo 370 salió idéntico): mismo tipo de sitio, acción y encuadre,
    // con otro diseño localizado al país; nunca la copia de la referencia.
    expect(prompt).toContain("Shot 3 (2.4-3.2 s): a different kitchen from the one in Video 1 (same type of place, same action and framing, but a new design localized to the target country: another model, layout, materials, colours and light; never the identical place of Video 1 nor another shot's setting). It keeps only the fridge the action needs, redesigned too. There: en el coche.");
    expect(prompt).toContain("Shot 4 (3.2-5 s): the car interior of Image 4: she opens the box; every box is the one of Image 3.");
    expect(prompt).toContain("Image 4 is the new car interior: use its room, furniture, walls, light and everything inside it as the background");
    expect(happyWanPromptProblems(prompt, 4)).toEqual([]);
  });

  it("del sitio solo va su tipo, nunca la descripción del de la referencia", () => {
    expect(placeType("Parked car interior in Germany, black leather passenger seat")).toBe("Parked car interior in Germany");
    expect(placeType("Cosy German bedroom with warm fairy lights and a quilted satin bedspread")).toBe("Cosy German bedroom");
    expect(placeType("kitchen")).toBe("kitchen");
  });

  it("antes de gastar: una imagen sin papel, una de más o una dirección paran", () => {
    expect(happyWanPromptProblems(prompt, 5)).toEqual(["Falta decir para qué sirve Image 5."]);
    expect(happyWanPromptProblems(`${prompt} Image 9 too.`, 4).join(" ")).toContain("Image 9 no existe");
    expect(happyWanPromptProblems(`${prompt} https://x.test/a.jpg`, 4).join(" ")).toContain("dirección");
  });

  it("sin cortes medidos, los planos del desglose; sin sitios, todo es el sitio de Image 1", () => {
    const own = happyWanShots([], 4000, [{ startS: 0, endS: 2, action: "a" }, { startS: 2, endS: 4, action: "b" }]);
    expect(own.map((s) => s.startMs)).toEqual([0, 2000]);
    const single = happyWanReplicaPrompt({ durationMs: 4000, shots: own, places: happyWanPlaces(null, 4000, new Map()), productImages: [2], boxImages: [], variant: false });
    expect(single).toContain("same two shots, same cuts (2 s)");
    expect(single).toContain("Shot 1 (0-2 s): starts exactly on Image 1: a.");
    expect(single).not.toContain("box");
  });
});
