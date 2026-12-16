import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import type { LlmCall, LlmGateway, LlmResult } from "@/llm/gateway";
import type { AuthUser } from "@/server/auth";
import { uploadSong } from "@/server/songs";
import { applyEditChange, EDIT_CHANGE_INSTRUCTIONS, recordChangeCheck, saveEditChange } from "@/server/videos/cambio-montaje";
import { checkOwnerCues, expectedStart, mapFromCuts, sceneMap, type AppliedRender } from "@/server/videos/mapa-montaje";
import { createVideo, getVideoFor } from "@/server/videos/videos";
import { makeProduct, makeUser } from "./helpers/fixtures";
import { makeSampleAudio } from "./helpers/sample-audio";
import { truncateAll } from "./helpers/global-setup";

/** Lo que pidió Emmanuel en el vídeo 172 (lote 22), tal cual. */
const PEDIDO_172 =
  "quiero que la vuelvas a editar pero con la canciona navideña 2 la de last christmas y tambien que el CTA sea en los ultimos 3 clips y que le agregues el es broma lo vendemos nosotros y luego el kommentir...";

/** Los rótulos que pidió, tal como los tiene que dejar el editor con el mapa (por planos). */
const PEDIDOS = [
  { desde_s: 0, texto: "EisWerk X Action|😱🖤", cta: false, plano: null },
  { desde_s: 4, texto: "War nur ein Scherz – wir verkaufen sie selbst! 😂", cta: false, plano: -4 },
  { desde_s: 7.5, texto: "Kommentiere „EisWerk“, wenn du auch eine willst! 🍦", cta: true, plano: -3 },
];

describe("mapa del montaje y comprobación de los rótulos (vídeo 172, 30/11/2026)", () => {
  it("el mapa: planos con su inicio y su fin, y la duración", () => {
    expect(mapFromCuts([4, 7.5, 9.2, 11], 14.04)).toEqual({
      duracionS: 14.04,
      planos: [
        { n: 1, desdeS: 0, hastaS: 4 }, { n: 2, desdeS: 4, hastaS: 7.5 }, { n: 3, desdeS: 7.5, hastaS: 9.2 },
        { n: 4, desdeS: 9.2, hastaS: 11 }, { n: 5, desdeS: 11, hastaS: 14.04 },
      ],
    });
  });

  it("«los últimos 3 clips» es el antepenúltimo plano del render, aunque los cortes se muevan con otra canción", () => {
    expect(expectedStart(PEDIDOS[2], [0, 4, 7.5, 9.2, 11], 14)).toBe(7.5);
    expect(expectedStart(PEDIDOS[2], [0, 4, 7.9, 9.6, 11.3], 14)).toBe(7.9);
    expect(expectedStart({ desde_s: 6, texto: "x", cta: false }, [0, 4], 14)).toBe(6);
  });

  it("un plano que el render no tiene usa su segundo; un texto repetido se comprueba aparición por aparición", () => {
    expect(expectedStart({ desde_s: 8.5, texto: "x", cta: true, plano: -3 }, [0, 4], 14)).toBe(8.5);
    const repetido: AppliedRender = { duration_s: 10, escenas_s: [0, 5], textos: { cues: [{ start: 0, end: 5, text: "Hola" }, { start: 5, end: 10, text: "Hola" }] } };
    expect(checkOwnerCues(repetido, [{ desde_s: 0, texto: "Hola", cta: false }, { desde_s: 5, texto: "Hola", cta: false }], null)).toEqual([]);
  });

  it("el render del 172 (CTA desde el corte del cuerpo y sin el rótulo de la broma) NO se da por bueno", () => {
    const entregado: AppliedRender = {
      duration_s: 14.04,
      escenas_s: [0, 4.0, 7.5, 9.2, 11],
      textos: { cues: [{ start: 0, end: 4.0, text: "EisWerk X Action|😱🖤" }, { start: 4.0, end: 14.04, text: "Kommentiere „EisWerk“, wenn du auch eine willst! 🍦" }] },
      audio: { song_sha256: "otra" },
    };
    expect(checkOwnerCues(entregado, PEDIDOS, "last-christmas")).toEqual([
      "«War nur ein Scherz – wir verkaufen sie selbst! 😂» no aparece en el vídeo montado",
      "«Kommentiere „EisWerk“, wenn du auch eine willst! 🍦» empieza en el 4.00 s y tenía que empezar en el 7.50 s",
      "la canción que suena no es la elegida",
    ]);
  });

  it("un render como se pidió pasa la comprobación", () => {
    const bueno: AppliedRender = {
      duration_s: 14.04,
      escenas_s: [0, 4.0, 7.5, 9.2, 11],
      textos: { cues: [{ start: 0, end: 4, text: "EisWerk X Action|😱🖤" }, { start: 4, end: 7.5, text: "War nur ein Scherz – wir verkaufen sie selbst! 😂" }, { start: 7.5, end: 14.04, text: "Kommentiere „EisWerk“, wenn du auch eine willst! 🍦" }] },
      audio: { song_sha256: "last-christmas" },
    };
    expect(checkOwnerCues(bueno, PEDIDOS, "last-christmas")).toEqual([]);
  });

  it("ffmpeg encuentra los planos de un vídeo de verdad", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mapa-"));
    const file = path.join(dir, "tres-planos.mp4");
    execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "color=c=red:s=160x288:r=30:d=2", "-f", "lavfi", "-i", "color=c=blue:s=160x288:r=30:d=1.5", "-f", "lavfi", "-i", "testsrc=s=160x288:r=30:d=2",
      "-filter_complex", "[0:v][1:v][2:v]concat=n=3:v=1[v]", "-map", "[v]", "-pix_fmt", "yuv420p", file]);
    const map = await sceneMap(file, 5.5);
    expect(map?.planos.map((p) => p.desdeS)).toEqual([0, 2, 3.5]);
    fs.rmSync(dir, { recursive: true, force: true });
  });
});

describe("el editor de cambios con el mapa del montaje (vídeo 172)", () => {
  let dueno: AuthUser;
  const calls: Array<LlmCall<unknown>> = [];
  let answer: Record<string, unknown> = {};
  const gateway: LlmGateway = {
    async call<T>(request: LlmCall<T>): Promise<LlmResult<T>> {
      calls.push(request as LlmCall<unknown>);
      return { text: "", data: answer as T, model: "prueba", usage: {} as never, costMicros: 0, spendEntryId: 0, ruleVersions: {}, webSources: [] };
    },
  };
  beforeEach(async () => {
    await truncateAll();
    calls.length = 0;
    dueno = await makeUser("dueno");
  });

  it("recibe el mapa real, coloca la broma y el CTA por planos y lo guarda con tiempos del vídeo montado", async () => {
    const product = await makeProduct(dueno, { name: "EisWerk" });
    const video = await createVideo(dueno, product.id);
    answer = {
      rotulos: PEDIDOS, texto_principal: "EISWERK × ACTION 😱🍦", cta: "Kommentiere „EisWerk“, wenn du auch eine willst! 🍦",
      cambia_cancion: false, cancion_id: null, doblar: "igual", voz: null, no_aplicable: null,
      resumen: "Añado la broma justo antes del CTA y el CTA en los últimos 3 planos.",
    };
    const changed = await applyEditChange({
      videoId: video.id, runId: 1, userId: dueno.id, productId: product.id, product: { name: "EisWerk", language: "de" },
      instruction: PEDIDO_172, cues: [{ startS: 0, source: "", text: "EisWerk X Action|😱🖤", es: "", cta: false }], texts: { main: "EISWERK × ACTION 😱🍦", cta: "Kommentiere" },
      song: null, dub: false, map: mapFromCuts([4, 7.5, 9.2, 11], 14.04), gateway,
    });
    const sent = (calls[0].content as Array<{ text?: string }>).map((c) => c.text ?? "").join("\n");
    expect(sent).toContain("Mapa del montaje actual (lo que se ve): dura 14.04 s y tiene 5 plano(s)");
    expect(sent).toContain("plano 3 (o -3): 7.5–9.2 s");
    expect(sent).toContain("tiempos de la referencia (pásalos al vídeo montado)");
    expect(EDIT_CHANGE_INSTRUCTIONS).toContain("«En los últimos 3 clips» → plano −3");
    expect(changed.cuesInOutput).toBe(true);
    expect(changed.cues.map((c) => [c.text.slice(0, 12), c.plano])).toEqual([["EisWerk X Ac", null], ["War nur ein ", -4], ["Kommentiere ", -3]]);

    await saveEditChange(video.id, { pendiente: { texto: PEDIDO_172, por: dueno.id, reportId: null, at: "x" }, rotulos: null, cambios: [] }, changed, false, new Date("2026-11-30T10:40:00Z"));
    const saved = (await getVideoFor(dueno, video.id)).editOverride!;
    expect(saved.rotulosEnSalida).toBe(true);
    expect(saved.rotulos?.map((r) => r.plano ?? null)).toEqual([null, -4, -3]);
    await recordChangeCheck(video.id, "Comprobado en el vídeo montado: …");
    expect((await getVideoFor(dueno, video.id)).editOverride?.cambios.at(-1)?.comprobacion).toBe("Comprobado en el vídeo montado: …");
  });

  it("el revisor automático nunca cambia la canción ni el audio que eligió, ni deja el CTA solo en el último plano (vídeo 517)", async () => {
    const product = await makeProduct(dueno, { name: "EisWerk" });
    const video = await createVideo(dueno, product.id);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cancion-"));
    const { song: cancion } = await uploadSong(dueno, fs.readFileSync(await makeSampleAudio(dir, "mp3", { seconds: 8 })), { title: "Can Can", dropMs: 2000 });
    fs.rmSync(dir, { recursive: true, force: true });
    answer = {
      rotulos: [
        { desde_s: 0, texto: "Ich teste die virale Mini-Eismaschine 🍦😳", cta: false, plano: 1 },
        { desde_s: 8.5, texto: "Kommentiere „EisWerk“, wenn du auch eine willst! 🍦", cta: true, plano: -1 },
      ],
      texto_principal: "Ich teste die virale Mini-Eismaschine 🍦😳", cta: "Kommentiere „EisWerk“, wenn du auch eine willst! 🍦",
      cambia_cancion: true, cancion_id: cancion.id, cta_posicion_pedida: true, doblar: "igual", voz: null, no_aplicable: null, resumen: "Cambio el audio original por «Can Can».",
    };
    const input = {
      videoId: video.id, runId: 1, userId: dueno.id, productId: product.id, product: { name: "EisWerk", language: "de" },
      instruction: "Quitar el fragmento en inglés o sustituir la pista por música sin letra", cues: [], texts: { main: "Ich teste", cta: "Kommentiere" },
      song: null, dub: false, map: mapFromCuts([2.13, 6.04, 8.5], 10.04), gateway,
    };
    const auto = await applyEditChange({ ...input, automatic: true });
    expect(auto.songId).toBeUndefined();
    expect(auto.cues.map((c) => [c.cta, c.plano, c.startS])).toEqual([[false, 1, 0], [true, -2, 6.04]]);
    expect((calls[0].content as Array<{ text?: string }>).map((c) => c.text ?? "").join("\n")).toContain("La música es la que eligió él y NO se cambia");
    // El mismo cambio pedido por él sí cambia la canción y respeta dónde quiere el CTA.
    const his = await applyEditChange(input);
    expect(his.songId).toBe(cancion.id);
    expect(his.cues.at(-1)?.plano).toBe(-1);
  });
});
