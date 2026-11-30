import { describe, expect, it } from "vitest";
import { nextNumber } from "@/components/avatars/upload-photos";
import { visibleTags } from "@/components/avatars/avatars-screen";

describe("Subir fotos sueltas a Avatares", () => {
  it("nombra cada foto con el siguiente número libre de su grupo", () => {
    const list = [
      { name: "mujer 1", group: "mujer", number: 1 },
      { name: "mujer 7", group: "mujer", number: 7 },
      { name: "niña 2", group: "nina", number: null },
    ] as never[];
    expect(nextNumber(list, "mujer")).toBe(8);
    expect(nextNumber(list, "nina")).toBe(3);
    expect(nextNumber(list, "nino")).toBe(1);
  });
  it("no enseña las etiquetas internas visible_v1_", () => {
    expect(visibleTags(["visible_v1_be1ff4d_no", "aleman", "visible_v1_f9b70f5f_si"])).toEqual(["aleman"]);
  });
});
