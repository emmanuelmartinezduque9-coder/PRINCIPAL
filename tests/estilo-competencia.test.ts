import { describe, expect, it, vi } from "vitest";
import { analyzeCompetitor, cacheFresh, selectTopFive, STYLE_TTL, stylePrompt } from "@/server/videos/estilo-competencia";
import type { LlmGateway } from "@/llm/gateway";
import { textPart, imagePart } from "@/llm/content";

const ctx={jobName:"video.desglose",userId:0,productId:null};
describe("estilo de competencia",()=>{

  it("ordena y deduplica los cinco más vistos, incluido cero",()=>{
    const p=Array.from({length:8},(_,i)=>({url:`https://example.com/${i}`,views:i}));
    expect(selectTopFive([...p,p[7]]).map(p=>p.views)).toEqual([7,6,5,4,3]);
  });
  it("caduca a siete días o al cambiar los cinco",()=>{
    const now=new Date();const r={fingerprint:"a",updatedAt:new Date(+now-STYLE_TTL+1)};
    expect(cacheFresh(r,"a",now)).toBe(true);
    expect(cacheFresh({...r,updatedAt:new Date(+now-STYLE_TTL)},"a",now)).toBe(false);
    expect(cacheFresh(r,"b",now)).toBe(false);expect(cacheFresh(undefined,"a",now)).toBe(false);
  });
  it("el prompt incluye síntesis, verdad física y la prohibición de inventar",()=>{
    const p=stylePrompt({verdadFisica:"Enroscado en la válvula junto a la llanta",recetas:["bicicleta de lado a distancia"]});
    expect(p).toContain("válvula");expect(p).toContain("bicicleta de lado");expect(p).toContain("NUNCA inventes");expect(p).toContain("única marca de tienda");
  });
  it("analiza con gateway falso y entrega fotogramas al tier medium",async()=>{
    const data={puntos:"Diez puntos observados",tomas:[{papel:"instalación",sitio:"pared de ladrillo",luz:"natural",momento:"atardecer",distancia:"primer plano",angulo:"lateral",movimiento:"mano",accion:"enrosca",productoVisible:"LED",montajeUsoFisico:"válvula junto a llanta",inicio:0,duracion:2}]};
    const call=vi.fn().mockResolvedValue({data});
    const frames=[textPart("Toma 0 inicio y mitad"),imagePart(Buffer.from("fake"),"image/jpeg")];
    const result=await analyzeCompetitor({call} as unknown as LlmGateway,ctx,"fake","SCENE BY SCENE / PRODUCT PRESENTATION",frames);
    expect(result.tomas[0].montajeUsoFisico).toContain("válvula");
    expect(call.mock.calls[0][0]).toMatchObject({tier:"medium",content:frames});
    expect(call.mock.calls[0][0].instructions).toContain("Solo evidencia visible");
  });
});
