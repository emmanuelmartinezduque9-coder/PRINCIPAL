import { describe, expect, it } from "vitest";
import { checkVideoPrompt, withoutBlacklist } from "@/server/videos/prompt-check";

// ReifenGlanz 22 y PlusterMaler 12 (05/12/2026): la plantilla de la biblioteca traía «golden hour» y «shallow depth of
// field»; el desglose se rehízo 40 veces sin quitarlas. Ahora se cambian solas antes de comprobar.
describe("palabras vetadas", () => {
  it("se sustituyen por un equivalente permitido", () => {
    const text = withoutBlacklist("A cyclist at Golden Hour on a German street, shallow depth of field, cinematic.");
    expect(text).toContain("soft natural daylight");
    expect(text).toContain("slightly soft background");
    expect(text).not.toMatch(/golden hour|shallow depth of field|cinematic/i);
  });
  it("después ya no hay error de palabra vetada", () => {
    const text = withoutBlacklist("Golden hour light, bokeh, moody street.");
    expect(checkVideoPrompt(text, []).filter((i) => i.message.includes("vetada"))).toEqual([]);
  });
  it("no toca palabras que solo contienen el término", () => {
    expect(withoutBlacklist("Editorials and moodyness")).toBe("Editorials and moodyness");
  });
});
