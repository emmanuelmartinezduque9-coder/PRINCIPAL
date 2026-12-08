import { beforeEach, describe, expect, it } from "vitest";
import { getDb, schema } from "@/db/client";
import { accountChangedSince } from "@/server/higgsfield";
import type { AuthUser } from "@/server/auth";
import { makeUser } from "./helpers/fixtures";
import { truncateAll } from "./helpers/global-setup";

// Vídeo 303 (08/12/2026): la referencia subida en la cuenta personal no existía en la cuenta 2.
let owner: AuthUser;
beforeEach(async () => { await truncateAll(); owner = await makeUser("dueno"); });

describe("referencia subida en otra cuenta", () => {
  it("sabe si la persona cambió de cuenta después de crear el vídeo", async () => {
    const creado = new Date(Date.now() - 60_000);
    expect(await accountChangedSince(owner.id, creado)).toBe(false);
    await getDb().insert(schema.higgsfieldAssignments).values({ userId: owner.id, ownerId: owner.id, slot: 2 });
    expect(await accountChangedSince(owner.id, creado)).toBe(true);
    expect(await accountChangedSince(owner.id, new Date(Date.now() + 60_000))).toBe(false);
  });
});
