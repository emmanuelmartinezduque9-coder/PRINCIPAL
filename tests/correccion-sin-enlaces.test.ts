import { describe, expect, it } from "vitest";
import { checkVideoPrompt, withoutAddresses } from "@/server/videos/prompt-check";
import { correctionsPrompt } from "@/server/videos/pinterest";

// Vídeo 75 del lote 62 (08/12/2026): la corrección empezaba con el enlace del reel y el clip nunca se enviaba.
const REAL = "https://www.instagram.com/reels/DgmBoEGqQno/\n\n\nquiero que vuelvas a generar el gancho pero usando gentjutsu motion transfer";

describe("correcciones del dueño con enlaces", () => {
  it("quita enlaces e identificadores y conserva lo que pide", () => {
    expect(withoutAddresses(REAL)).toBe("quiero que vuelvas a generar el gancho pero usando gentjutsu motion transfer");
    expect(withoutAddresses("mira www.tiktok.com/@x/video/1 y 0d23d17d-09ce-4ea5-b470-918ef23779d6 ya")).toBe("mira y ya");
  });

  it("el párrafo de correcciones ya no tumba el control del prompt", () => {
    const prompt = correctionsPrompt([REAL], "clip");
    expect(prompt).not.toMatch(/https?:\/\//);
    expect(checkVideoPrompt(prompt, []).some(issue => issue.message.startsWith("No pongas direcciones"))).toBe(false);
  });

  it("una corrección que solo era un enlace no deja párrafo vacío", () => {
    expect(correctionsPrompt(["https://www.instagram.com/reels/abc/"], "image")).toBe("");
  });
});
