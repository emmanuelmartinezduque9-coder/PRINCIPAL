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

import { replicaLimitMs, resolveClipModel } from "@/lib/clip-models";

describe("réplica más corta que el mínimo de Genjutsu: se alarga y se mantiene su modelo (vídeo 167)", () => {
  const video167 = { clipModel: "hf_mult_motion_control", cutsMs: [2683], segmentDurationMs: 4000 };

  it("el gancho de 2,683 s se alarga a 3,1 s (no hay corte cerca) y sigue con Motion Transfer", () => {
    const ms = replicaLimitMs(2.683, video167);
    expect(ms).toBe(3100);
    expect(resolveClipModel(video167.clipModel, ms)).toBe("hf_mult_motion_control");
  });

  it("si hay un corte de la referencia en el segundo siguiente al mínimo, acaba en ese corte", () => {
    expect(replicaLimitMs(2.683, { ...video167, cutsMs: [2683, 3400], segmentDurationMs: 8000 })).toBe(3400);
  });

  it("nunca pasa del tramo, Seedance no se alarga y sin límite no hay recorte", () => {
    expect(replicaLimitMs(1.5, { ...video167, segmentDurationMs: 2500 })).toBe(1500);
    expect(replicaLimitMs(2.683, { ...video167, clipModel: "seedance_2_5" })).toBe(2683);
    expect(replicaLimitMs(null, video167)).toBeNull();
    expect(replicaLimitMs(3.5, video167)).toBe(3500);
  });
});
