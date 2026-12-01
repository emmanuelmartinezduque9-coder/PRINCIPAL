import { beforeEach, describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { eq } from "drizzle-orm";
import { getDb, schema } from "@/db/client";
import { truncateAll } from "./helpers/global-setup";
import { competitorCandidates, competitorStyleContent } from "@/server/videos/estilo-competencia";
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

  it("entrega la síntesis vigente en el contenido del desglose",async()=>{
    const db=getDb();
    const [product]=await db.insert(schema.products).values({name:"Luces",createdBy:0,summary:"Test"}).returning();
    const [account]=await db.insert(schema.socialAccounts).values({network:"instagram",handle:"wheelray_",kind:"competidor",productId:product.id}).returning();
    const url="https://www.instagram.com/reel/example/";
    const [post]=await db.insert(schema.socialPosts).values({accountId:account.id,network:"instagram",shortcode:"example",url}).returning();
    await db.insert(schema.socialMetrics).values({postId:post.id,observedAt:new Date(),views:100,source:"test",raw:{}});
    const fingerprint=createHash("sha256").update(JSON.stringify([url])).digest("hex");
    await db.insert(schema.competitorStyleCache).values({key:`product:${product.id}`,productId:product.id,fingerprint,data:{synthesis:{verdadFisica:"LED en la válvula junto a la llanta",recetas:[]},videos:[]}});
    const content=await competitorStyleContent({...ctx,productId:product.id});
    expect(JSON.stringify(content)).toContain("LED en la válvula");
    expect(JSON.stringify(content)).toContain("NUNCA inventes");
  });

});
