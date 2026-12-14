"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { api, ApiError } from "@/lib/api";
import { VariantSelect, type VariantJson } from "./batch-fields";
import type { BatchRowJson } from "./labels";

type Props = {
  batchId: number;
  name: string;
  rows: BatchRowJson[];
  variantsOf: (productId: number) => VariantJson[] | undefined;
};

export function DuplicateBatch({ batchId, name, rows, variantsOf }: Props) {
  const router = useRouter();
  const client = useQueryClient();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [title, setTitle] = useState("");
  const [choices, setChoices] = useState<Record<number, (number | null)[]>>({});

  function change(videoId: number, variants: (number | null)[]) {
    setChoices(current => ({ ...current, [videoId]: variants }));
  }

  const items = rows.flatMap(row => (choices[row.id] ?? []).map(variantId => ({ videoId: row.id, variantId })));

  async function submit() {
    setBusy(true);
    setError("");
    try {
      const { batch } = await api<{ batch: { id: number } }>(`/api/lotes/${batchId}/duplicar`, {
        method: "POST",
        body: JSON.stringify({ name: title, items }),
      });
      void client.invalidateQueries({ queryKey: ["batches"] });
      router.push(`/lotes/${batch.id}`);
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.message : "No se pudo duplicar el lote.");
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={next => {
      if (busy) return;
      if (next) {
        setTitle(name.slice(0, 92).trimEnd() + " · copia");
        setChoices(Object.fromEntries(rows.map(row => [row.id, [row.variantId]])));
        setError("");
      }
      setOpen(next);
    }}>
      <DialogTrigger asChild><Button variant="outline">Duplicar lote</Button></DialogTrigger>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader><DialogTitle>Duplicar lote</DialogTitle></DialogHeader>
        <label className="grid gap-2">
          Nombre del lote nuevo
          <Input value={title} maxLength={100} disabled={busy} onChange={event => setTitle(event.target.value)} />
        </label>
        <fieldset disabled={busy} className="max-h-[50dvh] min-w-0 divide-y overflow-y-auto">
          {rows.map(row => {
            const selected = choices[row.id] ?? [];
            const variants = variantsOf(row.productId);
            const extra = variants?.find(v => !selected.includes(v.id));
            return (
              <div key={row.id} className="grid gap-2 py-3">
                <label className="flex items-center gap-2 font-medium">
                  <input type="checkbox" checked={selected.length > 0} onChange={event => change(row.id, event.target.checked ? [row.variantId] : [])} />
                  {row.productName} · {row.title}
                </label>
                {selected.length > 0 && (
                  <div className="grid gap-2 pl-5">
                    {!variants ? <span>Variantes no disponibles</span> : variants.length === 0 ? <span>Fotos de siempre</span> :
                      selected.map((value, index) => (
                        <div key={index} className="flex flex-wrap items-center gap-2">
                          <VariantSelect variants={variants} value={value} className="max-w-full"
                            onChange={id => change(row.id, selected.map((v, i) => i === index ? id : v))} />
                          {index === 1 ? (
                            <Button variant="ghost" size="sm" onClick={() => change(row.id, selected.slice(0, 1))}>Quitar copia</Button>
                          ) : selected.length === 1 ? (
                            <Button variant="ghost" size="sm" onClick={() => change(row.id, [...selected, extra?.id ?? null])}>+ otra variante</Button>
                          ) : null}
                        </div>
                      ))}
                  </div>
                )}
              </div>
            );
          })}
        </fieldset>
        {error && <p role="alert" className="text-destructive">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button variant="outline" disabled={busy} onClick={() => setOpen(false)}>Cancelar</Button>
          <Button disabled={busy || !title.trim() || !items.length} onClick={submit}>
            {busy ? "Duplicando…" : `Crear borrador (${items.length})`}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
