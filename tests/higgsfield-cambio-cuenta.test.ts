import { beforeEach, describe, expect, it } from "vitest";
import { getDb, schema } from "@/db/client";
import { eq } from "drizzle-orm";
import { completeAuth, resetOAuthCache, startAuth } from "@/connectors/higgsfield/oauth";
import { accountKey, higgsfieldAccountFor, personalAccount, sharedAccount, type HiggsfieldAccount } from "@/connectors/higgsfield/account";
import { assignHiggsfield } from "@/server/higgsfield-assignments";
import { switchAccountForCredits } from "@/server/videos/higgsfield-failover";
import type { AuthUser } from "@/server/auth";
import { makeProduct, makeUser } from "./helpers/fixtures";
import { createFakeHiggsfieldAuth } from "./helpers/fake-higgsfield";
import { truncateAll } from "./helpers/global-setup";

// Orden de Emmanuel (08/12/2026): «cuando se acaben los créditos de una cuenta automáticamente use los de la otra».
// Caso real: su cuenta personal y el hueco 1 con 1 crédito, el hueco 2 con 18 513; el lote se paraba pidiendo recargar.
const ORIGIN = "https://x.up.railway.app";
let owner: AuthUser, ana: AuthUser;
let auth: ReturnType<typeof createFakeHiggsfieldAuth>;
async function connect(slot?: number) {
  const account = slot ? sharedAccount(owner.id, slot) : personalAccount(owner.id);
  const { authorizeUrl } = await startAuth(account, ORIGIN, { fetch: auth.fetch });
  await completeAuth(account, ORIGIN, auth.approve(authorizeUrl, `cuenta${slot ?? 0}@hf.test`), { fetch: auth.fetch });
}
const balances = (map: Record<string, number>) => ({
  balanceOf: async (a: HiggsfieldAccount) => map[accountKey(a)] ?? null,
});

beforeEach(async () => {
  await truncateAll();
  resetOAuthCache();
  owner = await makeUser("dueno"); ana = await makeUser("colaborador");
  auth = createFakeHiggsfieldAuth();
  await connect(); await connect(1); await connect(2);
});

describe("cambio solo de cuenta al quedarse sin saldo", () => {
  it("el dueño pasa a la cuenta con más créditos", async () => {
    const r = await switchAccountForCredits(owner.id, balances({
      [accountKey(sharedAccount(owner.id, 1))]: 1,
      [accountKey(sharedAccount(owner.id, 2))]: 18513,
    }));
    expect(r.outcome).toBe("switched");
    expect(await higgsfieldAccountFor(owner.id)).toEqual(sharedAccount(owner.id, 2));
  });

  it("también pasa a una tercera cuenta agregada (Emmanuel, 16/12/2026)", async () => {
    await connect(3);
    const third = balances({ [accountKey(sharedAccount(owner.id, 1))]: 60, [accountKey(sharedAccount(owner.id, 3))]: 9000 });
    for (const user of [owner, ana]) {
      expect((await switchAccountForCredits(user.id, third)).outcome).toBe("switched");
      expect(await higgsfieldAccountFor(user.id)).toEqual(sharedAccount(owner.id, 3));
    }
  });

  it("cuando se acaba la segunda, vuelve a la primera si se recargó", async () => {
    await switchAccountForCredits(owner.id, balances({ [accountKey(sharedAccount(owner.id, 2))]: 500 }));
    expect(await higgsfieldAccountFor(owner.id)).toEqual(sharedAccount(owner.id, 2));
    const r = await switchAccountForCredits(owner.id, balances({ [accountKey(personalAccount(owner.id))]: 900 }));
    expect(r.outcome).toBe("switched");
    expect(await higgsfieldAccountFor(owner.id)).toEqual(personalAccount(owner.id));
  });

  it("si ninguna otra cuenta tiene saldo, no cambia (se pregunta por el saldo)", async () => {
    const r = await switchAccountForCredits(owner.id, balances({
      [accountKey(sharedAccount(owner.id, 1))]: 1,
      [accountKey(sharedAccount(owner.id, 2))]: 10,
    }));
    expect(r.outcome).toBe("none");
    expect(await higgsfieldAccountFor(owner.id)).toEqual(personalAccount(owner.id));
  });

  it("con trabajos aún en Higgsfield espera, sin cambiar", async () => {
    const product = await makeProduct(owner);
    const [video] = await getDb().insert(schema.videos).values({ productId: product.id, createdBy: owner.id, title: "V" }).returning();
    await getDb().insert(schema.generations).values({ videoId: video.id, userId: owner.id, kind: "clip", round: 1, status: "submitted", request: {}, count: 1, quotedCredits: 0 });
    const r = await switchAccountForCredits(owner.id, balances({ [accountKey(sharedAccount(owner.id, 2))]: 18513 }));
    expect(r.outcome).toBe("busy");
    expect(await higgsfieldAccountFor(owner.id)).toEqual(personalAccount(owner.id));
  });

  it("los envíos aún en cola no bloquean: se descartan para pedirlos con la cuenta nueva", async () => {
    const product = await makeProduct(owner);
    const [video] = await getDb().insert(schema.videos).values({ productId: product.id, createdBy: owner.id, title: "V" }).returning();
    const [gen] = await getDb().insert(schema.generations).values({ videoId: video.id, userId: owner.id, kind: "clip", round: 1, status: "intent", request: {}, count: 1, quotedCredits: 0 }).returning();
    const r = await switchAccountForCredits(owner.id, balances({ [accountKey(sharedAccount(owner.id, 2))]: 18513 }));
    expect(r.outcome).toBe("switched");
    const [after] = await getDb().select().from(schema.generations).where(eq(schema.generations.id, gen.id));
    expect(after.status).toBe("not_sent");
  });

  it("un colaborador del hueco 1 pasa al hueco 2, nunca a la cuenta personal del dueño", async () => {
    await assignHiggsfield(owner, ana.id, 1);
    const r = await switchAccountForCredits(ana.id, balances({
      [accountKey(personalAccount(owner.id))]: 99999,
      [accountKey(sharedAccount(owner.id, 2))]: 300,
    }));
    expect(r.outcome).toBe("switched");
    expect(await higgsfieldAccountFor(ana.id)).toEqual(sharedAccount(owner.id, 2));
  });

  // Orden de Emmanuel (08/12/2026): el lote 70 de Julian se paró con 1 crédito en su cuenta propia.
  it("un colaborador con su propia cuenta sin saldo pasa solo al hueco del dueño con créditos, nunca a su cuenta personal", async () => {
    const r = await switchAccountForCredits(ana.id, balances({
      [accountKey(personalAccount(owner.id))]: 99999,
      [accountKey(sharedAccount(owner.id, 1))]: 10,
      [accountKey(sharedAccount(owner.id, 2))]: 300,
    }));
    expect(r.outcome).toBe("switched");
    expect(await higgsfieldAccountFor(ana.id)).toEqual(sharedAccount(owner.id, 2));
  });

  it("un colaborador con su propia cuenta se para con la pregunta solo si ningún hueco del dueño tiene saldo", async () => {
    const r = await switchAccountForCredits(ana.id, balances({
      [accountKey(personalAccount(owner.id))]: 99999,
      [accountKey(sharedAccount(owner.id, 1))]: 0,
      [accountKey(sharedAccount(owner.id, 2))]: 3,
    }));
    expect(r.outcome).toBe("none");
    expect(await higgsfieldAccountFor(ana.id)).toEqual(personalAccount(ana.id));
  });
});
