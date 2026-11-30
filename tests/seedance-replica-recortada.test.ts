import { describe, expect, it } from "vitest";
import { genjutsuToSeedanceTags } from "@/server/videos/manifest";

// Lote 20, vídeo 167: la tarjeta es de Motion Transfer, pero el desglose recorta la réplica a 2,683 s (menos que el
// mínimo de 3 s) y el clip se hace con Seedance; el prompt venía escrito para Genjutsu y la comprobación de Seedance
// paraba el vídeo con «Falta decir para qué sirve @Video1».
const GENJUTSU = "Use the source video as the authority for all actions, camera movement, cuts and timing; it lasts 4.0 s. Image [1] is the approved clean opening. Image [2] is the avatar. Image [3] is the exact selected product and image [4] its exact retail packaging. A hand lifts one box from image [4] toward the lens.";

describe("réplica recortada que acaba en Seedance (vídeo 167)", () => {
  it("el prompt de Genjutsu pasa a las etiquetas de Seedance con la misma numeración", () => {
    expect(genjutsuToSeedanceTags(GENJUTSU)).toBe(
      "Use @Video1 as the authority for all actions, camera movement, cuts and timing; it lasts 4.0 s. @Image1 is the approved clean opening. @Image2 is the avatar. @Image3 is the exact selected product and @Image4 its exact retail packaging. A hand lifts one box from @Image4 toward the lens.",
    );
  });

  it("un prompt que ya está en etiquetas de Seedance se deja tal cual", () => {
    const seedance = "@Video1 defines the cuts. @Image1 is a contextual reference. @Image2 is the man.";
    expect(genjutsuToSeedanceTags(seedance)).toBe(seedance);
  });
});
