import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { beforeAll, afterAll, it, expect, vi } from "vitest";
import type { LlmGateway } from "@/llm/gateway";

import { approveCaptions, rotulosEdicion } from "@/server/videos/rotulos-edicion";
import { editTextsFor, standardCta, type EditSpec } from "@/server/videos/edits";
import { makeSampleVideo } from "./helpers/sample-video";
const entries = new Map<number, Record<string, unknown>>();
const storage = {
  async read(id: number) { return entries.get(id) ?? {}; },
  async write(id: number, entry: Record<string, unknown>) { entries.set(id, { ...entries.get(id), ...entry }); },
};

let dir: string, file: string;
beforeAll(async () => {

  dir = await fs.mkdtemp(path.join(os.tmpdir(), "rotulos-"));
  file = await makeSampleVideo(dir);
});
afterAll(() => fs.rm(dir, { recursive: true, force: true }));

const product = { id: 1, name: "EisWerk", language: "de" };
const spec = (): Pick<EditSpec, "texts" | "product" | "textOrigins"> => ({
  product, texts: { main: "Zeig das bloß nicht deiner Freundin", cta: "Propuesta" },
});
function fake(original: string[], textos: string[]) {
  const call = vi.fn().mockResolvedValueOnce({ data: { rotulos: original.map((texto_original, i) => ({
    texto_original, desde_s: 4*i, es_cta: i === 1, franja_superior: .1, franja_inferior: .3,
  })) } }).mockResolvedValueOnce({ data: { textos } });
  return { call, gateway: { call } as unknown as LlmGateway };
}

it("450 integra Navidad en alemán y conserva el resto del POV y el CTA habitual", async () => {
  const main = "POV: mein Freund hat mir das geschenkt und ich kann nicht aufhören, es zu benutzen 😋🍨💖";
  const expected = main.replace("geschenkt", "zu Weihnachten geschenkt");
  const { gateway, call } = fake([main], [expected]);
  const indications = "agrega mi novio me regaló esto en navidad, obviamente en alemán";
  const ctx = { file, dir, userId: 1, product, gateway, indications };
  const edit = await rotulosEdicion(450, ctx, storage);
  expect(call.mock.calls[0][0].content.length).toBeGreaterThan(10);
  expect(JSON.stringify(call.mock.calls[1][0].content)).toContain(indications);
  expect(JSON.stringify(call.mock.calls[1][0].content)).toContain(main);
  const ficha = spec();
  approveCaptions(ficha, edit);
  expect(ficha.texts).toEqual({ main: expected, cta: standardCta("EisWerk", "de") });
  expect(edit.cues.map(c => c.text)).toEqual([expected, ficha.texts.cta]);
  await rotulosEdicion(450, ctx, storage);
  expect(call).toHaveBeenCalledTimes(2);
  call.mockResolvedValueOnce({ data: { textos: [main] } });
  expect((await rotulosEdicion(450, { ...ctx, indications: "" }, storage)).cues[0].text).toBe(main);
  expect(call).toHaveBeenCalledTimes(3);
});

it("449 respeta literalmente el CTA aunque se sustituya a mano solo el titular", async () => {
  const main = "Hab's meiner Freundin gekauft – jetzt macht sie nonstop Eis! 😋🍨";
  const cta = 'Kommentiere "EisWerk" für den Link 🍨💖☀️🔗';
  const { gateway } = fake([main, cta], [main, cta]);
  const edit = await rotulosEdicion(449, { file, dir, product, gateway, userId: 1 }, storage);
  const ficha = spec();
  approveCaptions(ficha, edit);
  expect(ficha).toMatchObject({ texts: { main, cta }, textOrigins: { main: "edicion", cta: "edicion" } });
  ficha.textOrigins!.main = "manual";
  ficha.texts.main = "Mein Text";
  approveCaptions(ficha, edit);
  expect(edit.cues.map(c => c.text)).toEqual(["Mein Text", cta]);
});

it("451 comparte la lectura en paralelo y cambia solo la marca del CTA", async () => {
  const main = "Jeder EISLIEBHABER BRAUCHT das 😋🍨✨";
  const original = 'Kommentiere „IceBrand" für den Link 🍨';
  const cta = original.replace("IceBrand", "EisWerk");
  const { gateway, call } = fake([main, original], [main, cta]);
  const ctx = { file, dir, product, gateway, userId: 1 };
  const [edit, other] = await Promise.all([rotulosEdicion(451, ctx, storage), rotulosEdicion(451, ctx, storage)]);
  expect(call).toHaveBeenCalledTimes(2);
  expect(JSON.stringify(call.mock.calls[1][0].content)).toContain("EisWerk");
  expect(edit.cues[1]).toMatchObject({ source: original, text: cta, cta: true });
  const ficha = spec();
  ficha.texts.cta = "Mein CTA";
  ficha.textOrigins = { main: "automatico", cta: "manual" };
  approveCaptions(ficha, edit);
  expect(ficha.texts).toEqual({ main, cta: "Mein CTA" });
  expect(other.cues[1].text).toBe(cta);
});

it("los valores guardados automáticamente ceden ante la edición por separado", () => {
  const video = { note: null, editMainText: "Propuesta", editCtaText: "CTA mío", autoEditTexts: { main: "Propuesta" } };
  expect(editTextsFor(video, product, null, { main: "Original", cta: "CTA original" }))
    .toEqual({ main: "Original", cta: "CTA mío" });
});
