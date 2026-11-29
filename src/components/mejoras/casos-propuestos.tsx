"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import type { caseProposals } from "@/server/videos/aprendizaje/ejemplos";

/** Solo se monta para el dueño; la API comprueba también su sesión. */
export function CasosPropuestos() {
  const { data, isLoading, error } = useQuery({
    queryKey: ["mejoras", "casos-propuestos"],
    queryFn: () => api<Awaited<ReturnType<typeof caseProposals>>>("/api/mejoras/casos-propuestos?format=json"),
    refetchInterval: 60_000,
  });
  async function copy(template: unknown) {
    try { await navigator.clipboard.writeText(JSON.stringify(template, null, 2)); toast.success("Plantilla copiada"); }
    catch { toast.error("No se pudo copiar la plantilla."); }
  }
  return <section className="flex flex-col gap-3" aria-labelledby="casos-propuestos">
    <h2 id="casos-propuestos" className="text-base font-semibold">Casos propuestos para el banco</h2>
    {isLoading ? <p className="text-sm text-muted-foreground">Cargando casos…</p> : error ? <p className="text-sm text-destructive">No se pudieron cargar los casos.</p> : !data?.length ? <p className="text-sm text-muted-foreground">No hay montajes pendientes de documentar.</p> : <ul className="flex flex-col gap-2">{data.map((p) => <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 border-b pb-2">
      <Link className="text-sm underline underline-offset-2" href={`/productos/${p.productId}/videos/${p.videoId}`}>{p.template.titulo}</Link>
      <Button variant="outline" size="sm" onClick={() => copy(p.template)}>Copiar plantilla</Button>
    </li>)}</ul>}
  </section>;
}
