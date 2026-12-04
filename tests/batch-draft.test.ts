import fs from "node:fs";
import type { Catalog } from "@/server/concept-library/catalog";
import { describe, expect, it } from "vitest";
import { adaptationSummary, inferredAdaptationOperation } from "@/lib/adaptation-summary";
import { effectiveEditReference, emptyDraft, hasContent, newGroup, parseDraft, serializeDraft, type Draft, type Row } from "@/components/batches/draft";

const row = (over: Partial<Row>): Row => ({
  key: "fila-1",
  source: { type: "link", url: "https://www.instagram.com/reel/abc/" },
  avatar: null,
  variant: null,
  kind: "replicar",
  adaptation: "",
  hookSeconds: 4,
  bodies: [],
  note: "",
  editReference: "",
  song: null,
  clipModel: "hf_mult_motion_control",
  open: false,
  error: null,
  ...over,
});

/** Lo que haría `localStorage`: texto JSON de ida y vuelta. */
const roundTrip = (draft: Draft) => parseDraft(JSON.parse(JSON.stringify(serializeDraft(draft))));

describe("borrador de «Nuevo lote»", () => {
  it("un borrador vacío no se guarda ni cuenta como borrador", () => {
    expect(hasContent(emptyDraft())).toBe(false);
    expect(roundTrip(emptyDraft())).toBeNull();
  });

  it("guarda nombre, «Desglosar al subir», grupos y tarjetas tal cual", () => {
    const song = { id: 7, title: "Drop", number: 3, sections: [], durationMs: 1000, dropMs: 200, startMs: 0, mime: "audio/mpeg", size: 10, sha256: "x", createdAt: "2026-11-22T00:00:00.000Z" };
    const draft: Draft = {
      name: "Pedido 55",
      autoAnalyze: false,
      batchId: null,
      groups: [
        {
          ...newGroup(12),
          notes: "Más luz",
          kind: "solo_gancho",
          hookSeconds: 6,
          variant: 5,
          editReference: "https://www.instagram.com/reel/GRUPO/",
          rows: [
            row({ key: "a", kind: "solo_gancho", hookSeconds: 6, bodies: [3, 4], note: "Más corto", avatar: 9, song, open: true, editReference: "https://www.tiktok.com/@a/video/1" }),
            row({ key: "b", kind: "adaptacion_concepto", adaptation: "Para perros", avatar: "nadie" }),
          ],
        },
      ],
    };
    expect(roundTrip(draft)).toEqual(draft);
  });

  it("los archivos no se guardan: vuelven como tarjetas por volver a arrastrar, con su nombre y tamaño", () => {
    const file = new File([new Uint8Array(2048)], "ref.mp4", { type: "video/mp4" });
    const draft: Draft = {
      ...emptyDraft(),
      groups: [{ ...newGroup(1), rows: [row({ key: "f", source: { type: "file", file, preview: "blob:x" }, note: "Nota", error: "Pesa más de 100 MB." })] }],
    };
    const stored = JSON.stringify(serializeDraft(draft));
    expect(stored).not.toContain("blob:");
    const back = parseDraft(JSON.parse(stored))!;
    expect(back.groups[0].rows[0]).toMatchObject({ key: "f", source: { type: "missing", name: "ref.mp4", size: 2048 }, note: "Nota", error: null });
  });

  it("descarta lo que no vale y rellena con los valores por defecto", () => {
    expect(parseDraft(null)).toBeNull();
    expect(parseDraft({ v: 2, name: "x" })).toBeNull();
    const parsed = parseDraft({
      v: 1,
      name: 5,
      batchId: -1,
      groups: [
        {
          productId: "1",
          notes: "Algo",
          kind: "otro",
          hookSeconds: 99,
          rows: [{ source: { type: "file" } }, { source: { type: "link", url: "https://x.test/a" }, avatar: "x", bodies: [1, "2", -3], kind: "solo_gancho" }],
        },
      ],
    })!;
    expect(parsed.name).toBe("");
    expect(parsed.autoAnalyze).toBe(true);
    expect(parsed.batchId).toBeNull();
    expect(parsed.groups[0]).toMatchObject({ productId: null, notes: "Algo", kind: "replicar", hookSeconds: 4, variant: null, editReference: "" });
    expect(parsed.groups[0].rows).toHaveLength(1);
    expect(parsed.groups[0].rows[0]).toMatchObject({ avatar: null, bodies: [1], kind: "solo_gancho", editReference: "" });
  });

  it("la «Edición de referencia» del grupo: cuenta como contenido y la heredan las tarjetas sin la suya", () => {
    const grupo = "https://www.instagram.com/reel/GRUPO/";
    expect(hasContent({ ...emptyDraft(), groups: [{ ...newGroup(), editReference: grupo }] })).toBe(true);
    expect(effectiveEditReference({ editReference: grupo }, { editReference: "" })).toBe(grupo);
    expect(effectiveEditReference({ editReference: grupo }, { editReference: "https://vm.tiktok.com/x" })).toBe("https://vm.tiktok.com/x");
    expect(effectiveEditReference({ editReference: "" }, { editReference: "" })).toBe("");
  });

  it("un lote ya creado a medias se conserva para seguir con «Añadir y subir»", () => {
    expect(roundTrip({ ...emptyDraft(), batchId: 42 })?.batchId).toBe(42);
  });
});

describe("modelo por tarjeta (orden de Emmanuel, 24/11/2026)", () => {
  it("una tarjeta que heredaba del grupo («auto») vuelve a Motion Transfer; las elegidas una a una se quedan", () => {
    const saved = serializeDraft({
      ...emptyDraft(),
      groups: [{ ...newGroup(1), clipModel: "hf_mult_replace_object", rows: [row({ key: "a", clipModel: "auto" }), row({ key: "b", clipModel: "wan3_0_prime" })] }],
    });
    const parsed = parseDraft(JSON.parse(JSON.stringify(saved)))!;
    expect(parsed.groups[0].rows.map((r) => r.clipModel)).toEqual(["hf_mult_motion_control", "wan3_0_prime"]);
  });
});

describe("«Traducción» en el borrador (29/11/2026)", () => {
  it("se guarda por tarjeta y para todo el lote; un borrador antiguo la deja apagada", () => {
    const draft: Draft = {
      name: "Lote traducido",
      autoAnalyze: true,
      batchId: null,
      dubDialogue: true,
      groups: [{ ...newGroup(12), rows: [row({ key: "a", dubDialogue: true }), row({ key: "b" })] }],
    };
    const back = roundTrip(draft)!;
    expect(back.dubDialogue).toBe(true);
    expect(back.groups[0].rows.map((r) => r.dubDialogue === true)).toEqual([true, false]);
    const old = JSON.parse(JSON.stringify(serializeDraft({ ...draft, dubDialogue: undefined })));
    delete old.dubDialogue;
    for (const r of old.groups[0].rows) delete r.dubDialogue;
    const parsed = parseDraft(old)!;
    expect(parsed.dubDialogue === true).toBe(false);
    expect(parsed.groups[0].rows.some((r) => r.dubDialogue === true)).toBe(false);
  });
});


describe("tarjetas de adaptación entre cuentas", () => {
  it("recupera varias adaptaciones con tomas, procedencia, variante y operación tras recargar", () => {
    const source = { type: "adaptation" as const, videoId: 4, title: "Tres chicas en salón", version: "2026-12-03", productId: 1, variantId: 2, account: "@origen", snapshotSha256: "a".repeat(64), sourceSongId: 7, tramos: ["clip", "clip:1", "clip:2"], mechanics: { atencion: "Tres movimientos", ordenImprescindible: ["ocultar", "frase", "revelar"] } };
    const draft: Draft = { ...emptyDraft(), groups: [{ ...newGroup(9), rows: [row({ key: "a", source, kind: "adaptacion_concepto", variant: 7, adaptationOperation: "idea_nueva", preserveSourceSong: true, clipModel: "seedance_2_5" }), row({ key: "b", source: { ...source, videoId: 5, title: "Empleados en tienda", tramos: ["clip"] }, kind: "adaptacion_concepto" })] }] };
    expect(roundTrip(draft)).toEqual(draft);
    expect(roundTrip(draft)?.groups[0].rows.map((item) => item.source)).toEqual(draft.groups[0].rows.map((item) => item.source));
  });

  it("deduce la operación con el destino vigente y el resumen conserva la mecánica de ese origen", () => {
    const source = { productId: 1, variantId: 2 };
    expect(inferredAdaptationOperation(source, { productId: 1, variantId: 2 })).toBe("misma_cuenta_otro_mercado");
    expect(inferredAdaptationOperation(source, { productId: 1, variantId: 3 })).toBe("otra_variante");
    expect(inferredAdaptationOperation(source, { productId: 9, variantId: 2 })).toBe("otro_producto");
    expect(adaptationSummary("otro_producto", { atencion: "Tres chicas en el salón" }).preserved).toContain("Tres chicas en el salón");
    expect(adaptationSummary("otro_producto").adapted).toContain("demostración");
    expect(adaptationSummary("otra_variante").adapted).toContain("en todo el vídeo");
  });
});


it("conserva la selección de planos al recargar sin convertirla en tramos del proveedor", () => {
  const source = { type: "adaptation" as const, videoId: 4, title: "Montaje", version: "2026-12-04", productId: 1, variantId: null, account: "@origen", snapshotSha256: "a".repeat(64), sourceSongId: null, tramos: ["clip"], shots: ["shot:0", "shot:2"], mechanics: null };
  const draft = { ...emptyDraft(), groups: [{ ...newGroup(9), rows: [row({ source, kind: "adaptacion_concepto" })] }] };
  expect(roundTrip(draft)?.groups[0].rows[0].source).toEqual(source);
});

it("conserva la fila sin fuente al recargar, incluso sin producto elegido", () => {
  const draft = { ...emptyDraft(), groups: [{ ...newGroup(null), rows: [row({ source: { type: "scratch" }, kind: "desde_cero", adaptation: "Una idea completa", open: true })] }] };
  expect(roundTrip(draft)?.groups[0].rows[0]).toMatchObject({ source: { type: "scratch" }, kind: "desde_cero", adaptation: "Una idea completa" });
});


describe("borrador con biblioteca de conceptos", () => {
  it("reabre la versión literal, alcance, instrucciones y ajustes sin leer de nuevo el catálogo", () => {
    const catalog = JSON.parse(fs.readFileSync("reglas/biblioteca-conceptos.json", "utf8")) as Catalog;
    const template = catalog.versions.find((v) => v.name === "1,2,3" && !v.sourceAccount)!;
    const snapshot = structuredClone(template);
    const song = { id: 7, title: "Drop", number: 3, sections: [], durationMs: 1000, dropMs: 200, startMs: 0, mime: "audio/mpeg", size: 10, sha256: "x", createdAt: "2026-11-22T00:00:00.000Z" };
    const card = row({ source: { type: "library", snapshot, scope: "solo_gancho" }, kind: "solo_gancho", variant: 15, avatar: "bib-9", note: "Una mujer en casa.\nTela opaca completa.", adaptation: "Conservar la cuenta.\nUsar la caja de esta variante.", clipModel: "seedance_2_5", clipModelExplicit: true, refs: [{ sha256: "a".repeat(64), role: "fondo" }], referenceSource: { type: "link", url: "https://www.instagram.com/reel/original/" }, song });
    const draft = { ...emptyDraft(), groups: [{ ...newGroup(2), rows: [card] }] };
    template.originalPrompt = "Cambio posterior del catálogo";
    const reopened = roundTrip(draft)!.groups[0].rows[0];
    expect(reopened).toEqual(card);
    expect(reopened.source).toMatchObject({ snapshot: { version: snapshot.version, originalPrompt: snapshot.originalPrompt } });
    expect(snapshot.originalPrompt).not.toBe(template.originalPrompt);
  });

  it("no convierte un snapshot dañado en una tarjeta sin plantilla ni pierde su alcance", () => {
    const draft = { ...emptyDraft(), groups: [{ ...newGroup(2), rows: [row({ source: { type: "library", snapshot: { id: "incorrecto" } as never, scope: "completo" } })] }] };
    expect(roundTrip(draft)!.groups[0].rows).toEqual([]);
  });
});
