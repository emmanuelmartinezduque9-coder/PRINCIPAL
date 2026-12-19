"use client";

import { NO_SONG } from "@/lib/sin-cancion";
import { useQuery } from "@tanstack/react-query";
import { Check, Copy, Loader2, RotateCcw } from "lucide-react";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { KIND_LABELS } from "@/components/videos/brief-labels";
import { frameUrl } from "@/components/videos/labels";
import { ProductPicker } from "./batch-fields";
import type { ProductView } from "@/components/products/labels";
import type { AdaptationShot } from "@/lib/adaptation-shots";
import { api } from "@/lib/api";
import type { VideoKind } from "@/server/videos/brief";

export interface RegenerateChoice {
  productId: number;
  videoId: number;
  title: string;
  version: string;
  kind: VideoKind;
  hookSeconds: number;
  noSong: boolean;
}

interface ProductVideoJson {
  id: number;
  title: string;
  referenceStatus: string;
  kind: VideoKind;
  hookSeconds: number;
  audioMode: string;
  editStatus: string | null;
  updatedAt: string;
  creatorName: string | null;
  mine: boolean;
}

/**
 * «Regenerar un vídeo» (como el «Regenerar concepto» de Codex): elige un vídeo anterior de este
 * producto, de cualquier lote o suelto, y la tarjeta reutiliza su referencia ya preparada, su
 * desglose y su tipo. Se generan imagen, clip y montaje nuevos.
 */
export function RegeneratePicker({ productId, products, disabled, onPick }: { productId: number | null; products: ProductView[]; disabled: boolean; onPick: (choice: RegenerateChoice) => void }) {
  const [open, setOpen] = useState(false);
  const [chosenProductId, setChosenProductId] = useState<number | null>(null);
  const activeProductId = productId ?? chosenProductId;
  const videos = useQuery({
    queryKey: ["product-videos", activeProductId],
    queryFn: () => api<{ videos: ProductVideoJson[] }>(`/api/productos/${activeProductId}/videos`),
    enabled: open && activeProductId !== null,
  });
  const list = (videos.data?.videos ?? []).filter((video) => video.referenceStatus === "ready");
  return (
    <>
      <Button variant="ghost" className="h-9 gap-2 px-3 text-muted-foreground" disabled={disabled} onClick={() => { setChosenProductId(null); setOpen(true); }}>
        <RotateCcw data-icon="inline-start" />
        Regenerar un vídeo
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Regenerar un vídeo</DialogTitle>
            <DialogDescription>Usa la misma referencia; la imagen, el clip y el montaje salen nuevos.</DialogDescription>
          </DialogHeader>
          {productId === null ? <ProductPicker products={products} value={chosenProductId} onChange={setChosenProductId} /> : null}
          {activeProductId === null ? <p className="py-8 text-sm text-muted-foreground">Elige el producto para ver sus vídeos.</p> : videos.isError ? <p role="alert" className="text-sm text-destructive">{videos.error.message}</p> : videos.isLoading ? (
            <p className="flex items-center gap-2 py-8 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" aria-hidden />
              Cargando vídeos…
            </p>
          ) : list.length === 0 ? (
            <p className="py-8 text-sm text-muted-foreground">Este producto aún no tiene vídeos con la referencia preparada.</p>
          ) : (
            <ul className="grid max-h-[60vh] grid-cols-3 gap-3 overflow-y-auto sm:grid-cols-4" aria-label="Vídeos del producto">
              {list.map((video) => (
                <li key={video.id}>
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => {
                      if (disabled) return;
                      onPick({ productId: activeProductId!, videoId: video.id, title: video.title, version: video.updatedAt, kind: video.kind, hookSeconds: video.hookSeconds, noSong: video.audioMode === NO_SONG });
                      setOpen(false);
                    }}
                    className="group flex w-full flex-col gap-1.5 rounded-lg text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
                  >
                    <span className="relative block aspect-[9/16] overflow-hidden rounded-lg bg-muted ring-1 ring-foreground/10 transition-shadow group-hover:ring-2 group-hover:ring-brand">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={frameUrl(video.id, 0, video.updatedAt)} alt="" loading="lazy" className="absolute inset-0 size-full object-cover" />
                      {video.editStatus === "hecho" ? (
                        <Badge className="pointer-events-none absolute top-1.5 left-1.5 gap-1 bg-success px-1.5 text-[10px] text-white">
                          <Check aria-hidden />
                          Montado
                        </Badge>
                      ) : null}
                    </span>
                    <span className="truncate text-xs font-medium">{video.title}</span>
                    <span className="truncate text-[11px] text-muted-foreground">{KIND_LABELS[video.kind]?.short ?? video.kind}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}

export interface AdaptationChoice {
  targetProductId: number;
  shots?: string[];
  videoId: number;
  title: string;
  version: string;
  productId: number;
  variantId: number | null;
  account: string;
  tramos: string[];
  clipModel: string | null;
  snapshotSha256: string;
  sourceSongId: number | null;
  mechanics: { atencion?: string; expectativa?: string; ordenImprescindible?: string | string[] } | null;
}

interface AdaptationVideoJson extends ProductVideoJson {
  productId: number;
  variantId: number | null;
  account: string;
  thumbnail: string;
  clipModel: string | null;
}

interface AdaptationDetail {
  songId: number | null;
  clipModel: string | null;
  snapshotSha256: string;
  tramos: { kind: string; index: number }[];
  shots: AdaptationShot[];
  editVersion: number;
  mechanics: AdaptationChoice["mechanics"];
}

/** Usa el mismo selector y las mismas tarjetas; seleccionar tomas no crea jobs ni gasta créditos. */
export function AdaptationPicker({ productId, products, disabled, onPick }: { productId: number | null; products: ProductView[]; disabled: boolean; onPick: (choice: AdaptationChoice) => void }) {
  const [open, setOpen] = useState(false);
  const [targetProductId, setTargetProductId] = useState<number | null>(null);
  const destination = productId ?? targetProductId;
  const [selected, setSelected] = useState<AdaptationVideoJson | null>(null);
  const [tramos, setTramos] = useState<string[] | null>(null);
  const videos = useQuery({ queryKey: ["adaptation-videos"], queryFn: () => api<{ videos: AdaptationVideoJson[] }>("/api/videos/adaptacion"), enabled: open });
  const detail = useQuery({ queryKey: ["adaptation-source", selected?.id], queryFn: () => api<AdaptationDetail>(`/api/videos/${selected!.id}/adaptacion`), enabled: open && selected !== null });
  const chosen = tramos ?? detail.data?.shots.map((tramo) => tramo.kind) ?? [];
  return (
    <>
      <Button variant="ghost" className="h-9 gap-2 px-3 text-muted-foreground" disabled={disabled} onClick={() => { setSelected(null); setTramos(null); setTargetProductId(null); setOpen(true); }}>
        <Copy data-icon="inline-start" />Adaptar a otra cuenta
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Adaptar a otra cuenta</DialogTitle>
            <DialogDescription>Elige el vídeo de origen y los clips que quieres adaptar a la cuenta de destino.</DialogDescription>
          </DialogHeader>
          {selected ? (
            <div className="flex flex-col gap-4">
              <Button variant="ghost" className="self-start" onClick={() => { setSelected(null); setTramos(null); }}>Volver a los vídeos</Button>
              <p className="text-sm font-medium">{selected.account} · {selected.title}</p>
              {detail.isLoading ? <p role="status" className="text-sm text-muted-foreground">Cargando clips del montaje…</p> : detail.error ? <p role="alert" className="text-sm text-destructive">{detail.error.message}</p> : (
                <fieldset className="flex max-h-80 gap-3 overflow-auto">
                  <legend className="mb-2 text-sm text-muted-foreground">Clips en el orden del origen. Conserva al menos uno.</legend>
                  {detail.data?.shots.map((shot, index) => (
                    <label key={shot.kind} className="flex w-32 shrink-0 flex-col gap-2 rounded-lg border p-2 text-sm">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={`/api/videos/${selected.id}/adaptacion/fotograma?ms=${Math.floor((shot.startMs + shot.endMs) / 2)}&version=${detail.data!.editVersion}`} alt={`Plano del clip ${index + 1}`} loading="lazy" className="aspect-[9/16] w-full rounded object-cover" />
                      <span>Clip {index + 1}</span>
                      <span className="flex items-center gap-2">
                        <input aria-label={`Incluir clip ${index + 1}`} type="checkbox" checked={chosen.includes(shot.kind)} disabled={chosen.length === 1 && chosen.includes(shot.kind)} onChange={(event) => setTramos(detail.data!.shots.filter((item) => item.kind === shot.kind ? event.target.checked : chosen.includes(item.kind)).map((item) => item.kind))} />
                        Incluir
                      </span>
                    </label>
                  ))}
                </fieldset>
              )}
              {productId === null ? <div className="flex flex-col gap-2"><p className="text-sm font-medium">Producto de destino</p><ProductPicker products={products.filter((p) => p.id !== selected.productId)} value={targetProductId} onChange={setTargetProductId} /></div> : null}
              {destination === selected.productId ? <p role="alert" className="text-sm text-destructive">Elige un vídeo de otra cuenta para adaptarlo a este producto.</p> : null}
              <Button className="self-end" disabled={disabled || !detail.data || chosen.length === 0 || detail.isFetching || destination === null || destination === selected.productId} onClick={() => {
                onPick({ targetProductId: destination!, shots: chosen, videoId: selected.id, title: selected.title, version: selected.updatedAt, productId: selected.productId, variantId: selected.variantId, account: selected.account, tramos: detail.data!.tramos.map((tramo) => tramo.kind), clipModel: detail.data?.clipModel ?? selected.clipModel, snapshotSha256: detail.data!.snapshotSha256, sourceSongId: detail.data?.songId ?? null, mechanics: detail.data?.mechanics ?? null });
                setOpen(false);
              }}>Añadir al lote</Button>
            </div>
          ) : videos.isLoading ? <p role="status" className="flex items-center gap-2 py-8 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" aria-hidden />Cargando vídeos…</p> : videos.error ? <p role="alert" className="text-sm text-destructive">{videos.error.message}</p> : (videos.data?.videos.filter((video) => productId === null || video.productId !== productId).length ?? 0) === 0 ? <p className="py-8 text-sm text-muted-foreground">Todavía no hay vídeos aprobados para adaptar.</p> : (
            <ul className="grid max-h-[60vh] grid-cols-3 gap-3 overflow-y-auto sm:grid-cols-4" aria-label="Vídeos de todas tus cuentas">
              {videos.data?.videos.filter((video) => productId === null || video.productId !== productId).map((video) => (
                <li key={video.id}>
                  <button type="button" className="group flex w-full flex-col gap-1.5 rounded-lg text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50" onClick={() => { setSelected(video); setTramos(null); }}>
                    <span className="relative block aspect-[9/16] w-full overflow-hidden rounded-lg bg-muted ring-1 ring-foreground/10 group-hover:ring-2 group-hover:ring-brand">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={video.thumbnail || frameUrl(video.id, 0, video.updatedAt)} alt="" loading="lazy" className="absolute inset-0 size-full object-cover" />
                    </span>
                    <span className="w-full truncate text-xs font-medium">{video.title}</span>
                    <span className="w-full truncate text-[11px] text-muted-foreground">{video.account}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
