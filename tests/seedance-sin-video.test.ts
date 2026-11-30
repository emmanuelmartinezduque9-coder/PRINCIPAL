import { describe, expect, it } from "vitest";
import { withoutVideoReference } from "@/server/videos/clip";

describe("Seedance sin el vídeo de referencia tras un bloqueo (vídeo 34, 30/11/2026)", () => {
  it("quita las frases que citan @Video1 y deja el resto intacto", () => {
    const prompt = "[Referencias]\n@Video1 defines only the order of the shots, the rhythm of the cuts. Do not use its people.\n@Image1 is the opening. @Image2 is the avatar.\n\n[Planos]\nShot 1, 0.0-2.7 s: as in @Video1, he smiles. She takes the box.";
    const out = withoutVideoReference(prompt);
    expect(out).not.toContain("@Video1");
    expect(out).toContain("@Image1 is the opening.");
    expect(out).toContain("@Image2 is the avatar.");
    expect(out).toContain("She takes the box.");
    expect(out.startsWith("There is no reference video")).toBe(true);
  });
});
