import { describe, expect, it } from "vitest";
import { isMacInterruption, MAX_MAC_RETRIES } from "../src/llm/mac-retry";

describe("cortes recuperables del Mac", () => {
  it("permite dos reintentos", () => expect(MAX_MAC_RETRIES).toBe(2));
  it.each([
    "El Mac dejó de dar señales con la llamada a medias.",
    "El Mac se apagó antes de recoger la llamada.",
    "Claude Code terminó sin respuesta.",
    "Claude Code tardó más de 20 minutos y se cortó.",
    "No se pudo lanzar Claude Code: EAGAIN",
    "socket hang up", "SIGTERM",
  ])("recupera %s", (error) => expect(isMacInterruption(error)).toBe(true));
  it.each(["Claude AI usage limit reached", "Failed to authenticate", "JSON no válido", "El modelo rechazó la petición"])("no confunde un corte con %s", (error) => expect(isMacInterruption(error)).toBe(false));
});
