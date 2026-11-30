import { expect, it, vi } from "vitest";
import { choiceQuestion, openClaudeQuestions, autoAnswer, isOwnerQuestion } from "@/server/videos/lote";
import type { Video } from "@/server/videos/videos";
import type { Batch } from "@/server/videos/batches";
import type { AuthUser } from "@/server/auth";
const preferences = vi.hoisted(() => ({ preferredChoice: vi.fn() }));
vi.mock("@/server/videos/aprendizaje/preferencias", () => preferences);
const video = { id: 166, productId: 1, ownerAnswers: [] } as unknown as Video;
const question = { id: "persona:hija", text: "Falta una foto real para la hija (niña de ~8 años) del Vídeo 38: elige un avatar de la biblioteca o sube una foto." };
const library = [
  { id: 1, name: "Mujer", group: "mujer" as const, ageYears: 30, number: 1, tags: [], description: null, retired: false },
  { id: 2, name: "Niña", group: "nina" as const, ageYears: 8, number: 2, tags: [], description: null, retired: false },
];
it("la pregunta de la hija ofrece biblioteca ordenada y subida existente, nunca se responde sola", async () => {
  const context = { library, variants: [], songs: [] };
  const q = choiceQuestion(video, "c1:persona:hija", question, context)!;
  expect(q.kind).toBe("persona");
  expect(q.options.map((o) => o.value)).toEqual(["bib:2", "bib:1"]);
  expect(q.href).toBe("/avatares");
  expect(isOwnerQuestion(q)).toBe(true);
  const rows = [{ video, analyses: [], frames: [], clips: [], upscales: [] }, { video: { ...video, id: 167 }, analyses: [], frames: [], clips: [], upscales: [] }];
  expect(await autoAnswer({ id: 1 } as AuthUser, { id: 19 } as Batch, rows, new Map([[166, { state: "questions", questions: [q] }], [167, { state: "ready" }]]))).toBe(false);
  expect(preferences.preferredChoice).not.toHaveBeenCalled();
  const analysis = { id: 1, result: { questions: [question] } } as Parameters<typeof openClaudeQuestions>[1];
  expect(openClaudeQuestions(video, analysis, context)).toEqual([q]);
  const uploaded = { ...library[1], id: 3, name: "Foto subida" };
  expect(openClaudeQuestions(video, analysis, { ...context, library: [...library, uploaded] })[0].options).toContainEqual(expect.objectContaining({ value: "bib:3" }));
});
