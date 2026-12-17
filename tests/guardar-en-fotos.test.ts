import { describe, expect, it } from "vitest";
import { isMobileDevice } from "@/components/videos/save-to-photos";

describe("Guardar en Fotos solo en el móvil", () => {
  it("el Mac (Brave/Chrome/Safari) descarga normal, aunque diga que comparte archivos", () => {
    expect(isMobileDevice("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36", 0)).toBe(false);
  });
  it("iPhone, iPad (aunque se presente como Mac) y Android usan la hoja de compartir", () => {
    expect(isMobileDevice("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)", 5)).toBe(true);
    expect(isMobileDevice("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15", 5)).toBe(true);
    expect(isMobileDevice("Mozilla/5.0 (Linux; Android 14; Pixel 8)", 5)).toBe(true);
  });
});
