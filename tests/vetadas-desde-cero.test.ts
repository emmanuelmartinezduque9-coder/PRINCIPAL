import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { withoutBlacklist } from "@/server/videos/prompt-check";

// Vídeo 77 de EisWerk (08/12/2026): la toma 6 traía «shallow depth of field» y la app rehízo el desglose 20 veces en vez
// de cambiar la palabra; las tomas 6 a 10 nunca se pidieron.
describe("desde cero: palabras vetadas", () => {
  it("se cambian por su equivalente permitido", () => {
    expect(withoutBlacklist("Close-up, shallow depth of field, cinematic look.")).not.toMatch(/shallow depth of field|cinematic/i);
  });
  it("los prompts de imagen y de clip pasan por withoutBlacklist antes de comprobarse", () => {
    const src = readFileSync("src/server/videos/desde-cero.ts", "utf8");
    expect(src).toMatch(/let prompt = withoutBlacklist\(`\$\{correction\}/);
    expect(src).toMatch(/const rawPrompt = withoutBlacklist\((historia \? \[|`\$\{correction \?)/);
  });
});
