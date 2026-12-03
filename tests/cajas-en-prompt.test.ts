import { describe, expect, it } from "vitest";
import { describesBoxes } from "@/server/videos/pinterest";

// PlusterMaler, vídeo 4 del lote 39 (03/12/2026): el prompt describía «closed product boxes» pero
// packagingVisible=false, así que no se adjuntó la caja real y salieron cartones genéricos.
describe("cajas en el prompt escrito", () => {
  it("detecta cajas descritas en la composición", () => {
    expect(describesBoxes({ composition: "its top packed edge to edge with neat rows of closed product boxes lying lid up", product: "" })).toBe(true);
    expect(describesBoxes({ composition: "", product: "the retail packaging stays sealed" })).toBe(true);
  });
  it("no salta sin cajas en la toma", () => {
    expect(describesBoxes({ composition: "a woman sits on a sofa holding a mug", product: "the exact selected product rests on her knee" })).toBe(false);
  });
});
