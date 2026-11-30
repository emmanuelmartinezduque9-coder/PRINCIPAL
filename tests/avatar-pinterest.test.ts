import { beforeEach, describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import type { LlmGateway } from "@/llm/gateway";
import type { PinCandidate } from "@/server/pinterest-searches";
const mock = vi.hoisted(() => ({ store: vi.fn() }));
vi.mock("@/server/avatars", () => ({ storeRealAvatar: mock.store }));
vi.mock("@/server/media/ffmpeg", () => ({ makeThumbnail: async (b: Buffer) => b }));
import { findRealAvatar } from "@/server/videos/pinterest";
const photo = Buffer.from("real Pinterest photograph");
const candidate: PinCandidate = { pinId: "real-pin", imageUrl: "https://i.pinimg.com/originals/portrait.jpg", thumbUrl: "https://i.pinimg.com/474x/portrait.jpg", mediumUrl: null, width: 1200, height: 1800, title: "selfie" };
const input = { target: { group: "mujer", age: 25, source: "referencia", label: null } as const, countries: ["DE"], userId: 1, productId: 2, key: "avatar:1:a" };
beforeEach(() => { vi.resetAllMocks(); mock.store.mockResolvedValue({ avatar: { id: 90 } }); });
describe("Pinterest: solo fotos reales elegidas con visión", () => {
  it("busca sexo/edad/mercado, descarta horizontal y guarda edad, grupo, etiquetas y procedencia", async () => {
    const search = vi.fn().mockResolvedValue({ status: "ready", candidates: [{ ...candidate, width: 1800, height: 1200 }, candidate] });
    const call = vi.fn().mockResolvedValue({ data: { n: 1, age: 26, description: "Pelo castaño, luz cotidiana" } });
    const fetchImage = vi.fn().mockResolvedValue(photo);
    expect(await findRealAvatar(input, { search, fetchImage, gateway: { call } as unknown as LlmGateway })).toEqual({ id: 90 });
    expect(search.mock.calls[0][0]).toContain("deutsche German Frau woman 25 selfie iphone");
    expect(fetchImage).toHaveBeenCalledTimes(1);
    expect(call.mock.calls.at(-1)![0].instructions).toContain("Rechaza IA");
    expect(mock.store).toHaveBeenCalledWith(1, photo, expect.objectContaining({ group: "mujer", ageYears: 26, tags: expect.arrayContaining(["aleman", "de", "foto_real"]), description: expect.stringContaining(candidate.imageUrl) }));
  });
  it("si visión rechaza todas, no guarda ni genera una cara", async () => {
    const call = vi.fn().mockResolvedValue({ data: { n: 0, age: 25, description: "IA" } });
    await expect(findRealAvatar(input, { search: vi.fn().mockResolvedValue({ status: "ready", candidates: [candidate] }), fetchImage: async () => photo, gateway: { call } as unknown as LlmGateway })).rejects.toThrow("Ningún retrato real");
    expect(mock.store).not.toHaveBeenCalled();
  });
  it("excluye la foto de una persona ya usada por su huella antes de elegir", async () => {
    await expect(findRealAvatar({ ...input, excludedHashes: [createHash("sha256").update(photo).digest("hex")] }, { search: vi.fn().mockResolvedValue({ status: "ready", candidates: [candidate] }), fetchImage: async () => photo })).rejects.toThrow("no se inventan caras");
    expect(mock.store).not.toHaveBeenCalled();
  });
});

it("lleva estilo de público y referencia a Pinterest, visión y etiquetas guardadas", async () => {
  const style = "sportlicher Radfahrer Rennradtrikot; atlético, maillot de ciclismo";
  const search = vi.fn().mockResolvedValue({ status: "ready", candidates: [candidate] });
  const call = vi.fn().mockResolvedValue({ data: { n: 1, age: 26, description: "Ciclista con maillot" } });
  await findRealAvatar({ ...input, target: { ...input.target, style } }, { search, fetchImage: async () => photo, gateway: { call } as unknown as LlmGateway });
  expect(search.mock.calls[0][0]).toContain(style);
  expect(JSON.stringify(call.mock.calls.at(-1)![0].content)).toContain(style);
  expect(mock.store.mock.calls[0][2].tags).toContain("deportista");
});

it("los requisitos de la nota son obligatorios al buscar y aprobar la foto real", async () => {
  const search = vi.fn().mockResolvedValue({ status: "ready", candidates: [candidate] });
  const call = vi.fn().mockResolvedValue({ data: { n: 1, age: 25, description: "Retrato", requirementsMet: false } });
  const constrained = { ...input, target: { ...input.target, hardRequirements: ["piel oscura"] } };
  await expect(findRealAvatar(constrained, { search, fetchImage: async () => photo, gateway: { call } as unknown as LlmGateway })).rejects.toThrow("Ningún retrato real");
  expect(search.mock.calls[0][0]).toContain("piel oscura");
  expect(mock.store).not.toHaveBeenCalled();
  call.mockResolvedValue({ data: { n: 1, age: 25, description: "Piel oscura", requirementsMet: true } });
  await findRealAvatar(constrained, { search, fetchImage: async () => photo, gateway: { call } as unknown as LlmGateway });
  const { requirementTag } = await import("@/lib/avatar-choice");
  expect(mock.store.mock.calls[0][2].tags).toContain(requirementTag("piel oscura"));
});

it("consultas largas tienen 1500 tokens; el fallo queda registrado y usa la consulta de respaldo", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const search = vi.fn().mockResolvedValue({ status: "ready", candidates: [candidate] });
  const call = vi.fn().mockImplementation(async (request) => {
    if (request.stepKey.endsWith(":consultas-persona")) {
      expect(request.maxTokens).toBeGreaterThanOrEqual(1500);
      throw new Error("fallo largo de Claude");
    }
    return { data: { n: 1, age: 25, description: "Real" } };
  });
  await findRealAvatar(input, { search, fetchImage: async () => photo, gateway: { call } as unknown as LlmGateway });
  expect(log).toHaveBeenCalledWith(expect.stringContaining(`[avatares] ${input.key}:`));
  expect(log).toHaveBeenCalledWith(expect.stringContaining("fallo largo de Claude"));
  expect(search).toHaveBeenCalled();
  log.mockRestore();
});

it("consultas de persona completadas con presupuesto largo se usan antes del respaldo", async () => {
  const search = vi.fn().mockResolvedValue({ status: "ready", candidates: [candidate] });
  const call = vi.fn().mockImplementation(async (request) => {
    if (request.stepKey.endsWith(":consultas-persona")) {
      if (request.maxTokens < 1500) throw new Error("response exceeded the output token maximum");
      return { data: { queries: ["young woman phone selfie"] } };
    }
    return { data: { n: 1, age: 25, description: "Real" } };
  });
  await findRealAvatar(input, { search, fetchImage: async () => photo, gateway: { call } as unknown as LlmGateway });
  expect(search.mock.calls[0][0]).toContain("young woman phone selfie");
});
