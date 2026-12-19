import type { CobroDeRecarga, VideoDeCobro } from "@/server/videos/gastos-higgsfield";

/** Los cobros de un vídeo (o de las imágenes de un producto, o de fuera de la app) con su total. */
export interface GrupoCobros {
  id: string;
  tipo: "video" | "producto" | "suelto" | "fuera";
  titulo: string;
  video: VideoDeCobro | null;
  total: number;
  cobros: CobroDeRecarga[];
}

const red = (n: number) => Math.round(n * 100) / 100;

export const sumaCobros = (cobros: CobroDeRecarga[]) => red(cobros.reduce((s, c) => s + c.creditos, 0));

/** Agrupa los cobros por lo que los gastó, del que más al que menos. Ningún cobro se queda fuera: los totales suman igual. */
export function agruparCobros(cobros: CobroDeRecarga[], videos: VideoDeCobro[]): GrupoCobros[] {
  const porId = new Map(videos.map((v) => [v.videoId, v]));
  const grupos = new Map<string, GrupoCobros>();
  for (const c of cobros) {
    const video = c.videoId !== null ? porId.get(c.videoId) ?? null : null;
    const [id, tipo, titulo]: [string, GrupoCobros["tipo"], string] =
      c.videoId !== null
        ? [`video-${c.videoId}`, "video", video?.titulo ?? `Vídeo ${c.videoId}`]
        : c.producto !== null
          ? [`producto-${c.producto}`, "producto", `Imágenes de ${c.producto}`]
          : c.deLaApp
            ? ["suelto", "suelto", "De la app, vídeo sin localizar"]
            : ["fuera", "fuera", "Fuera de la app"];
    const g = grupos.get(id) ?? { id, tipo, titulo, video, total: 0, cobros: [] };
    g.cobros.push(c);
    grupos.set(id, g);
  }
  return [...grupos.values()].map((g) => ({ ...g, total: sumaCobros(g.cobros) })).sort((a, b) => b.total - a.total || a.titulo.localeCompare(b.titulo));
}
