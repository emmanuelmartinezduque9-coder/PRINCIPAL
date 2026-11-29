import { expect, it } from "vitest";
import fs from "node:fs";
import { stageOf } from "@/server/videos/lote";
import { MAX_REGENERATIONS, SYSTEM_REJECT_PREFIX } from "@/server/videos/generations";

// Orden de Emmanuel (29/11/2026): la imagen inicial se genera una vez por intento y se le enseña SIEMPRE.
it("la comprobación automática de personas ya no existe ni se llama al terminar la imagen", () => {
  expect(fs.existsSync("src/server/videos/frame-people-check.ts")).toBe(false);
  const jobs = fs.readFileSync("src/jobs/video-jobs.ts", "utf8");
  expect(jobs).not.toMatch(/frame-people-check|checkFramePeople/);
});

it("los rechazos de personas que quedaron de antes siguen contando como rondas gastadas", () => {
  const round = { status: "done", rejectReason: `${SYSTEM_REJECT_PREFIX}personas: misma cara`, intentAt: new Date(0), finishedAt: new Date(0) };
  expect(stageOf([round], false, new Date(0))).toBe("need");
  expect(stageOf(Array.from({ length: 1 + MAX_REGENERATIONS }, () => round), false, new Date(0))).toBe("maxed");
  expect(stageOf(Array.from({ length: 1 + MAX_REGENERATIONS }, () => ({ ...round, rejectReason: `${SYSTEM_REJECT_PREFIX}paso del efecto (1)` })), false, new Date(0))).toBe("need");
});

it("cualquier número de rechazos del dueño espera su corrección, incluso en rondas manuales", () => {
  const round = { status: "done", rejectReason: "Cambiar la luz", intentAt: new Date(0), finishedAt: new Date(0) };
  for (const count of [1, 3, 30, 100]) {
    expect(stageOf(Array.from({ length: count }, () => round), false, new Date(0))).toBe("correction");
    expect(stageOf([{ ...round, ownerOverride: true }], false, new Date(0))).toBe("correction");
  }
});
