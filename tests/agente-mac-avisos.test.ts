import { EventEmitter } from "node:events";
import { describe, expect, it, vi } from "vitest";
import { sessionNotifier } from "../agente-mac/lib.mjs";

describe("avisos de sesión del Mac sin red", () => {
  it("avisa al arrancar, limita cada motor a dos horas y vuelve a avisar tras perder sesión", () => {
    let now = 0;
    const spawn = vi.fn(() => new EventEmitter());
    const notify = sessionNotifier(spawn, () => now);
    const missing = { bin: null, reason: "Claude Code 2 no tiene sesión" };
    notify("claude", missing);
    notify("claude", missing);
    notify("codex", { bin: null, reason: "Codex no tiene sesión de ChatGPT" });
    expect(spawn).toHaveBeenCalledTimes(2);
    expect(spawn.mock.calls[0]).toEqual(["/usr/bin/osascript", ["-e", 'display notification "Tu Mac perdió la sesión de Claude: los lotes van por la API (se paga). Abre Terminal y lanza: bash agente-mac/conectar-claude.sh" with title "PRINCIPAL"'], { stdio: "ignore" }]);
    expect(JSON.stringify(spawn.mock.calls[1])).toContain("Codex sin sesión de ChatGPT: ejecuta codex login");
    now = 2 * 60 * 60_000 - 1;
    notify("claude", missing);
    expect(spawn).toHaveBeenCalledTimes(2);
    now++;
    notify("claude", missing);
    notify("claude", { bin: "/claude" });
    notify("claude", { bin: null, auth: true });
    expect(spawn).toHaveBeenCalledTimes(3);
    now *= 2;
    notify("claude", { bin: null, auth: true });
    expect(spawn).toHaveBeenCalledTimes(4);
  });

  it("no avisa por programa ausente ni errores ajenos a la sesión y tolera osascript fallido", () => {
    const child = new EventEmitter();
    const spawn = vi.fn(() => child);
    const notify = sessionNotifier(spawn);
    notify("claude", { bin: null, reason: "No se encuentra Claude Code" });
    notify("claude", { bin: null, reason: "Claude Code no responde" });
    expect(spawn).not.toHaveBeenCalled();
    notify("claude", { bin: null, auth: true });
    expect(() => child.emit("error", new Error("sin escritorio"))).not.toThrow();
    expect(() => sessionNotifier(() => { throw new Error("sin osascript"); })("claude", { auth: true })).not.toThrow();
  });
});
