/**
 * Imágenes y clips de cada vídeo con su estado, para el conector de Muse (07/12/2026): qué se generó en cada ronda,
 * cuál aprobó el dueño y qué corrección escribió al rechazar. Solo lectura y con los mismos permisos que la web.
 */
import { asc, eq, inArray } from "drizzle-orm";
import { getDb, schema } from "@/db/client";
import type { AuthUser } from "@/server/auth";
import { productNamesByIds } from "@/server/products";
import { getBatchFor } from "./batches";
import { getVideoFor } from "./videos";

export interface ResultadoMedio {
  result_id: number;
  url: string | null;
  ok: boolean;
  error: string | null;
  aprobado: boolean;
}

export interface RondaMedio {
  generacion_id: number;
  tipo: "imagen" | "clip" | "upscale";
  /** 0 = el principal; N = el sitio o la escena N. */
  tramo: number;
  ronda: number;
  estado: string;
  /** La corrección que escribió el dueño al rechazar esta ronda (sale un intento nuevo con ella). */
  correccion: string | null;
  creditos: number | null;
  fecha: string;
  resultados: ResultadoMedio[];
}

export interface MediosVideo {
  video_id: number;
  lote_id: number | null;
  titulo: string;
  producto: string | null;
  tipo: string;
  imagen_aprobada: number | null;
  clip_aprobado: number | null;
  rondas: RondaMedio[];
}

const TIPOS = { frame: "imagen", clip: "clip", upscale: "upscale" } as const;

export async function mediosDeVideos(user: AuthUser, input: { loteId?: number; videoId?: number }): Promise<MediosVideo[]> {
  const db = getDb();
  let videos: Array<typeof schema.videos.$inferSelect>;
  if (input.videoId) videos = [await getVideoFor(user, input.videoId)];
  else if (input.loteId) {
    await getBatchFor(user, input.loteId);
    videos = await db.select().from(schema.videos).where(eq(schema.videos.batchId, input.loteId)).orderBy(asc(schema.videos.id));
  } else return [];
  if (!videos.length) return [];
  const ids = videos.map((v) => v.id);
  const gens = await db.select().from(schema.generations).where(inArray(schema.generations.videoId, ids)).orderBy(asc(schema.generations.id));
  const results = gens.length
    ? await db
        .select({ id: schema.generationResults.id, generationId: schema.generationResults.generationId, index: schema.generationResults.index, ok: schema.generationResults.ok, url: schema.generationResults.url, error: schema.generationResults.error })
        .from(schema.generationResults)
        .where(inArray(schema.generationResults.generationId, gens.map((g) => g.id)))
        .orderBy(asc(schema.generationResults.index))
    : [];
  const products = await productNamesByIds([...new Set(videos.map((v) => v.productId))]);
  return videos.map((v) => {
    const aprobados = new Set<number>([v.approvedFrameResultId, v.approvedClipResultId, ...Object.values(v.tramoApprovals ?? {})].filter((x): x is number => typeof x === "number"));
    const rondas = gens
      .filter((g) => g.videoId === v.id)
      .map((g) => {
        const [base, n] = g.kind.split(":");
        return {
          generacion_id: g.id,
          tipo: TIPOS[base as keyof typeof TIPOS] ?? "imagen",
          tramo: n ? Number(n) : 0,
          ronda: g.round,
          estado: g.status,
          correccion: g.rejectReason,
          creditos: g.creditsSpent,
          fecha: g.intentAt.toISOString(),
          resultados: results
            .filter((r) => r.generationId === g.id)
            .map((r) => ({ result_id: r.id, url: r.url, ok: r.ok, error: r.error, aprobado: aprobados.has(r.id) })),
        };
      });
    return {
      video_id: v.id,
      lote_id: v.batchId,
      titulo: v.title,
      producto: products.get(v.productId) ?? null,
      tipo: v.kind,
      imagen_aprobada: v.approvedFrameResultId,
      clip_aprobado: v.approvedClipResultId,
      rondas,
    };
  });
}
