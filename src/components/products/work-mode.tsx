"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Lightbulb, LightbulbOff } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { api } from "@/lib/api";
import type { PhotoRole } from "@/lib/photo-roles";
import type { WorkMode } from "@/lib/product-physical-facts";
import { isWallLamp } from "@/server/videos/lampara-pared";
import type { ProductView } from "./labels";

const MODE_LABELS: Record<WorkMode, string> = {
  normal: "Normal: siempre se ve igual",
  dos_modos: "Dos modos: apagado y encendido",
  lampara_pared: "Lámpara de pared con sombra",
};

/** «Cómo funciona» en la ficha: qué clase de producto es y, si tiene dos modos, qué foto es cada uno. */
export function WorkModePanel({ product }: { product: ProductView }) {
  const client = useQueryClient();
  const [busy, setBusy] = useState(false);
  const mode: WorkMode = product.physicalFacts?.workMode ?? (isWallLamp(product) ? "lampara_pared" : "normal");
  const photos = useQuery({
    queryKey: ["photos", product.id],
    queryFn: () => api<{ photos: { id: number; mime: string; size: number; role: PhotoRole }[] }>(`/api/productos/${product.id}/fotos`),
  });

  async function change(workMode: WorkMode) {
    setBusy(true);
    try {
      const facts = product.physicalFacts ?? { lengthCm: null, widthCm: null, heightCm: null, comparisonObject: null, mountingPoint: null, source: null };
      await api(`/api/productos/${product.id}`, { method: "PATCH", body: JSON.stringify({ physicalFacts: { ...facts, workMode } }) });
      await client.invalidateQueries({ queryKey: ["product", String(product.id)] });
      toast.success("Guardado.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "No se pudo guardar.");
    } finally {
      setBusy(false);
    }
  }

  const first = (role: PhotoRole) => photos.data?.photos.find((photo) => photo.role === role);
  const slots = [
    { label: "Apagado", role: "«Artículo»", photo: first("articulo"), Icon: LightbulbOff },
    { label: "Encendido", role: "«Encendido / funcionando»", photo: first("funcionamiento"), Icon: Lightbulb },
  ];
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-2 sm:max-w-sm">
        <Label htmlFor="work-mode">Cómo funciona</Label>
        <Select value={mode} disabled={busy} onValueChange={(value) => void change(value as WorkMode)}>
          <SelectTrigger id="work-mode" className="w-full data-[size=default]:h-10"><SelectValue /></SelectTrigger>
          <SelectContent>
            {Object.entries(MODE_LABELS).map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>
      {mode !== "normal" && photos.data ? (
        <ul className="flex flex-wrap gap-4">
          {slots.map(({ label, role, photo, Icon }) => (
            <li key={label} className="flex w-36 flex-col gap-2">
              {photo ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={`/api/fotos/${photo.id}`} alt={`Producto ${label.toLowerCase()}`} className="size-36 rounded-lg border object-cover" />
              ) : (
                <span className="grid size-36 place-items-center rounded-lg border border-dashed p-3 text-center text-sm text-muted-foreground">Falta: marca abajo una foto como {role}</span>
              )}
              <span className="flex items-center gap-1.5 text-sm font-medium"><Icon className="size-4" aria-hidden />{label}</span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
