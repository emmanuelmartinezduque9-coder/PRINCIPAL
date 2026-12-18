import { describe, expect, it, vi } from "vitest";
import { S3Store } from "@/lib/object-store";
import { historialDe } from "@/server/videos/gastos-higgsfield";

const item = (jobId: string, at: number) => ({ jobId, model: "m", createdAt: new Date(at), prompt: null });

describe("historial de Higgsfield para poner nombre a los cobros (18/12/2026)", () => {
  it("una cuenta con mucho historial contesta con lo que hay y lo completa de fondo, sin leerlo dos veces", async () => {
    const ahora = Date.now();
    let soltar!: () => void;
    const puerta = new Promise<void>((r) => { soltar = r; });
    const history = vi.fn(async (_u: number, type: string, _n: number, cursor: unknown) => {
      if (type === "image") return { items: [item("i1", ahora - 1000)], nextCursor: null, end: true };
      if (cursor === null) return { items: [item("v1", ahora - 2000)], nextCursor: "2", end: false };
      await puerta;
      return { items: [item("v2", ahora - 5000), item("viejo", ahora - 99_000)], nextCursor: "3", end: false };
    });
    const port = { history } as never;
    const primera = await historialDe("a@b", 1, port, ahora - 10_000, 10);
    expect(primera.leyendo).toBe(true);
    expect(primera.historial.map((t) => t.jobId).sort()).toEqual(["i1", "v1"]);
    soltar();
    const segunda = await historialDe("a@b", 1, port, ahora - 10_000, 1000);
    expect(segunda.leyendo).toBe(false);
    expect(segunda.historial.map((t) => t.jobId).sort()).toEqual(["i1", "v1", "v2"]);
    expect(history).toHaveBeenCalledTimes(3);
    await historialDe("a@b", 1, port, ahora - 10_000, 1000);
    expect(history).toHaveBeenCalledTimes(3);
  });
  it("si Higgsfield falla, no se queda leyendo para siempre", async () => {
    const port = { history: vi.fn(async () => { throw new Error("caído"); }) } as never;
    expect(await historialDe("c@d", 1, port, 0, 1000)).toEqual({ historial: [], leyendo: false });
  });
});

it("leer del almacén un archivo que no existe falla al momento aunque cancelar la respuesta no termine", async () => {
  const body = { cancel: () => new Promise<void>(() => {}) };
  const store = new S3Store({ endpoint: "https://s3.test", bucket: "b", accessKeyId: "x", secretAccessKey: "y", region: "auto", pathStyle: true }, (async () => ({ ok: false, status: 404, body })) as never);
  await expect(store.download("limpio/1.json", "/dev/null")).rejects.toThrow("HTTP 404");
});
