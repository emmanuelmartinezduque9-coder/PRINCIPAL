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
  return (
    <div role="status" className="mb-5 rounded-lg border border-amber-500 bg-amber-100 px-4 py-3 text-sm text-amber-950 dark:bg-amber-950 dark:text-amber-100">
      Esperando al Mac del dueño. Comprueba la conexión y la sesión de Claude. Abre Terminal en el Mac y lanza: <code className="break-words font-semibold">bash agente-mac/conectar-claude.sh</code>
    </div>
  );
}
