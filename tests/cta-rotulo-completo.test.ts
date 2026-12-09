import { describe, expect, it } from "vitest";
import { completedCta } from "@/server/videos/montaje-nube";

const cta = "Kommentiere „Grinch“, wenn du auch eine willst! 🤩";

describe("CTA del rótulo completo (lote 74 de MuffelGrün)", () => {
  it("completa el CTA cortado, con cualquier comilla o punto final", () => {
    expect(completedCta("Kommentiere „Grinch“", cta)).toBe(cta);
    expect(completedCta("Kommentiere \"Grinch\".", cta)).toBe(cta);
    expect(completedCta("kommentiere „Grinch“ 🤩", cta)).toBe(cta);
  });
  it("no toca otros rótulos ni el CTA ya entero", () => {
    expect(completedCta(cta, cta)).toBe(cta);
    expect(completedCta("POV: Du hasst deinen Job 😂", cta)).toBe("POV: Du hasst deinen Job 😂");
    expect(completedCta("Kommentiere „PAPA“", cta)).toBe("Kommentiere „PAPA“");
    expect(completedCta("Ko", cta)).toBe("Ko");
  });
});
