"use client";

import { useQuery } from "@tanstack/react-query";
import { Play } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { SaveToPhotos, useSavesToPhotos } from "@/components/videos/save-to-photos";
import { api, type Serialized } from "@/lib/api";
import type { entregas } from "@/server/panel/descargas";

type Videos = Serialized<Awaited<ReturnType<typeof entregas>>>;
const ruta = "/api/conceptos/descargas";
const clave = (v: Videos[number]) => v.elemento + ":" + v.version;
const url = (v: Videos[number]) => ruta + "?video=" + clave(v);

function Descargar({ lista, texto, actualizar }: { lista: Videos; texto: string; actualizar: () => void }) {
  const fotos = useSavesToPhotos();
  // Fotos procesa grupos de ocho. La consulta puede cambiar entre dos aperturas de la hoja.
  const [fija, fijar] = useState<Videos>();
  if (!lista.length && !fija) return null;
  if (fotos) return <div className="min-w-0" onClickCapture={() => fijar(fija ?? lista)}>
    <SaveToPhotos className="h-auto min-h-11 max-w-full whitespace-normal" onFinish={() => { fijar(undefined); actualizar(); }} label={texto} videos={(fija ?? lista).map(v => ({ url: url(v) + "&descargar=1", fileName: v.elemento + ".mp4" }))} />
  </div>;
  return <form action={ruta} method="post" onSubmit={actualizar}>
    {lista.map(v => <input key={clave(v)} type="hidden" name="video" value={clave(v)} />)}
    <Button type="submit">{texto}</Button>
  </form>;
}

export function Descargas() {
  const [cuenta, filtrar] = useState("");
  const [limite, ampliar] = useState(24);
  const [marcados, marcar] = useState<string[]>([]);
  const [activo, ver] = useState("");
  const consulta = useQuery({ queryKey: ["panel-descargas"], queryFn: () => api<Videos>(ruta) });
  if (!consulta.data) return <p>{consulta.error?.message ?? "Buscando vídeos…"}</p>;
  const cuentas = [...new Set(consulta.data.map(v => v.cuenta))];
  const visibles = consulta.data.filter(v => !cuenta || v.cuenta === cuenta);
  const seleccion = visibles.filter(v => v.disponible && marcados.includes(clave(v)));
  const nuevos = visibles.filter(v => v.disponible && v.etiqueta);
  function actualizar() {
    for (const ms of [1000, 8000, 30000]) setTimeout(() => void consulta.refetch(), ms);
  }
  return <section className="space-y-4">
    <div className="flex flex-wrap items-center gap-2">
      <select className="h-11 min-w-0 max-w-full rounded-lg border bg-background px-3" aria-label="Producto o cuenta"
        value={cuenta} onChange={e => { filtrar(e.target.value); ampliar(24); marcar([]); ver(""); }}>
        <option value="">Todas las cuentas</option>{cuentas.map(c => {
          const sinBajar = consulta.data.filter(v => v.cuenta === c && v.disponible && v.etiqueta).length;
          return <option key={c} value={c}>{c}{sinBajar ? ` (${sinBajar} sin bajar)` : ""}</option>;
        })}
      </select>
      {/* De todas las cuentas juntas serían cientos de vídeos y varios GB: se bajan cuenta a cuenta. */}
      <Descargar key={"nuevos-" + cuenta} lista={cuenta || nuevos.length <= 24 ? nuevos : []} texto={nuevos.length === 1 ? "Descargar 1 nuevo" : "Descargar los " + nuevos.length + " nuevos"} actualizar={actualizar} />
    </div>
    {!visibles.length && <p>No hay vídeos terminados.</p>}
    {visibles.some(v => !v.disponible) && <p role="alert">Falta configurar el almacén para algunos archivos.</p>}
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
      {visibles.slice(0, limite).map(v => {
        const id = clave(v);
        return <article key={id} className="flex min-w-0 gap-3 rounded-xl border bg-card p-3 text-sm">
          {activo === id ? <video src={url(v)} playsInline controls autoPlay className="aspect-[9/16] w-2/5 self-start rounded-lg bg-black" /> :
            <button className="relative grid aspect-[9/16] w-2/5 shrink-0 place-items-center self-start overflow-hidden rounded-lg bg-muted"
              disabled={!v.disponible} aria-label={"Ver " + v.titulo} onClick={() => ver(id)}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {v.disponible && <img src={url(v) + "&portada=1"} loading="lazy" alt="" className="absolute inset-0 size-full object-cover" />}
              <Play className="relative size-11 rounded-full bg-black/50 p-3 text-white" />
            </button>}
          <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">
            <label className="flex min-h-11 items-center gap-2 font-semibold">
              <input type="checkbox" className="size-5 shrink-0" checked={marcados.includes(id)} disabled={!v.disponible}
                onChange={e => marcar(e.target.checked ? [...marcados, id] : marcados.filter(x => x !== id))} />
              {v.titulo}
            </label>
            <p className="text-xs text-muted-foreground">{v.cuenta} · {new Date(v.fecha).toLocaleDateString("es-ES")}</p>
            {v.etiqueta && <strong className="my-2 inline-block rounded-full bg-secondary px-2 py-1 text-xs">{v.etiqueta}</strong>}
            {v.nota && <p className="mb-2 text-destructive">Sin aprobar{v.nota !== "Sin aprobar" && " · " + v.nota}</p>}
            {v.disponible && <Descargar lista={[v]} texto="Descargar" actualizar={actualizar} />}
            {v.descripcion && <Button className="h-auto max-w-full whitespace-normal" variant="ghost" onClick={async () => {
              try { await navigator.clipboard.writeText(v.descripcion); toast.success("Descripción copiada."); }
              catch { toast.error("No se pudo copiar la descripción."); }
            }}>Copiar descripción</Button>}
          </div>
        </article>;
      })}
    </div>
    {visibles.length > limite && <Button variant="outline" onClick={() => ampliar(limite + 24)}>Ver más</Button>}
    {/* Los vídeos marcados se bajan juntos. La barra sigue a la vista al bajar por la lista (Emmanuel, 21/12/2026). */}
    {seleccion.length > 0 && <div className="sticky bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-20 flex justify-center md:bottom-4">
      <div className="flex max-w-full flex-wrap items-center justify-center gap-2 rounded-xl border bg-background/95 p-2 shadow-lg backdrop-blur">
        <Descargar key={"seleccion-" + cuenta} lista={seleccion} texto={seleccion.length === 1 ? "Descargar el vídeo marcado" : "Descargar los " + seleccion.length + " marcados juntos"} actualizar={actualizar} />
        <Button variant="ghost" onClick={() => marcar([])}>Quitar marcas</Button>
      </div>
    </div>}
  </section>;
}
