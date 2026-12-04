import { expect, it, vi } from "vitest";
import { placeOnEdit, reuseSpeechSkip, selectedSongOverlay } from "../src/server/videos/voz-sobre-cancion";
const phrases = [{ desde_s: 0, hasta_s: 1.96, texto: "3, 2, 1." }, { desde_s: 2.28, hasta_s: 3.66, texto: "Let's see how it comes out." }];
const plan = { frames: 450, duration_s: 15, planos: [{ role: "replica", in_frame: 0, out_frame: 450, speed: 1, start_s: 0, end_s: 15 }] };
it("no reutiliza el skip guardado aunque tenga la versión actual", () => {
  expect(reuseSpeechSkip(true, 4, 4)).toBe(false);
  expect(reuseSpeechSkip(false, 4, 4)).toBe(true);
});
it("236: réplica completa coloca ambas frases 1:1", () => {
  const placed = placeOnEdit(phrases, plan, false, true);
  expect(placed.fuera).toEqual([]);
  expect(placed.tramos.map(t => [t.desde, t.hasta, t.en, t.speed])).toEqual([[0, 1.96, 0, 1], [2.28, 3.66, 2.28, 1]]);
  expect(placeOnEdit(phrases, plan).tramos).toEqual([]);
});
it("omite fuera de montaje sin fallar y publica las otras", async () => {
  const placed = placeOnEdit([...phrases, { desde_s: 20, hasta_s: 22, texto: "fuera" }], plan, false, true);
  const notes: string[] = []; const publish = vi.fn(async () => {});
  await selectedSongOverlay(placed, async () => ({ ok: true, bien: true }), publish, notes, "de");
  expect(publish).toHaveBeenCalledOnce(); expect(notes.join(" ")).toContain("se omiten");
});
it("sin voz o con error conserva canción y nota sin reintentos", async () => {
  for (const error of [false, true]) {
    const render = vi.fn(async () => { if (error) throw Error("Whisper"); return { ok: true, bien: false }; });
    const publish = vi.fn(async () => {}); const notes: string[] = [];
    await selectedSongOverlay(placeOnEdit(phrases, plan, false, true), render, publish, notes, "de");
    expect(render).toHaveBeenCalledOnce(); expect(publish).not.toHaveBeenCalled(); expect(notes.join(" ")).toContain("queda la canción");
  }
});
it("sin ninguna ventana no intenta mezclar", async () => {
  const render = vi.fn(); const notes: string[] = [];
  await selectedSongOverlay({ tramos: [], fuera: [] }, render, vi.fn(), notes, "de");
  expect(render).not.toHaveBeenCalled(); expect(notes[0]).toContain("queda la canción");
});

it("la canción elegida usa voz sola y una comprobación sin separador de música", async () => {
  const { readFile } = await import("node:fs/promises");
  const montage = await readFile("src/server/videos/montaje-nube.ts", "utf8");
  expect(montage).toContain("voiceOnly: syncedSong || autoAll, selectedSong: autoAll");
  const python = await readFile("montador/doblar.py", "utf8");
  const encima = python.slice(python.indexOf("def encima("), python.indexOf("def main("));
  expect(encima).toContain("sincronizada = sincronizada or elegida");
  expect(encima).toContain("if not sincronizada and w is not None");
  expect(encima).toContain("12.0 if elegida");
});
