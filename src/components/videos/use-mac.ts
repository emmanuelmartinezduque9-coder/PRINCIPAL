"use client";

import { useQuery } from "@tanstack/react-query";
import { api, type Serialized } from "@/lib/api";
import type { AgentInfo } from "@/server/agent";

/** `GET /api/ajustes/agente`: todos reciben `online`; el dueño, además, sus Mac. */
export interface MacStatus {
  online: boolean;
  /** Se pueden pegar enlaces aunque el Mac esté desconectado: esperan en cola. */
  enlaces?: boolean;
  lastSeenAt?: string | null;
  agents?: Array<Serialized<AgentInfo>>;
}

export const MAC_KEY = ["ajustes", "agente"];

/**
 * Mac disponible para pegar enlaces: propio o compartido por la organización.
 * El dueño conserva el campo también desconectado para mostrar su estado.
 */
export function useMac(options: { every?: number } = {}) {
  const query = useQuery({
    queryKey: MAC_KEY,
    queryFn: () => api<MacStatus>("/api/ajustes/agente"),
    refetchInterval: options.every ?? 30_000,
    staleTime: 5_000,
  });
  const own = query.data?.agents !== undefined;
  const online = query.data?.online === true;
  const links = online || query.data?.enlaces === true;
  return { query, data: query.data, own, online, links, available: own || links };
}

/** Pide al Mac que traiga `url` como referencia del vídeo (también para reintentar un enlace que falló). */
export function requestLink(videoId: number, url: string): Promise<{ taskId: number }> {
  return api<{ taskId: number }>(`/api/videos/${videoId}/referencia/enlace`, { method: "POST", body: JSON.stringify({ url }) });
}
