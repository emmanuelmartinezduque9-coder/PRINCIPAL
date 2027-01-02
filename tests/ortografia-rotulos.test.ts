import { describe, expect, it, vi } from "vitest";
import { LlmCapReachedError, type LlmGateway } from "@/llm/gateway";
import { correctSpelling, mustWaitForClaude, spellingProblem } from "@/server/videos/ortografia-rotulos";

const product = { id: 1, name: "RautenLicht", language: "de", countries: ["DE"] };
const ctx = (call: ReturnType<typeof vi.fn>) => ({ product, userId: 1, stepKey: "t", dictado: "pon el texto Say das Keinem Bayern Múnich fan", referencia: ["Zeig das keinem Deutschland-Fan… 🥹"], gateway: { call } as unknown as LlmGateway });

describe("los rótulos dictados por voz se escriben bien", () => {
  it("corrige lo dictado, repite la corrección en los textos iguales y manda la referencia", async () => {
    const call = vi.fn().mockResolvedValue({ data: { textos: ["Zeig das keinem Bayern-München-Fan… 💡❤️🤍", "Kommentiere „RautenLicht“ für den Link ❤️"] } });
    const bad = "Say das Keinem Bayern Múnich fan… 💡❤️🤍";
    expect(await correctSpelling([bad, "Kommentiere „RautenLicht“ für den Link ❤️", bad], ctx(call))).toEqual(["Zeig das keinem Bayern-München-Fan… 💡❤️🤍", "Kommentiere „RautenLicht“ für den Link ❤️", "Zeig das keinem Bayern-München-Fan… 💡❤️🤍"]);
    expect(JSON.stringify(call.mock.calls[0][0].content)).toContain("Zeig das keinem Deutschland-Fan");
  });

  it("no deja cambiar emojis, cifras, saltos ni la palabra que se comenta", async () => {
    expect(spellingProblem(["Hallo ❤️🤍"], ["Hallo ❤️"])).toMatch(/emojis/);
    expect(spellingProblem(["Nur 12 €"], ["Nur 13 €"])).toMatch(/cifras/);
    expect(spellingProblem(["a|b"], ["a b"])).toMatch(/saltos/);
    expect(spellingProblem(["Kommentiere „LICHT“"], ["Kommentiere „Licht“"])).toMatch(/comentar/);
    const call = vi.fn().mockResolvedValue({ data: { textos: ["Hallo"] } });
    await expect(correctSpelling(["Halo ❤️"], ctx(call))).rejects.toThrow(/emojis/);
    expect(call).toHaveBeenCalledTimes(2);
  });

  it("sin Claude espera solo si la tarjeta dicta un texto", () => {
    const cap = new LlmCapReachedError("saldo", "x");
    expect(mustWaitForClaude(cap, "adapta el texto para que diga hola")).toBe(true);
    expect(mustWaitForClaude(cap, "cambia el fondo")).toBe(false);
    expect(mustWaitForClaude(new Error("roto"), "adapta el texto")).toBe(false);
  });
});
