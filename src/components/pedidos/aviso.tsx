"use client";
import { usePedidos } from "./use-pedidos";
export function Aviso() {
  const { data, dataUpdatedAt } = usePedidos();
  if (!data || (data.chatVisto && dataUpdatedAt - Date.parse(data.chatVisto) <= 900000)) return null;
  return (
    <p className="rounded-xl bg-muted p-4 text-sm text-muted-foreground">
      El chat no está conectado ahora. Tu petición queda guardada y se hará en cuanto se conecte.
    </p>
  );
}
