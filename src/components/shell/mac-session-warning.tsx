"use client";

import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";

export function MacSessionWarning({ owner }: { owner: boolean }) {
  const { data } = useQuery({
    queryKey: ["mac-session-warning"],
    queryFn: () => api<{ warning: { calls: number; costMicros: number; since: string } | null }>("/api/mac/aviso"),
    enabled: owner,
    refetchInterval: 15_000,
    staleTime: 0,
  });
  const warning = owner ? data?.warning : null;
  if (!warning) return null;
  const time = new Date(warning.since).toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" });
  return (
    <div role="status" className="mb-5 rounded-lg border border-amber-500 bg-amber-100 px-4 py-3 text-sm text-amber-950 dark:bg-amber-950 dark:text-amber-100">
      Tu Mac no tiene la sesión de Claude: {warning.calls} llamadas han ido por la API ({(warning.costMicros / 1_000_000).toFixed(2)} $) desde {time}. Abre Terminal en el Mac y lanza: <code className="break-words font-semibold">bash agente-mac/conectar-claude.sh</code>
    </div>
  );
}
