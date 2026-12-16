import { useQuery } from "@tanstack/react-query";
import { api, type Serialized } from "@/lib/api";
import type { listRequests, getRequest } from "@/server/chat-requests";

export type Pedido = Serialized<Awaited<ReturnType<typeof getRequest>>>;
type List = Serialized<Awaited<ReturnType<typeof listRequests>>>;
export function usePedidos() {
  return useQuery({ queryKey: ["pedidos"], queryFn: () => api<List>("/api/pedidos"), refetchInterval: 30000 });
}
export const estados: Record<string, string> = {
  enviado: "Enviado",
  en_proceso: "Haciéndolo",
  espera_respuesta: "Te toca responder",
  entregado: "Entregado",
  cancelado: "Cancelado",
};
export const tipos: Record<string, string> = {
  adaptar: "Adaptar el concepto a mi producto",
  desde_cero: "Desde cero",
  replicar: "Réplica",
};
