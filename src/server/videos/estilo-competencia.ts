import { productMacRequester } from "@/server/products";
import { variantForKnowledge } from "@/server/variants";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { and, eq, inArray, desc } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema } from "@/db/client";
import { imagePart, textPart, type LlmContent } from "@/llm/content";
import { getGateway, type LlmGateway } from "@/llm/gateway";
import { runProgramOutput } from "@/server/media/programs";
import { esperaNube, ensureLinkMedia, fetchInCloud, requestFromMac, downloadLinkMedia } from "@/server/link-media";
import { ensureLinkProfile, profileDataOf, requestProfile, topReels } from "@/server/link-profiles";
import { getObjectStore } from "@/lib/object-store";
import { getProductFor, productCreators, productPhotosWithRoles } from "@/server/products";
import { runStep, type JobContext } from "@/jobs/steps";

/** v3: evidencia independiente de tarjetas/correcciones; versiona también los pasos. */
export const FUNCTIONAL_ANALYSIS_VERSION = 3;
export type FunctionalScope = { variantId?: number | null; corrections?: string | null };
export const functionalClaimSchema = z.object({
  affirmation: z.string(), capability: z.enum(["geometry", "installation", "activation", "demonstration"]),
  source: z.string(), status: z.enum(["observada", "documentada", "solicitada", "inferida", "desconocida"]),
});
export const functionalShotSchema = z.object({
  source: z.string(), sourceHash: z.string(), start: z.number(), end: z.number(), variant: z.string().nullable(),
  components: z.array(z.string()), installationPoint: z.string(), orientation: z.string(), hands: z.string(),
  initialState: z.string(), finalState: z.string(), control: z.string(), result: z.string(), uncertainties: z.array(z.string()),
  claims: z.array(functionalClaimSchema),
});
export type FunctionalShot = z.infer<typeof functionalShotSchema>;
export const STYLE_TTL = 7 * 86400_000;
export const STYLE_ORDER = `La tarjeta manda en el QUÉ (tienda, fila, colores y acciones); la competencia manda en el CÓMO se ve. Cada escena que muestre producto, caja, instalación o funcionamiento copia una receta observada para ese papel: encuadre, distancia, luz y sitio. Respeta la verdad física del producto. NUNCA inventes un tipo de toma que no esté en los vídeos de la competencia ni una forma de montar el producto distinta. Si falta evidencia, describe la limitación sin inventar una demostración. Transfiere estas instrucciones concretas a imagePrompt, videoPrompt y a cada escena de generatedBody. La tienda que nombra la tarjeta es la única marca de tienda en todas las escenas (bolsas, carteles); nunca otra cadena.`;
export const shotSchema = z.object({
  papel: z.enum(["gancho", "producto", "caja", "instalación", "funcionamiento", "resultado", "cta"]),
  sitio: z.string(), luz: z.string(), momento: z.string(), distancia: z.string(), angulo: z.string(), movimiento: z.string(), accion: z.string(), productoVisible: z.string(), montajeUsoFisico: z.string(), inicio: z.number(), duracion: z.number().positive(),
});
export const observedSchema = z.object({ puntos: z.string(), tomas: z.array(shotSchema).min(1), functionalShots: z.array(functionalShotSchema).default([]) });
const synthesisSchema = z.object({ verdadFisica: z.string(), recetas: z.array(z.object({ papel: shotSchema.shape.papel, tomas: z.array(z.object({ receta: z.string(), fuente: z.string(), toma: z.number().int().nonnegative() })).min(1).max(3) })) });
type Candidate = { url: string; views: number | null };
export function selectTopFive<T extends Candidate>(posts: T[]): T[] {
  return [...new Map(posts.map(p => [p.url, p])).values()].sort((a,b) => (b.views ?? -1) - (a.views ?? -1) || a.url.localeCompare(b.url)).slice(0,5);
}
/** Cinco fuentes, como mucho tres análisis en marcha; espera también a los demás si uno falla. */
export async function analyzeInParallel<T, R>(items: T[], analyze: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(3, items.length) }, async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await analyze(items[index]);
    }
  });
  const finished = await Promise.allSettled(workers);
  const failure = finished.find((result): result is PromiseRejectedResult => result.status === "rejected");
  if (failure) throw failure.reason;
  return results;
}
export function cacheFresh(row: { fingerprint: string; updatedAt: Date } | undefined, fingerprint: string, now = new Date()) {
  return !!row && row.fingerprint === fingerprint && now.getTime() - row.updatedAt.getTime() < STYLE_TTL;
}
const hash = (x: unknown) => createHash("sha256").update(JSON.stringify(x)).digest("hex");
/** Cambios de cuentas también invalidan, aunque conserven las mismas URLs o no tengan posts. */
export function competitorSourcesFingerprint(accounts: { id: number; network: string; handle: string }[], candidates: Candidate[]): string {
  return hash({ accounts: [...accounts].map(({ id, network, handle }) => ({ id, network, handle })).sort((a, b) => a.id - b.id),
    urls: [...new Set(candidates.map(c => c.url))].sort() });
}
export async function competitorFingerprint(productId: number, candidates: Candidate[]): Promise<string> {
  const accounts = await getDb().select({ id: schema.socialAccounts.id, network: schema.socialAccounts.network, handle: schema.socialAccounts.handle })
    .from(schema.socialAccounts).where(and(eq(schema.socialAccounts.productId, productId), eq(schema.socialAccounts.kind, "competidor")));
  return competitorSourcesFingerprint(accounts, candidates);
}
export async function competitorCandidates(productId: number): Promise<Candidate[]> {
  const db = getDb();
  const product = await productMacRequester(productId);
  const accounts = await db.select().from(schema.socialAccounts).where(and(eq(schema.socialAccounts.productId, productId), eq(schema.socialAccounts.kind, "competidor")));
  if (!accounts.length) return [];
  const posts = await db.select().from(schema.socialPosts).where(and(inArray(schema.socialPosts.accountId, accounts.map(a=>a.id)), eq(schema.socialPosts.excluded,false)));
  const metrics = posts.length ? await db.select().from(schema.socialMetrics).where(inArray(schema.socialMetrics.postId,posts.map(p=>p.id))).orderBy(desc(schema.socialMetrics.observedAt), desc(schema.socialMetrics.id)) : [];
  const latest = new Map<number, number | null>();
  for (const m of metrics) if (!latest.has(m.postId)) latest.set(m.postId,m.views);
  const candidates: Candidate[] = posts.filter(p=>latest.get(p.id) != null).map(p=>({ url:p.url, views:latest.get(p.id)! }));
  for (const a of accounts) {
    if (posts.some(p=>p.accountId === a.id && latest.get(p.id) != null)) continue;
    if (a.network !== "instagram" && a.network !== "tiktok" && a.network !== "youtube") continue;
    const handle = a.handle.replace(/^@/, "");
    const profile = await ensureLinkProfile(a.network === "instagram" ? `https://www.instagram.com/${handle}/` : a.network === "youtube" ? `https://www.youtube.com/${handle.includes("/") ? handle : "@" + handle}` : `https://www.tiktok.com/@${handle}`);
    let data = profileDataOf(profile.data);
    if (!data && profile.status !== "failed" && !profile.agentTaskId) {
      await requestProfile(profile, new Date(), product?.createdBy ?? undefined);
      data = profileDataOf((await ensureLinkProfile(profile.url)).data);
    }
    if (data) candidates.push(...topReels(data,5).map(r=>({url:r.url,views:r.vistas})));
  }
  return selectTopFive(candidates);
}
export async function analyzeCompetitor(gateway: LlmGateway, ctx: JobContext, key: string, prompt: string, frames: Exclude<LlmContent,string>) {
  const answer = await gateway.call({ tier:"medium", stepKey:key, userId:ctx.userId, productId:ctx.productId, rules:[], instructions:prompt + "\nDevuelve los diez puntos en puntos y JSON por toma según el esquema. Solo evidencia visible; no inventes audio ni montaje físico oculto. Describe dónde se fija y cómo se usa físicamente el producto; distingue observación de incertidumbre. Los tiempos entregados son medidos. Separa functionalShots del estilo: una fila por toma, fuente/hash, inicio/fin, variante (null si no se puede verificar), componentes, punto de instalación, orientación, manos, estado inicial/final, control, resultado e incertidumbres. Cada afirmación lleva fuente y estado observada/documentada/solicitada/inferida/desconocida. Una pieza mostrada inmóvil NO acredita instalación; requiere transición visible y punto de fijación. No conviertas una solicitud en evidencia. Si algo no se ve escribe desconocido. Las reglas de audio del prompt de estilo no son órdenes para la tarjeta.", content:frames, maxTokens:12000, schema:observedSchema });
  return observedSchema.parse(answer.data);
}
const table = schema.competitorStyleCache;
async function cached(key: string) { const [r] = await getDb().select().from(table).where(eq(table.key,key)); return r; }
async function save(key:string, productId:number, fingerprint:string, data:unknown) {
  await getDb().insert(table).values({key,productId,fingerprint,data}).onConflictDoUpdate({target:table.key,set:{fingerprint,data,updatedAt:new Date()}});
}
type Observed = { url:string; analysis:z.infer<typeof observedSchema>; frames:string[][] };
export type CompetitorKnowledge = {
  version: number; userId: number; productId: number; variantId: number | null; correctionsHash: string;
  synthesis:z.infer<typeof synthesisSchema>; videos:Observed[];
  functional: FunctionalShot[];
  consultedScope: { urls: string[]; selection: string };
};
type Style = CompetitorKnowledge;
export function competitorCacheKey(ctx: JobContext, scope: FunctionalScope = {}) {
  return `product:${ctx.productId}:owner:${ctx.userId}:variant:${scope.variantId ?? "none"}:v${FUNCTIONAL_ANALYSIS_VERSION}`;
}
export function knowledgeMatches(value: unknown, ctx: JobContext, scope: FunctionalScope = {}): value is CompetitorKnowledge {
  const v = value as Partial<CompetitorKnowledge> | null;
  return !!v && v.version === FUNCTIONAL_ANALYSIS_VERSION && v.userId === ctx.userId && v.productId === ctx.productId
    && v.variantId === (scope.variantId ?? null) && z.array(functionalShotSchema).safeParse(v.functional).success;
}
async function requireKnowledgeOwner(ctx: JobContext) {
  if (!ctx.productId) throw new Error("Conocimiento sin producto");
  const { getActiveUser } = await import("@/server/auth");
  const user = await getActiveUser(ctx.userId);
  if (!user) throw new Error("Propietario no disponible");
  await getProductFor(user, ctx.productId);
}
async function validKnowledge(ctx: JobContext, scope: FunctionalScope = {}) {
  await requireKnowledgeOwner(ctx);
  const row = await cached(competitorCacheKey(ctx, scope));
  return row && knowledgeMatches(row.data, ctx, scope) && cacheFresh(row, row.fingerprint) ? row : undefined;
}
export async function refreshCompetitorStyle(ctx:JobContext, fingerprint:string, candidates:Candidate[], gateway = getGateway(), scope: FunctionalScope = {}) {
  if (!ctx.productId) return;
  const productId = ctx.productId;
  await requireKnowledgeOwner(ctx);
  const productKey = competitorCacheKey(ctx, scope);
  const existing = await validKnowledge(ctx, scope);
  // Las correcciones se aplican al escribir el vídeo: no cambian la evidencia de las fuentes.
  if (existing && (existing.data as Style).videos?.length && cacheFresh(existing, fingerprint)) return;
  const store = getObjectStore(); if (!store) throw new Error("Sin almacén para fotogramas de competencia");
  const prompt = await fs.readFile(path.join(process.cwd(),"scripts/estilo-competencia/PROMPT_ANALISIS.md"),"utf8");
  // Pide todas las descargas pendientes, hasta tres a la vez, antes de analizar.
  await requestAllDownloads(candidates.map((c) => c.url), ctx.userId);
  const videos = await analyzeInParallel(selectTopFive(candidates), async (c): Promise<Observed> => {
    const key = `${productKey}:post:${hash(c.url)}`;
    const previous = await cached(key);
    if (cacheFresh(previous,c.url)) return previous!.data as Observed;
    const revision = `${fingerprint}:${previous?.updatedAt.getTime() ?? 0}`;
    const observed = await runStep(ctx, `${key}:${revision}`, async () => {
      let media = await ensureLinkMedia(c.url);
      if (!media) throw new Error("Enlace de competencia no válido");
      if (media.status !== "ready") { await fetchInCloud(media); media = (await ensureLinkMedia(c.url))!; }
      if (media.status !== "ready") media = await waitForMedia(c.url, ctx.userId);
      if (!media || media.status !== "ready") throw new Error("Descarga de competencia pendiente del Mac");
      const dir = await fs.mkdtemp(path.join(os.tmpdir(),"estilo-"));
      try {
        const file = path.join(dir,"video.mp4");
        if (!await downloadLinkMedia(media,file)) throw new Error("No se pudo descargar competencia");
        const sourceHash = createHash("sha256").update(await fs.readFile(file)).digest("hex");
        const result = await runProgramOutput("python3",[path.join(process.cwd(),"scripts/estilo-competencia/cortes.py"),file,dir],{timeoutMs:300000});
        if (result.code !== 0) throw new Error("Falló el detector de cortes de competencia");
        const shots = JSON.parse(result.stdout) as {inicio:number;duracion:number;frames:string[]}[];
        const content:Exclude<LlmContent,string> = [textPart(`Fuente ${c.url}, hash ${sourceHash}. Variante solicitada ${scope.variantId ?? "sin variante"}; no atribuyas esa variante si la evidencia no la identifica.`)];
        const frameKeys:string[][] = [];
        for (const [i,s] of shots.entries()) {
          content.push(textPart(`Toma ${i}, inicio ${s.inicio}, duración ${s.duracion}; imágenes inicio y mitad`));
          const keys:string[]=[];
          for (const [j,f] of s.frames.entries()) {
            const bytes = await fs.readFile(f); const objectKey = `competencia/owner-${ctx.userId}/${productId}/${hash(c.url)}/${fingerprint}/${i}-${j}.jpg`;
            await store.putBuffer(objectKey,bytes,{contentType:"image/jpeg"}); keys.push(objectKey); content.push(imagePart(bytes,"image/jpeg"));
          }
          frameKeys.push(keys);
        }
        const analysis = await analyzeCompetitor(gateway,ctx,`${key}:${revision}:vision`,prompt,content);
        if (analysis.functionalShots.length && analysis.functionalShots.length !== shots.length) throw new Error("El análisis funcional no cubre todas las tomas");
        if (analysis.tomas.length !== shots.length) throw new Error("El análisis no cubre todas las tomas");
        analysis.tomas.forEach((t,i)=>{t.inicio=shots[i].inicio;t.duracion=shots[i].duracion;});
        // URL, hash e intervalos son del archivo consultado, nunca una afirmación del redactor.
        analysis.functionalShots = analysis.functionalShots.map((shot, i) => ({ ...shot, source: c.url, sourceHash,
          start: shots[i]?.inicio ?? shot.start, end: shots[i] ? shots[i].inicio + shots[i].duracion : shot.end,
          claims: shot.claims.map(claim => ({ ...claim, source: c.url })) }));
        const value = {url:c.url,analysis,frames:frameKeys}; await save(key,productId,c.url,value); return value;
      } finally { await fs.rm(dir,{recursive:true,force:true}); }
    });
    return observed;
  });
  let photos = await productPhotosWithRoles(productId,["articulo","funcionamiento","embalaje"]);
  if (scope.variantId != null) {
    const variant = await variantForKnowledge(productId, scope.variantId);
    if (!variant) throw new Error("Variante no disponible para este producto");
    const ids = new Set([...variant.articlePhotoIds, variant.packagingPhotoId]);
    photos = photos.filter(photo => ids.has(photo.id));
  }
  const content:Exclude<LlmContent,string> = [textPart(JSON.stringify(videos.map(v=>({url:v.url,analysis:v.analysis}))))];
  for (const p of photos) if (["image/jpeg","image/png","image/webp"].includes(p.mime)) content.push(textPart(`Foto real del producto: ${p.role}`),imagePart(Buffer.from(p.data),p.mime as "image/jpeg"));
  const oldStyle = await cached(productKey);
  const synthesisKey = `estilo:${productKey}:${fingerprint}:${oldStyle?.updatedAt.getTime() ?? 0}:sintesis`;
  const answer = await runStep(ctx, synthesisKey,()=>gateway.call({tier:"medium",stepKey:synthesisKey,userId:ctx.userId,productId,rules:[],instructions:"Sintetiza el estilo observado: 1–3 recetas por papel presente, con fuente URL y toma indexada desde 0. Verdad física del producto basada en vídeos y fotos; no deduzcas mecanismos invisibles ni inventes papeles ausentes. Expresa incertidumbres y discrepancias.",content,maxTokens:8000,schema:synthesisSchema}));
  const synthesis = synthesisSchema.parse(answer.data);
  for (const role of synthesis.recetas) for (const recipe of role.tomas) {
    const video = videos.find(v=>v.url===recipe.fuente);
    if (!video?.analysis.tomas[recipe.toma] || video.analysis.tomas[recipe.toma].papel !== role.papel) throw new Error("Síntesis sin evidencia de toma para ese papel");
  }
  const knowledge: Style = { version: FUNCTIONAL_ANALYSIS_VERSION, userId: ctx.userId, productId,
    variantId: scope.variantId ?? null, correctionsHash: hash(""), synthesis, videos,
    functional: videos.flatMap(v => v.analysis.functionalShots),
    consultedScope: { urls: videos.map(v => v.url), selection: "Hasta cinco vídeos más vistos entre los posts/perfiles disponibles consultados; no acredita toda la cuenta" } };
  await save(productKey,productId,fingerprint,knowledge);
  const { resumeFunctionalDependents } = await import("@/server/videos/functional-dependency");
  await resumeFunctionalDependents(ctx.userId, productId, scope.variantId ?? null);
}
/** Pide todas las descargas que falten (nube o Mac), con la misma concurrencia acotada. */
async function requestAllDownloads(urls: string[], requesterId: number) {
  await analyzeInParallel(urls, async (url) => {
    try {
      let media = await ensureLinkMedia(url);
      if (!media || media.status === "ready") return;
      await fetchInCloud(media);
      media = await ensureLinkMedia(url);
      if (media && media.status !== "ready") await requestFromMac(media, new Date(), requesterId);
    } catch (e) { console.warn(`[estilo competencia] No se pudo pedir ${url}:`, e instanceof Error ? e.message : String(e)); }
  });
}

/** Espera (como mucho 15 min) a que el Mac entregue un vídeo pedido. */
async function waitForMedia(url: string, requesterId: number, maxMs = 15 * 60_000) {
  const until = Date.now() + maxMs;
  let media = await ensureLinkMedia(url);
  while (media && media.status !== "ready" && media.status !== "failed" && Date.now() < until) {
    await new Promise((r) => setTimeout(r, 10_000));
    if (esperaNube(media)) await requestAllDownloads([url], requesterId);
    media = await ensureLinkMedia(url);
  }
  return media;
}

export function stylePrompt(synthesis:unknown) { return STYLE_ORDER + "\n<estilo_competencia>" + JSON.stringify(synthesis) + "</estilo_competencia>"; }
/** Nunca espera descargas ni llamadas de visión en el lote. */
export async function competitorStyleContent(ctx:JobContext, scope: FunctionalScope = {}):Promise<Exclude<LlmContent,string>> {
  if (!ctx.productId) return [];
  try {
    await requireKnowledgeOwner(ctx);
    const candidates = await competitorCandidates(ctx.productId);
    if (!candidates.length) return [textPart("Estilo competencia: sin vídeos disponibles; continúa con el flujo habitual. La tienda que nombra la tarjeta es la única marca de tienda en todas las escenas (bolsas, carteles); nunca otra cadena.")];
    const fingerprint = await competitorFingerprint(ctx.productId, candidates);
    const row = await validKnowledge(ctx, scope);
    if (!row || !cacheFresh(row, fingerprint)) {
      const { queueCompetitorStyle } = await import("@/jobs/estilo-competencia");
      await queueCompetitorStyle(ctx,fingerprint,candidates, scope);
      return [textPart("Estilo competencia pendiente de análisis en cola; continúa con el flujo habitual. La tienda que nombra la tarjeta es la única marca de tienda en todas las escenas (bolsas, carteles); nunca otra cadena.")];
    }
    return styleContent(row.data as Style);
  } catch (e) { console.warn("[estilo competencia] Se continúa sin estilo:", e instanceof Error ? e.message : String(e)); return [textPart("Estilo competencia no disponible; continúa con el flujo habitual. La tienda que nombra la tarjeta es la única marca de tienda en todas las escenas (bolsas, carteles); nunca otra cadena.")]; }
}

async function styleContent(style: Style): Promise<Exclude<LlmContent,string>> {
    const content:Exclude<LlmContent,string> = [textPart(stylePrompt(style.synthesis)), textPart(`<conocimiento_funcional>${JSON.stringify({ functional: style.functional, consultedScope: style.consultedScope })}</conocimiento_funcional>`)];
    const store = getObjectStore();
    if (store) for (const recipe of style.synthesis.recetas) for (const r of recipe.tomas) {
      const video=style.videos.find(v=>v.url===r.fuente); const keys=video?.frames[r.toma];
      if (!keys) continue;
      for (const key of keys) {
        const dir=await fs.mkdtemp(path.join(os.tmpdir(),"estilo-ref-"));
        try { const f=path.join(dir,"frame.jpg"); await store.download(key,f); content.push(textPart(`Referencia visual de competencia, papel ${recipe.papel}, ${r.fuente}, toma ${r.toma}. Solo receta visual; la función se acredita por conocimiento_funcional con fuente y estado, nunca por estilo o una pieza inmóvil. No identidad ni texto editorial.`),imagePart(await fs.readFile(f),"image/jpeg")); }
        finally { await fs.rm(dir,{recursive:true,force:true}); }
      }
    }
    return content;
}

/** Cuánto espera como mucho una adaptación al análisis de la competencia antes de seguir sin él (el lote nunca se para). */
export const STYLE_MAX_WAIT_MS = 3 * 3600_000;

/**
 * ¿Puede escribirse ya el desglose de una adaptación? Obligatorio (orden de Emmanuel, 01/12/2026): si el producto tiene
 * cuenta de competencia y aún no está analizada, se pide el análisis y el lote espera (como espera a Pinterest). Solo si
 * pasan STYLE_MAX_WAIT_MS sin poder analizarla (p. ej. sin acceso a Instagram) sigue sin él y lo deja en el registro.
 */
export async function competitorStyleReady(ctx: JobContext, scope: FunctionalScope = {}): Promise<boolean> {
  if (!ctx.productId) return true;
  const ready = await validKnowledge(ctx, scope);
  const available = await competitorCandidates(ctx.productId);
  if (ready && cacheFresh(ready, await competitorFingerprint(ctx.productId, available))) return true;
  const accounts = await getDb().select({ id: schema.socialAccounts.id }).from(schema.socialAccounts)
    .where(and(eq(schema.socialAccounts.productId, ctx.productId), eq(schema.socialAccounts.kind, "competidor")));
  if (!accounts.length) return true;
  const pendingKey = `pendiente:${competitorCacheKey(ctx, scope)}`;
  let pending = await cached(pendingKey);
  if (!pending) { await save(pendingKey, ctx.productId, "pendiente", { desde: new Date().toISOString() }); pending = await cached(pendingKey); }
  if (pending && Date.now() - pending.updatedAt.getTime() > STYLE_MAX_WAIT_MS) {
    console.warn(`[estilo competencia] Producto ${ctx.productId}: ${STYLE_MAX_WAIT_MS / 3600_000} h sin poder analizar la competencia; la adaptación sigue sin él.`);
    return true;
  }
  const candidates = await competitorCandidates(ctx.productId);
  if (candidates.length) {
    const { queueCompetitorStyle } = await import("@/jobs/estilo-competencia");
    await queueCompetitorStyle(ctx, await competitorFingerprint(ctx.productId, candidates), candidates, scope);
  }
  return false;
}

/** Pasada única para todos los productos con cuenta de competencia y sin análisis (cada hora hasta que estén todos). */
export async function queueMissingCompetitorStyles(): Promise<number> {
  const accounts = await getDb().selectDistinct({ productId: schema.socialAccounts.productId }).from(schema.socialAccounts)
    .where(eq(schema.socialAccounts.kind, "competidor"));
  const ids = accounts.map((a) => a.productId).filter((id): id is number => id !== null);
  const creators = await productCreators(ids);
  const rows = ids.map((productId) => ({ productId, userId: creators.get(productId) ?? null }));
  let queued = 0;
  for (const row of rows) {
    if (row.productId === null || row.userId === null) continue;
    try {
      const ctx = { jobName: "video.estilo-competencia", userId: row.userId, productId: row.productId };
      const candidates = await competitorCandidates(row.productId);
      if (!candidates.length) continue;
      const fingerprint = await competitorFingerprint(row.productId, candidates);
      const existing = await validKnowledge(ctx);
      if (existing && cacheFresh(existing, fingerprint)) continue;
      const { queueCompetitorStyle } = await import("@/jobs/estilo-competencia");
      await queueCompetitorStyle(ctx, fingerprint, candidates);
      queued += 1;
    } catch (e) { console.warn(`[estilo competencia] Producto ${row.productId}:`, e instanceof Error ? e.message : String(e)); }
  }
  return queued;
}

export type FunctionalCapability = "installation" | "activation" | "demonstration";
export function requiredFunctionalCapabilities(text: string): FunctionalCapability[] {
  const result: FunctionalCapability[] = [];
  if (/instal|enrosc|fija(?:r|ción)|monta(?:r|ndo|je).{0,60}(?:producto|pieza|rueda|bicicleta|v[aá]lvula)|(?:poni[eé]ndo(?:selo|lo|la)?|poner|coloca(?:r|ndo)|sujeta(?:r|ndo)).{0,80}(?:bicicleta|rueda|v[aá]lvula|producto|pieza|soporte)/i.test(text)) result.push("installation");
  if (/activ|encend|enciend|puls|mando|bot[oó]n/i.test(text)) result.push("activation");
  if (/demostr|funcionamiento|en uso/i.test(text)) result.push("demonstration");
  return result;
}
const known = (value: string) => !!value.trim() && !/desconocid|inciert|no (?:visible|se ve|verificad)|unknown/i.test(value);
/** Una foto de la pieza o una etiqueta de papel nunca prueban la secuencia de instalación. */
export function functionalCoverage(shots: FunctionalShot[], required: FunctionalCapability[], variant: string | null = null): FunctionalCapability[] {
  return required.filter(capability => shots.some(shot => {
    if (shot.variant !== variant || !shot.source || !/^[a-f0-9]{64}$/i.test(shot.sourceHash) || shot.end <= shot.start) return false;
    if (!shot.claims.some(c => c.capability === capability && ["observada", "documentada"].includes(c.status) && c.source === shot.source)) return false;
    if (!known(shot.initialState) || !known(shot.finalState) || shot.initialState === shot.finalState) return false;
    if (capability === "installation") return shot.components.length > 0 && [shot.installationPoint, shot.orientation, shot.hands].every(known);
    if (capability === "activation") return known(shot.control) && known(shot.result);
    return known(shot.result);
  }));
}
export type FunctionalDependency = { ready: boolean; missing: FunctionalCapability[]; revision: string; knowledge?: CompetitorKnowledge };
/** Nunca usa el timeout del estilo. El lote conserva el vídeo pendiente y reintenta con su cola habitual. */
export async function functionalKnowledgeDependency(ctx: JobContext, text: string, scope: FunctionalScope = {}): Promise<FunctionalDependency> {
  const required = requiredFunctionalCapabilities(text);
  if (!ctx.productId || required.length === 0) return { ready: true, missing: [], revision: "not-required" };
  const cachedRow = await validKnowledge(ctx, scope);
  const candidates = await competitorCandidates(ctx.productId);
  const row = cachedRow && cacheFresh(cachedRow, await competitorFingerprint(ctx.productId, candidates)) ? cachedRow : undefined;
  const knowledge = row?.data as CompetitorKnowledge | undefined;
  let variant: string | null = null;
  if (scope.variantId != null) {
    const selected = await variantForKnowledge(ctx.productId, scope.variantId);
    if (!selected) throw new Error("Variante no disponible para este producto");
    variant = selected.name;
  }
  const covered = functionalCoverage(knowledge?.functional ?? [], required, variant);
  const missing = required.filter(c => !covered.includes(c));
  if (missing.length) {
    if (candidates.length) {
      const { queueCompetitorStyle } = await import("@/jobs/estilo-competencia");
      await queueCompetitorStyle(ctx, await competitorFingerprint(ctx.productId, candidates), candidates, scope);
    }
  }
  // Orden del dueño (04/12/2026, lote 41 vídeo 22 de ReifenGlanz, parado todo el día): si la competencia ya se analizó
  // y no enseña algún paso (instalación, demostración), se sigue con lo que hay y con los datos del producto; solo se
  // espera mientras el análisis aún no existe.
  const timedOut = missing.length > 0 && !knowledge && await (async () => {
    const pending = await cached(`pendiente:${competitorCacheKey(ctx, scope)}`);
    return !!pending && Date.now() - pending.updatedAt.getTime() > STYLE_MAX_WAIT_MS;
  })();
  return { ready: missing.length === 0 || !!knowledge || timedOut, missing, revision: hash({ key: competitorCacheKey(ctx, scope), fingerprint: row?.fingerprint, functional: knowledge?.functional ?? [] }), knowledge };
}
/** Solo rehacer planes aún pendientes: jamás invalida una generación ya aceptada. */
export function functionalPlanNeedsRefresh(previousRevision: string | null | undefined, nextRevision: string, acceptedGeneration: boolean): boolean {
  return !acceptedGeneration && previousRevision !== nextRevision;
}

/** Referencias estables por fuente/hash/intervalo, nunca por ordinal del adjunto del proveedor. */
export function functionalEvidenceFrames(knowledge: CompetitorKnowledge): Array<{ key: string; source: string; sourceHash: string; start: number; end: number }> {
  const refs: Array<{ key: string; source: string; sourceHash: string; start: number; end: number }> = [];
  const prefix = `competencia/owner-${knowledge.userId}/${knowledge.productId}/`;
  for (const video of knowledge.videos) {
    for (const [index, shot] of video.analysis.functionalShots.entries()) {
      if (shot.source !== video.url || !knowledge.functional.some(s => s.source === shot.source && s.sourceHash === shot.sourceHash && s.start === shot.start && s.end === shot.end)) continue;
      if (!functionalCoverage([shot], ["installation", "activation", "demonstration"], shot.variant).length) continue;
      for (const key of video.frames[index] ?? []) {
        if (!key.startsWith(prefix) || key.includes("..")) throw new Error("Referencia funcional fuera del propietario/producto");
        refs.push({ key, source: shot.source, sourceHash: shot.sourceHash, start: shot.start, end: shot.end });
      }
    }
  }
  return [...new Map(refs.map(ref => [ref.key, ref])).values()];
}

/** La selección de candidatos ya está ordenada por visualizaciones. */
export async function cuerpoMasViral(ctx: JobContext, scope: FunctionalScope, gateway?: LlmGateway) {
  if (!ctx.productId) return;
  await requireKnowledgeOwner(ctx);
  let row = await validKnowledge(ctx, scope);
  const primero = () => (row?.data as CompetitorKnowledge | undefined)?.videos?.[0];
  if (!primero() && scope.variantId != null) row = await validKnowledge(ctx);
  if (!primero()) {
    const candidatos = await competitorCandidates(ctx.productId);
    if (!candidatos.length) return;
    await refreshCompetitorStyle(ctx, await competitorFingerprint(ctx.productId, candidatos), candidatos, gateway, scope);
    row = await validKnowledge(ctx, scope);
  }
  const reel = primero();
  if (!reel) return;
  const tomas = reel.analysis.tomas.filter(t => t.papel !== "gancho" && t.papel !== "cta");
  return tomas.length ? { url: reel.url, tomas } : undefined;
}
