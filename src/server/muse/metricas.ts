/**
 * Lo que la app ya lee de las cuentas (`docs/cerebro-cuentas.md`): las propias y las de la competencia, con la última
 * lectura de vistas, comentarios y me gusta de cada reel. Solo vistas y comentarios: no hay ventas aquí.
 */
import { sql } from "drizzle-orm";
import { getDb } from "@/db/client";
import { cerebroView } from "@/server/videos/cerebro/vista";
import { menciona } from "./cerebro";

interface FilaReel {
  account_id: number;
  handle: string;
  network: string;
  kind: string;
  country: string;
  product: string | null;
  url: string;
  published_at: Date | null;
  caption: string | null;
  views: number | null;
  comments: number | null;
  likes: number | null;
  age_hours: number | null;
  observed_at: Date | null;
}

export interface FiltroMetricas {
  tipo?: "propia" | "competidor" | "todas";
  cuenta?: string;
  producto?: string;
  reels_por_cuenta?: number;
}

export async function metricasCuentas(filtro: FiltroMetricas = {}) {
  const tipo = filtro.tipo ?? "todas";
  const porCuenta = Math.min(Math.max(filtro.reels_por_cuenta ?? 5, 1), 30);
  const { rows } = await getDb().execute<FilaReel & Record<string, unknown>>(sql`
    select a.id as account_id, a.handle, a.network, a.kind, a.country, p.name as product,
           s.url, s.published_at, s.caption, m.views, m.comments, m.likes, m.age_hours, m.observed_at
    from social_accounts a
    left join products p on p.id = a.product_id
    left join social_posts s on s.account_id = a.id and not s.excluded
    left join lateral (
      select views, comments, likes, age_hours, observed_at from social_metrics
      where post_id = s.id order by observed_at desc limit 1
    ) m on true
    where (${tipo} = 'todas' or a.kind = ${tipo})
  `);
  const cuentas = new Map<number, { handle: string; red: string; tipo: string; pais: string; producto: string | null; reels: FilaReel[] }>();
  for (const r of rows) {
    if (filtro.cuenta && !menciona(r.handle, [filtro.cuenta.replace(/^@/, "")])) continue;
    if (filtro.producto && !menciona(`${r.product ?? ""} ${r.caption ?? ""} ${r.handle}`, [filtro.producto])) continue;
    const c = cuentas.get(r.account_id) ?? { handle: r.handle, red: r.network, tipo: r.kind, pais: r.country, producto: r.product, reels: [] };
    if (r.url) c.reels.push(r);
    cuentas.set(r.account_id, c);
  }
  const lista = [...cuentas.values()].map((c) => {
    const medidos = c.reels.filter((r) => r.views !== null);
    const vistas = medidos.reduce((n, r) => n + Number(r.views), 0);
    const comentarios = medidos.reduce((n, r) => n + Number(r.comments ?? 0), 0);
    return {
      cuenta: `@${c.handle}`,
      red: c.red,
      tipo: c.tipo,
      pais: c.pais,
      producto: c.producto,
      reels_leidos: c.reels.length,
      vistas_totales: vistas,
      comentarios_por_mil_vistas: vistas > 0 ? Math.round((comentarios / vistas) * 1000 * 100) / 100 : null,
      mejores: [...medidos]
        .sort((a, b) => Number(b.views) - Number(a.views))
        .slice(0, porCuenta)
        .map((r) => ({
          url: r.url,
          publicado: r.published_at,
          vistas: r.views === null ? null : Number(r.views),
          comentarios: r.comments === null ? null : Number(r.comments),
          me_gusta: r.likes === null ? null : Number(r.likes),
          edad_horas_lectura: r.age_hours === null ? null : Math.round(Number(r.age_hours)),
          leido: r.observed_at,
          descripcion: r.caption?.slice(0, 300) ?? null,
        })),
    };
  });
  lista.sort((a, b) => b.vistas_totales - a.vistas_totales);
  let resumen: unknown = null;
  if (tipo !== "competidor") {
    const vista = await cerebroView().catch(() => null);
    if (vista) {
      resumen = {
        nota: vista.note,
        totales: vista.totals,
        lo_que_funciona: vista.global,
        angulos_con_mas_comentarios: vista.comments,
        siguientes_tests_propuestos: vista.candidates.slice(0, 8).map((c) => ({ cuenta: c.handle, pilar: c.pillar, paso: c.step, por_que: c.why, reel: c.post.url })),
      };
    }
  }
  return {
    aviso: "Solo vistas, comentarios y me gusta leídos por la app (sin ventas). La demanda real son los comentarios de compra: si la cuenta usa «comenta X», divide entre dos.",
    resumen_cuentas_propias: resumen,
    cuentas: lista,
  };
}
