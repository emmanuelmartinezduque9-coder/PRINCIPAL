import { beforeEach, describe, expect, it, vi } from "vitest";
import { PgDialect } from "drizzle-orm/pg-core";
import type { AvatarInfo } from "@/server/avatars";
const mock = vi.hoisted(() => ({ execute: vi.fn(), library: vi.fn(), find: vi.fn(), inTransaction: false }));
vi.mock("@/db/client", () => ({ getDb: () => ({ execute: mock.execute, transaction: async (fn: (tx: unknown) => unknown) => { mock.inTransaction = true; try { return await fn({ execute: mock.execute }); } finally { mock.inTransaction = false; } } }) }));
vi.mock("@/server/avatars", () => ({ activeAvatarSummaries: mock.library, classifyAvatarRequirements: async (library: unknown[]) => library, readAvatarImage: async (id: number) => ({ sha256: `hash-${id}`, data: Buffer.from(`face-${id}`), mime: "image/jpeg" }) }));
vi.mock("@/server/videos/pinterest", () => ({ findRealAvatar: mock.find }));
import { assignPeople } from "@/server/videos/avatar-assignment";

const people = ["a", "b"].map((id, i) => ({ id, gender: "mujer" as const, approxAge: 30, notes: "", opening: i === 0, appearances: [{ startS: i * 2, endS: i * 2 + 2 }] }));
const target = { group: "mujer", age: 30, source: "referencia", label: null } as const;
const context = { videoId: 1, analysisId: 2, productId: 3, userId: 4, batchId: 5 };
const portrait = (id: number) => ({ id, group: "mujer" as const, ageYears: 30, tags: ["aleman"], name: `mujer ${id}`, number: id });
beforeEach(() => {
  vi.resetAllMocks();
  mock.execute.mockResolvedValue({ rows: [] });
  mock.inTransaction = false;
  mock.library.mockImplementation(async () => { expect(mock.inTransaction).toBe(false); return [portrait(1)]; });
  mock.find.mockImplementation(async () => {
    expect(mock.inTransaction).toBe(false);
    mock.library.mockResolvedValue([portrait(1), portrait(2)]);
    return { ...portrait(2), sha256: "hash-2" } as AvatarInfo;
  });
});
describe("reserva y ampliación de biblioteca con fotos reales", () => {
  it("busca Pinterest cuando faltan personas distintas; nunca recicla la de apertura", async () => {
    expect(await assignPeople(context, people, target, ["DE"])).toEqual([{ personId: "a", avatarId: 1 }, { personId: "b", avatarId: 2 }]);
    expect(mock.find).toHaveBeenCalledWith(expect.objectContaining({ target: expect.objectContaining({ group: "mujer", age: 30 }), countries: ["DE"], excludedHashes: ["hash-1"] }));
    expect(mock.execute).toHaveBeenCalledTimes(8); // initial shortage, refreshed snapshot, locked recheck and save
  });
  it("no busca si la biblioteca tiene suficientes personas válidas", async () => {
    mock.library.mockResolvedValue([portrait(1), portrait(2)]);
    const assigned = await assignPeople(context, people, target, ["DE"]);
    expect(new Set(assigned.map((a) => a.avatarId)).size).toBe(2);
    expect(mock.find).not.toHaveBeenCalled();
  });
  it("sin retrato real válido no inventa cara ni guarda una asignación incompleta", async () => {
    mock.find.mockRejectedValue(new Error("Ningún retrato real encaja"));
    await expect(assignPeople(context, people, target, ["DE"])).rejects.toThrow("No hay ningún avatar de b en la biblioteca ni en Pinterest");
    expect(mock.find).toHaveBeenCalledTimes(4);
    const queries = mock.execute.mock.calls.map(([query]) => new PgDialect().sqlToQuery(query).sql);
    expect(queries.some((q) => q.startsWith("update video_analyses"))).toBe(false);
  });
  it("reintentar el mismo desglose reutiliza su reserva sin buscar ni consumir otros retratos", async () => {
    mock.library.mockResolvedValue([portrait(1), portrait(2)]);
    const assignments = [{ personId: "a", avatarId: 1 }, { personId: "b", avatarId: 2 }];
    mock.execute.mockResolvedValue({ rows: [{ assignments, ids: [], used_at: new Date() }] });
    expect(await assignPeople(context, people, target, ["DE"])).toEqual(assignments);
    expect(mock.find).not.toHaveBeenCalled();
    expect(mock.execute).toHaveBeenCalledTimes(6);
  });
  it("el historial del producto/lote excluye a los reservados aunque otro retrato tenga más uso global", async () => {
    const history = { rows: [{ product_id: "3", batch_id: "5", used_at: new Date(), ids: [1] }] };
    mock.execute.mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce(history)
      .mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce(history);
    mock.library.mockResolvedValue([portrait(1), portrait(2), portrait(3)]);
    expect(await assignPeople(context, people, target, ["DE"])).toEqual([{ personId: "a", avatarId: 2 }, { personId: "b", avatarId: 3 }]);
    expect(mock.find).not.toHaveBeenCalled();
  });
  it("revalida una reserva concurrente y busca fuera del bloqueo antes de guardar", async () => {
    mock.library.mockResolvedValue([portrait(1), portrait(2)]);
    const history = { rows: [{ product_id: "3", batch_id: "5", used_at: new Date(), ids: [1] }] };
    mock.execute.mockResolvedValue(history)
      .mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce({ rows: [] });
    mock.find.mockImplementation(async () => {
      expect(mock.inTransaction).toBe(false);
      mock.library.mockResolvedValue([portrait(1), portrait(2), portrait(3)]);
      return portrait(3);
    });
    expect(await assignPeople(context, people, target, ["DE"])).toEqual([
      { personId: "a", avatarId: 2 }, { personId: "b", avatarId: 3 },
    ]);
    expect(mock.find).toHaveBeenCalledWith(expect.objectContaining({ excludedHashes: ["hash-2", "hash-1"] }));
    const queries = mock.execute.mock.calls.map(([query]) => new PgDialect().sqlToQuery(query).sql);
    expect(queries.filter((q) => q.includes("pg_advisory_xact_lock"))).toHaveLength(2);
    expect(queries.some((q) => q.includes("pg_try_advisory"))).toBe(false);
    expect(queries.filter((q) => q.startsWith("update video_analyses"))).toHaveLength(1);
  });
  it("una foto duplicada de Pinterest no permite repetir persona dentro del vídeo", async () => {
    mock.find.mockResolvedValue(portrait(1));
    await expect(assignPeople(context, people, target, ["DE"])).rejects.toThrow("No hay ningún avatar de b en la biblioteca ni en Pinterest");
    expect(mock.find).toHaveBeenCalledTimes(4);
    const queries = mock.execute.mock.calls.map(([query]) => new PgDialect().sqlToQuery(query).sql);
    expect(queries.some((q) => q.startsWith("update video_analyses"))).toBe(false);
  });
  it.each(["fallo", "duplicado"])("Pinterest %s: reutiliza retratos reales reservados en otros vídeos, empezando por el menos usado", async (failure) => {
    mock.library.mockResolvedValue([portrait(1), portrait(2), portrait(3)]);
    mock.execute.mockResolvedValue({ rows: [{ product_id: 3, batch_id: 5, used_at: new Date(), ids: [1, 2, 3] },
      { product_id: 3, batch_id: 5, used_at: new Date(), ids: [1, 2] },
      { product_id: 3, batch_id: 5, used_at: new Date(), ids: [1] }] });
    if (failure === "fallo") mock.find.mockRejectedValue(new Error("Ningún retrato real encaja"));
    else mock.find.mockResolvedValue(portrait(1));
    const assigned = await assignPeople(context, people, target, ["DE"]);
    expect(assigned).toEqual([{ personId: "a", avatarId: 3 }, { personId: "b", avatarId: 2 }]);
    expect(new Set(assigned.map((a) => a.avatarId)).size).toBe(people.length);
    expect(mock.find).toHaveBeenCalledTimes(8);
    const queries = mock.execute.mock.calls.map(([query]) => new PgDialect().sqlToQuery(query).sql);
    expect(queries.filter((q) => q.startsWith("update video_analyses"))).toHaveLength(1);
  });
  it("la gente de fondo sin sexo ni edad no lleva avatar y no tumba el desglose (lote 14)", async () => {
    mock.library.mockResolvedValue([portrait(1), portrait(2)]);
    const crowd = { id: "clientes_borrosos", gender: "desconocido" as const, approxAge: null, notes: "", opening: false, appearances: [{ startS: 5, endS: 7 }] };
    const assigned = await assignPeople(context, [people[0], crowd], target, ["DE"]);
    expect(assigned).toEqual([{ personId: "a", avatarId: expect.any(Number) }]);
  });
});

it("una reserva antigua con la misma identidad en dos papeles se repara", async () => {
  mock.library.mockResolvedValue([portrait(1), portrait(2)]);
  mock.execute.mockResolvedValue({ rows: [{ assignments: [{ personId: "a", avatarId: 1 }, { personId: "b", avatarId: 1 }], ids: [], used_at: new Date() }] });
  const result = await assignPeople(context, people.map((p) => ({ ...p, opening: true })), target, ["DE"]);
  expect(new Set(result.map((p) => p.avatarId)).size).toBe(2);
});

it("Pinterest falla: nunca relaja un requisito duro ni reutiliza una reserva que lo incumple", async () => {
  const constrained = people.map((p) => ({ ...p, hardRequirements: ["piel oscura"] }));
  mock.library.mockResolvedValue([portrait(1), portrait(2)]);
  mock.execute.mockResolvedValue({ rows: [{ assignments: [{ personId: "a", avatarId: 1 }, { personId: "b", avatarId: 2 }], ids: [], used_at: new Date() }] });
  mock.find.mockRejectedValue(new Error("No hay foto real que cumpla"));
  await expect(assignPeople(context, constrained, target, ["DE"])).rejects.toThrow("No hay ningún avatar");
  expect(mock.find).toHaveBeenCalledWith(expect.objectContaining({ target: expect.objectContaining({ hardRequirements: ["piel oscura"] }) }));
});

it("hija sin niñas ni Pinterest produce el error tipado; la elección expresa se respeta al rehacer", async () => {
  const { MissingPersonAvatarError } = await import("@/server/videos/avatar-assignment");
  const daughter = { ...people[0], id: "hija", approxAge: 8 };
  mock.find.mockRejectedValue(new Error("Sin resultado"));
  await expect(assignPeople(context, [daughter], null, ["DE"])).rejects.toBeInstanceOf(MissingPersonAvatarError);
  expect(mock.find).toHaveBeenCalledTimes(4);
  mock.library.mockResolvedValue([portrait(1), { ...portrait(9), group: "nina", ageYears: 8 }]);
  mock.execute.mockResolvedValue({ rows: [{ answers: [{ key: "persona:hija", answer: "bib:9" }], ids: [], used_at: new Date() }] });
  expect(await assignPeople(context, [daughter], null, ["DE"])).toEqual([{ personId: "hija", avatarId: 9 }]);
  expect(mock.find).toHaveBeenCalledTimes(4);
});

it("dos respuestas expresas no pueden reservar el mismo avatar ni en modo relajado", async () => {
  mock.execute.mockResolvedValue({ rows: [{ answers: people.map((p) => ({ key: `persona:${p.id}`, answer: "bib:1" })), ids: [], used_at: new Date() }] });
  mock.find.mockRejectedValue(new Error("Sin otra foto real"));
  await expect(assignPeople(context, people, target, ["DE"])).rejects.toThrow("No hay ningún avatar de b");
  expect(mock.find).toHaveBeenCalledTimes(4);
  const queries = mock.execute.mock.calls.map(([query]) => new PgDialect().sqlToQuery(query).sql);
  expect(queries.some((q) => q.startsWith("update video_analyses"))).toBe(false);
});

it("la respuesta del dueño manda aunque la persona vaya después en el reparto (lote 39, vídeo 215)", async () => {
  const { MissingPersonAvatarError } = await import("@/server/videos/avatar-assignment");
  const mayor = { ...people[0], id: "nina_mayor", approxAge: 9 };
  const pequena = { ...people[0], id: "nina_pequena", approxAge: 3 };
  mock.library.mockResolvedValue([portrait(1), { ...portrait(62), group: "nina", ageYears: 6 }]);
  mock.execute.mockResolvedValue({ rows: [{ answers: [{ key: "persona:nina_pequena", answer: "bib:62" }], ids: [], used_at: new Date() }] });
  mock.find.mockRejectedValue(new Error("Sin otra niña real"));
  const error = await assignPeople(context, [mayor, pequena], null, ["DE"]).catch((e) => e);
  // Se pregunta por la niña mayor, nunca otra vez por la pequeña, que ya tiene su respuesta.
  expect(error).toBeInstanceOf(MissingPersonAvatarError);
  expect((error as InstanceType<typeof MissingPersonAvatarError>).person.id).toBe("nina_mayor");
});


it("nivel 0 sin foto y nivel 1 con foto: completa el reparto sin preguntar", async () => {
  mock.find.mockRejectedValueOnce(new Error("n=0"));
  const assigned = await assignPeople(context, people, target, ["DE"]);
  expect(assigned).toEqual([{ personId: "a", avatarId: 1 }, { personId: "b", avatarId: 2 }]);
  expect(mock.find.mock.calls.map(([input]) => input.relaxationLevel)).toEqual([0, 1]);
});

it("último recurso: mismo grupo y país aunque la edad difiera y esté usado en otro vídeo", async () => {
  mock.library.mockResolvedValue([{ ...portrait(1), ageYears: 70 }, { ...portrait(2), tags: ["italiano"] }, { ...portrait(3), tags: [] }, { ...portrait(4), group: "hombre" }]);
  mock.execute.mockResolvedValue({ rows: [{ product_id: 3, batch_id: 5, used_at: new Date(), ids: [1] }] });
  mock.find.mockRejectedValue(new Error("n=0"));
  expect(await assignPeople(context, [people[0]], target, ["DE"])).toEqual([{ personId: "a", avatarId: 1 }]);
  expect(mock.find.mock.calls.map(([input]) => input.relaxationLevel)).toEqual([0, 1, 2, 3]);
});

it.each([true, false])("DE: nieto de 22 con alemanes ya usados disponibles=%s nunca usa «hombre 2»", async (available) => {
  const grandson = { ...people[0], id: "nieto", gender: "hombre" as const, approxAge: 22 };
  const untagged = { ...portrait(2), group: "hombre", name: "hombre 2", ageYears: null, tags: [] };
  const germans = [22, 28].map((ageYears, i) => ({ ...portrait(i + 10), group: "hombre", ageYears }));
  mock.library.mockResolvedValue([untagged, ...(available ? germans : []), { ...portrait(20), ageYears: 22 }]);
  mock.execute.mockResolvedValue({ rows: [{ product_id: 3, batch_id: 5, used_at: new Date(), ids: [10, 11] }] });
  mock.find.mockRejectedValue(new Error("Sin retrato real"));
  if (available) {
    expect(await assignPeople(context, [grandson], null, ["DE"])).toEqual([{ personId: "nieto", avatarId: 10 }]);
  } else {
    await expect(assignPeople(context, [grandson], null, ["DE"])).rejects.toThrow("No hay ningún avatar de nieto");
    const queries = mock.execute.mock.calls.map(([query]) => new PgDialect().sqlToQuery(query).sql);
    expect(queries.some((q) => q.startsWith("update video_analyses"))).toBe(false);
  }
  expect(mock.find.mock.calls.map(([input]) => input.relaxationLevel)).toEqual([0, 1, 2, 3]);
  expect(mock.find.mock.calls.every(([input]) => input.countries.join() === "DE" && input.target.group === "hombre" && input.target.age === 22)).toBe(true);
});

describe("personas sin cara (orden del dueño, 04/12/2026)", () => {
  it("reconoce manos, POV y de espaldas", async () => {
    const { facelessPerson } = await import("@/server/videos/avatar-assignment");
    expect(facelessPerson({ id: "manos", notes: "" })).toBe(true);
    expect(facelessPerson({ id: "nino_manos", notes: "" })).toBe(true);
    expect(facelessPerson({ id: "pov_mujer", notes: "" })).toBe(true);
    expect(facelessPerson({ id: "madre", notes: "Se la ve de espaldas en la cocina" })).toBe(true);
    expect(facelessPerson({ id: "nieto", notes: "Joven delgado, conductor" })).toBe(false);
  });
});

describe("requisitos que no son del cuerpo (lote 41, 04/12/2026)", () => {
  it("distingue rasgos físicos de acciones o ropa", async () => {
    const { bodyTrait, facelessPerson } = await import("@/server/videos/avatar-assignment");
    expect(bodyTrait("piel oscura")).toBe(true);
    expect(bodyTrait("Pelo rubio largo")).toBe(true);
    expect(bodyTrait("Sostiene siempre la máquina rosa y blanca a la izquierda del encuadre")).toBe(false);
    expect(bodyTrait("Identidad distinta de shopper y de office_girl_young")).toBe(false);
    expect(bodyTrait("Ropa deportiva técnica")).toBe(false);
    expect(facelessPerson({ id: "mujer", notes: "", hardRequirements: ["Solo manos y piernas, sin cara"] })).toBe(true);
  });
});

it("visión filtra grupo, edad y país antes de ordenar por menos usados", async () => {
  const { avatarVisionCandidates } = await import("@/server/videos/avatar-assignment");
  const library = [portrait(1), portrait(2), { ...portrait(3), ageYears: 60 }, { ...portrait(4), group: "hombre" as const }, { ...portrait(5), tags: ["italiano"] }, { ...portrait(6), ageYears: null }];
  expect(avatarVisionCandidates(library, target, ["DE"], [{ avatarId: 1, productId: 3, batchId: null, usedAt: 1 }]).map(a => a.id)).toEqual([2, 1]);
  expect(avatarVisionCandidates(library, { ...target, age: null }, ["DE"], []).map(a => a.id)).toEqual([1, 2]);
  expect(avatarVisionCandidates(library, target, ["DE"], [], true).map(a => a.id)).toEqual([1, 2, 3, 5, 6]);
});

it("visión queda acotada a tres tandas de ocho por persona incluso al reintentar", async () => {
  const { classifyPersonCandidates } = await import("@/server/videos/avatar-assignment");
  const { requirementTag } = await import("@/lib/avatar-choice");
  const library = Array.from({ length: 104 }, (_, i) => ({ ...portrait(i + 1), description: null, retired: false }));
  const classify = vi.fn(async <T extends import("@/server/avatars").AvatarSummary>(rows: T[]) => rows.map(a => ({ ...a, tags: [...a.tags, requirementTag("piel oscura", false)] })));
  const budget = { calls: 0 };
  const first = await classifyPersonCandidates(library, library, ["piel oscura"], context, budget, classify);
  await classifyPersonCandidates(first, first, ["piel oscura"], context, budget, classify);
  expect(classify.mock.calls.map(([rows]) => rows.length)).toEqual([8, 8, 8]);
  expect(budget.calls).toBe(3);
});

it("visión se detiene en cuanto una tanda cumple y reutiliza etiquetas negativas", async () => {
  const { classifyPersonCandidates } = await import("@/server/videos/avatar-assignment");
  const { requirementTag } = await import("@/lib/avatar-choice");
  const library = Array.from({ length: 24 }, (_, i) => ({ ...portrait(i + 1), description: null, retired: false, tags: i === 0 ? [requirementTag("piel oscura", false)] : [] }));
  const classify = vi.fn(async <T extends import("@/server/avatars").AvatarSummary>(rows: T[]) => rows.map(a => ({ ...a, tags: [...a.tags, requirementTag("piel oscura")] })));
  const budget = { calls: 0 };
  const first = await classifyPersonCandidates(library, library, ["piel oscura"], context, budget, classify);
  await classifyPersonCandidates(first, first, ["piel oscura"], context, budget, classify);
  expect(classify).toHaveBeenCalledOnce();
  expect(classify.mock.calls[0][0].map(a => a.id)).toEqual([2, 3, 4, 5, 6, 7, 8, 9]);
});

it("sin cara indicada solo en requisitos no exige país, edad ni cuerpo desde el primer intento", async () => {
  mock.library.mockResolvedValue([{ ...portrait(1), ageYears: 70, tags: ["italiano"] }]);
  const hands = { ...people[0], hardRequirements: ["Solo manos, sin cara", "piel oscura"] };
  expect(await assignPeople(context, [hands], target, ["DE"])).toEqual([{ personId: "a", avatarId: 1 }]);
  expect(mock.find).not.toHaveBeenCalled();
});

it("acciones y vestuario se usan en la escena y no bloquean la elección de retrato", async () => {
  const person = { ...people[0], hardRequirements: ["Sostiene siempre la máquina", "Ropa deportiva técnica"] };
  expect(await assignPeople(context, [person], target, ["DE"])).toEqual([{ personId: "a", avatarId: 1 }]);
  expect(mock.find).not.toHaveBeenCalled();
});
