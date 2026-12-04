import { beforeEach, describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import type { LlmGateway } from "@/llm/gateway";
import { eq } from "drizzle-orm";
import { getDb, schema } from "@/db/client";
import { truncateAll } from "./helpers/global-setup";
import { makeProduct, makeUser } from "./helpers/fixtures";
import { competitorCandidates, competitorFingerprint, competitorStyleContent, competitorCacheKey, competitorStyleReady, refreshCompetitorStyle, FUNCTIONAL_ANALYSIS_VERSION } from "@/server/videos/estilo-competencia";
const ctx={jobName:"video.desglose",userId:0,productId:null};
describe("competencia PostgreSQL",()=>{
 beforeEach(truncateAll);
  it("sin producto ni competencia no introduce recetas ni llama visión",async()=>{
    expect(await competitorStyleContent(ctx)).toEqual([]);
    const [product]=await getDb().insert(schema.products).values({name:"Sin cuenta",createdBy:0,summary:"Test"}).returning();
    expect(await competitorCandidates(product.id)).toEqual([]);
    const content=await competitorStyleContent({...ctx,productId:product.id});
    expect(JSON.stringify(content)).toContain("flujo habitual");expect(JSON.stringify(content)).not.toContain("<estilo_competencia>");
  });
  it("usa la lectura más reciente y no el máximo histórico",async()=>{
    const db=getDb();const [product]=await db.insert(schema.products).values({name:"Luces",createdBy:0,summary:"Test"}).returning();
    const [account]=await db.insert(schema.socialAccounts).values({network:"instagram",handle:"wheelray_",kind:"competidor",productId:product.id}).returning();
    for(let i=0;i<7;i++){
      const [post]=await db.insert(schema.socialPosts).values({accountId:account.id,network:"instagram",shortcode:`reel${i}`,url:`https://www.instagram.com/reel/reel${i}/`}).returning();
      await db.insert(schema.socialMetrics).values([{postId:post.id,observedAt:new Date("2026-11-01"),views:i===0?999999:0,source:"test",raw:{}},{postId:post.id,observedAt:new Date("2026-12-01"),views:i,source:"test",raw:{}}]);
    }
    expect((await competitorCandidates(product.id)).map(p=>p.views)).toEqual([6,5,4,3,2]);
    await db.delete(schema.socialAccounts).where(eq(schema.socialAccounts.id,account.id));
  });

  it("dos vídeos con tarjetas diferentes reutilizan el análisis del producto sin llamar visión",async()=>{
    const db=getDb();
    const owner = await makeUser("dueno");
    const product = await makeProduct(owner, { name: "Luces" });
    const ctx = { jobName: "video.desglose", userId: owner.id, productId: product.id };
    const [account]=await db.insert(schema.socialAccounts).values({network:"instagram",handle:"wheelray_",kind:"competidor",productId:product.id}).returning();
    const url="https://www.instagram.com/reel/example/";
    const [post]=await db.insert(schema.socialPosts).values({accountId:account.id,network:"instagram",shortcode:"example",url}).returning();
    await db.insert(schema.socialMetrics).values({postId:post.id,observedAt:new Date(),views:100,source:"test",raw:{}});
    const fingerprint=await competitorFingerprint(product.id, [{url,views:100}]);
    await db.insert(schema.competitorStyleCache).values({key:competitorCacheKey({...ctx,productId:product.id}),productId:product.id,fingerprint,data:{version:FUNCTIONAL_ANALYSIS_VERSION,userId:ctx.userId,productId:product.id,variantId:null,correctionsHash:createHash("sha256").update(JSON.stringify("")).digest("hex"),functional:[],consultedScope:{urls:[url],selection:"posts disponibles"},synthesis:{verdadFisica:"LED en la válvula junto a la llanta",recetas:[]},videos:[]}});
    const videos = await db.insert(schema.videos).values([
      { productId: product.id, createdBy: owner.id, title: "uno", kind: "adaptacion_concepto", note: "En Lidl" },
      { productId: product.id, createdBy: owner.id, title: "dos", kind: "adaptacion_concepto", note: "En Aldi, encender con el mando" },
    ]).returning();
    const call = vi.fn().mockRejectedValue(new Error("No debe volver a analizar"));
    const gateway = { call } as unknown as LlmGateway;
    for (const video of videos) {
      const scope = { variantId: video.variantId, corrections: video.note };
      expect(await competitorStyleReady(ctx, scope)).toBe(true);
      await refreshCompetitorStyle(ctx, fingerprint, [{ url, views: 100 }], gateway, scope);
      const reused = await competitorStyleContent(ctx, scope);
      expect(JSON.stringify(reused)).toContain("LED en la válvula");
    }
    expect(call).not.toHaveBeenCalled();
    expect(await db.select().from(schema.competitorStyleCache)).toHaveLength(1);
    // Cambiar cuentas invalida aun sin añadir ni quitar vídeos.
    await db.update(schema.socialAccounts).set({ handle: "otra_cuenta" }).where(eq(schema.socialAccounts.id, account.id));
    expect(await competitorFingerprint(product.id, [{ url, views: 100 }])).not.toBe(fingerprint);
    await db.update(schema.socialAccounts).set({ handle: "wheelray_" }).where(eq(schema.socialAccounts.id, account.id));
    const content=await competitorStyleContent({...ctx,productId:product.id});
    expect(JSON.stringify(content)).toContain("LED en la válvula");
    expect(JSON.stringify(content)).toContain("NUNCA inventes");
  });

});

describe("dependencia funcional PostgreSQL", () => {
  beforeEach(truncateAll);
  it("invalida solo el plan pendiente y no toca trabajos aceptados ni otro propietario", async () => {
    const db = getDb();
    const [product] = await db.insert(schema.products).values({ name: "Luz", createdBy: 0, summary: "LED" }).returning();
    const [pending, accepted, other] = await db.insert(schema.videos).values([
      { productId: product.id, createdBy: 0, title: "pendiente", kind: "adaptacion_concepto" },
      { productId: product.id, createdBy: 0, title: "aceptado", kind: "adaptacion_concepto" },
      { productId: product.id, createdBy: 2, title: "otro", kind: "adaptacion_concepto" },
    ]).returning();
    for (const video of [pending, accepted, other]) await db.insert(schema.videoAnalyses).values({ videoId: video.id, version: 1, createdBy: video.createdBy, status: "done", result: { functionalRevision: "antes" } });
    await db.insert(schema.generations).values({ videoId: accepted.id, userId: 0, kind: "clip", round: 1, request: {}, count: 1, quotedCredits: 1, status: "submitted", jobIds: ["already-accepted"] });
    const { invalidatePendingFunctionalPlans } = await import("@/server/videos/functional-dependency");
    expect(await invalidatePendingFunctionalPlans(pending.id, "despues")).toBe(1);
    expect(await invalidatePendingFunctionalPlans(pending.id, "despues")).toBe(0);
    expect(await invalidatePendingFunctionalPlans(accepted.id, "despues")).toBe(0);
    const plans = await db.select().from(schema.videoAnalyses);
    expect(plans.find(p => p.videoId === pending.id)?.productNotes).toContain("Dependencia funcional actualizada");
    expect(plans.find(p => p.videoId === accepted.id)?.productNotes).toBeNull();
    expect(plans.find(p => p.videoId === other.id)?.productNotes).toBeNull();
    expect((await db.select().from(schema.generations)).map(g => g.jobIds)).toEqual([["already-accepted"]]);
  });
});


it("11–12: sin evidencia funcional el vídeo espera al análisis y, agotado el plazo, sigue sin él (orden del dueño, 04/12/2026)", async () => {
  await truncateAll();
  const db = getDb();
  const owner = await makeUser("dueno");
  const product = await makeProduct(owner, { name: "Producto sin evidencia", summary: "Pieza" });
  const { functionalKnowledgeDependency, competitorStyleReady, STYLE_MAX_WAIT_MS } = await import("@/server/videos/estilo-competencia");
  const scope = { variantId: null, corrections: "instalar en la válvula" };
  const context = { jobName: "video.desglose", userId: owner.id, productId: product.id };
  await db.insert(schema.socialAccounts).values({ network: "instagram", handle: "sin_evidencia", kind: "competidor", productId: product.id });
  // Primero espera al estilo; agotado su plazo, sigue exigiendo evidencia funcional.
  expect(await competitorStyleReady(context, scope)).toBe(false);
  expect(await functionalKnowledgeDependency(context, "instalar en la válvula", scope)).toMatchObject({ ready: false, missing: ["installation"] });
  expect(STYLE_MAX_WAIT_MS).toBeGreaterThan(0);
  await db.update(schema.competitorStyleCache).set({ updatedAt: new Date(Date.now() - STYLE_MAX_WAIT_MS - 60_000) })
    .where(eq(schema.competitorStyleCache.key, `pendiente:${competitorCacheKey(context, scope)}`));
  expect(await competitorStyleReady(context, scope)).toBe(true);
  expect(await functionalKnowledgeDependency(context, "instalar en la válvula", scope)).toMatchObject({ready:true,missing:["installation"]});
  expect(await db.select().from(schema.generations)).toEqual([]);
});
