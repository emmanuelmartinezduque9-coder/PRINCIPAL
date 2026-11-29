import { expect, it } from "vitest";
import { stageOf } from "@/server/videos/lote";
import { MAX_REGENERATIONS, SYSTEM_REJECT_PREFIX } from "@/server/videos/generations";
it("rechazos de personas regeneran y se detienen al agotar las rondas existentes", () => {
  const round = { status: "done", rejectReason: `${SYSTEM_REJECT_PREFIX}personas: misma cara`, intentAt: new Date(0), finishedAt: new Date(0) };
  expect(stageOf([round], false, new Date(0))).toBe("need");
  expect(stageOf(Array.from({ length: 1 + MAX_REGENERATIONS }, () => round), false, new Date(0))).toBe("maxed");
  expect(stageOf(Array.from({ length: 1 + MAX_REGENERATIONS }, () => ({ ...round, rejectReason: `${SYSTEM_REJECT_PREFIX}paso del efecto (1)` })), false, new Date(0))).toBe("need");
});
