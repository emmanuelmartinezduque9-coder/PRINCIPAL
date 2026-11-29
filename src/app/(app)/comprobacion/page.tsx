import { ComprobacionPage } from "@/components/comprobacion/comprobacion-view";

export const metadata = { title: "Comprobación · PRINCIPAL" };

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
  return <ComprobacionPage tab={one(params.ver) ?? null} videoId={Number(one(params.video)) || null} batchId={Number(one(params.lote)) || null} />;
}
