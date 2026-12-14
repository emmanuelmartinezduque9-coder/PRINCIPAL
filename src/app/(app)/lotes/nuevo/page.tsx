import { NewBatch, CopyBatch } from "@/components/batches/new-batch";

export const metadata = { title: "Nuevo lote · PRINCIPAL" };

export default async function NuevoLotePage({ searchParams }: { searchParams: Promise<{ duplicar?: string }> }) {
  const { duplicar } = await searchParams;
  if (duplicar !== undefined) return <CopyBatch key={duplicar} id={duplicar} />;
  return <NewBatch />;
}
