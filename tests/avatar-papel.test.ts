import { describe, expect, it } from "vitest";
import { clashingGear, gearOf, pickAvatar, type ChoosableAvatar } from "@/lib/avatar-choice";
import { personRole } from "@/server/videos/avatar-assignment";
import { ROLE_CLOTHES, personSentence } from "@/server/videos/manifest";
import { WAN_NEW_LOOK } from "@/server/videos/clip";

// MuffelGrün, vídeo 7 del lote 53 (07/12/2026): recepcionistas de oficina con casco y maillot de ciclismo.
const ciclista: ChoosableAvatar = { id: 86, name: "Pinterest f9d0", group: "mujer", number: null, ageYears: 30, tags: ["aleman", "de", "pinterest"],
  description: "Selfie real de una mujer. Lleva casco blanco de bicicleta de montaña, maillot de ciclismo coral y guantes de ciclismo." };
const oficina: ChoosableAvatar = { id: 23, name: "Pinterest 8e2a", group: "mujer", number: null, ageYears: 32, tags: ["aleman", "de", "pinterest"],
  description: "Selfie vertical de una mujer con jersey gris y pendientes de perla, en casa." };
const recepcionista = { id: "companera_joven_mostrador", notes: "Mujer joven detrás del mostrador de recepción de una oficina", style: "look casual de oficina", wardrobe: ["jersey de punto liso neutro"] };

describe("el avatar tiene sentido con su papel", () => {
  it("detecta el equipo de ciclismo de la foto", () => {
    expect(gearOf(ciclista.description!)).toEqual(["ciclismo"]);
    expect(clashingGear(ciclista, personRole(recepcionista))).toEqual(["ciclismo"]);
    expect(clashingGear(oficina, personRole(recepcionista))).toEqual([]);
  });

  it("una ciclista sí vale si el papel es de ciclista", () => {
    expect(clashingGear(ciclista, "mujer que monta en bici por la ciudad con maillot de ciclismo")).toEqual([]);
  });

  it("para una oficinista nunca elige la foto con casco, aunque sea la menos usada", () => {
    const target = { group: "mujer" as const, age: 30, source: "referencia" as const, label: null, role: personRole(recepcionista) };
    expect(pickAvatar(target, [ciclista, oficina], ["DE"], { usage: [{ avatarId: 23, productId: 65, batchId: null, usedAt: Date.now() }] })?.id).toBe(23);
    expect(pickAvatar(target, [ciclista], ["DE"])).toBeNull();
  });

  it("los prompts visten a cada persona según su papel, nunca con el equipo de la foto", () => {
    expect(personSentence({ ...recepcionista, gender: "mujer", approxAge: 30, opening: true, appearances: [] } as never, "image [3]")).toContain(ROLE_CLOTHES);
    expect(WAN_NEW_LOOK).toMatch(/dressed for their role and place/);
    expect(WAN_NEW_LOOK).not.toMatch(/exactly as in their image/);
  });
});
