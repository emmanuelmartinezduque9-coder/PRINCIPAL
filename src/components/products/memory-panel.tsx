"use client";

import { useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Panel } from "@/components/shell/panel";
import { api } from "@/lib/api";
import type { ProductView } from "./labels";

const MAX = 1500;

/**
 * Memoria del producto (orden de Emmanuel, 12/12/2026): lo que tiene que cumplirse siempre en los vídeos de este
 * producto, en todos los lotes. Entra en el desglose de cada vídeo junto a las indicaciones del lote.
 */
export function MemoryPanel({ product }: { product: ProductView }) {
  const client = useQueryClient();
  const saved = product.videoMemory ?? "";
  const [text, setText] = useState(saved);
  const [busy, setBusy] = useState(false);

  async function save() {
    setBusy(true);
    try {
      await api(`/api/productos/${product.id}`, { method: "PATCH", body: JSON.stringify({ videoMemory: text.trim() || null }) });
      await client.invalidateQueries({ queryKey: ["product", String(product.id)] });
      toast.success("Memoria guardada. Vale para los vídeos nuevos y los que se vuelvan a desglosar.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo guardar.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Panel title="Memoria del producto">
      <Textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        maxLength={MAX}
        rows={4}
        placeholder="Lo que se cumple siempre en sus vídeos (p. ej. «que se vea el logo LV de la solapa negra»)"
        aria-label="Memoria del producto"
      />
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">Va en el desglose, la imagen y el clip de todos los vídeos de este producto, en todos los lotes.</p>
        <Button className="h-10 px-4" disabled={busy || text.trim() === saved.trim()} onClick={() => void save()}>
          {busy ? <Loader2 className="animate-spin" aria-hidden /> : null}
          Guardar
        </Button>
      </div>
    </Panel>
  );
}
