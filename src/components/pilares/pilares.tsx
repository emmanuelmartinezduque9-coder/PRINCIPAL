"use client";

import { useQuery } from "@tanstack/react-query";
import { MapPin, Music, Play, Type, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { songLabel, type SongJson } from "@/components/songs/labels";
import { SongList } from "@/components/songs/song-list";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { SaveToPhotos, useSavesToPhotos } from "@/components/videos/save-to-photos";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";

type Tipo = "texto" | "audio" | "sitio";
type Estado = "en_cola" | "leyendo" | "montando" | "hecho" | "fallido" | "en_lote";
export interface VideoJson {
  elemento: string;
  version: number;
  titulo: string;
  fecha: string;
  texto: string | null;
  cancion: string | null;
  /** Por qué no se puede hacer cada pilar; `null` = se puede. */
  motivos: Record<Tipo, string | null>;
}
export interface PilarJson {
  id: number;
  tipo: Tipo;
  cuenta: string;
  titulo: string;
  detalle: string;
  estado: Estado;
  error: string | null;
  elemento: string | null;
  version: number | null;
  loteId: number | null;
  fecha: string;
}
export interface PilaresJson {
  cuentas: Array<{ cuenta: string; videos: VideoJson[] }>;
  pilares: PilarJson[];
}

const TIPOS: Array<{ tipo: Tipo; nombre: string; icono: LucideIcon }> = [
  { tipo: "texto", nombre: "Texto", icono: Type },
  { tipo: "audio", nombre: "Audio", icono: Music },
  { tipo: "sitio", nombre: "Sitio", icono: MapPin },
];
const ESTADOS: Record<Estado, string> = {
  en_cola: "En cola",
  leyendo: "Leyendo el texto del enlace",
  montando: "Montando",
  hecho: "Hecho",
  fallido: "No ha salido",
  en_lote: "En su lote",
};
const ruta = "/api/pilares";
const archivo = (elemento: string, version: number) => `/api/conceptos/descargas?video=${elemento}:${version}`;
const enMarcha = (p: PilarJson) => p.estado === "en_cola" || p.estado === "leyendo" || p.estado === "montando";
const enviar = (datos: unknown) => api<{ id: number }>(ruta, { method: "POST", body: JSON.stringify(datos) });
const fallo = (e: unknown) => toast.error(e instanceof Error ? e.message : "No se pudo hacer el pilar.");
const dia = (fecha: string) => new Date(fecha).toLocaleDateString("es-ES");

/**
 * Pilares (Emmanuel, 02/01/2027): de un vídeo terminado sale otro igual que cambia una sola cosa, el texto, el audio o el
 * sitio. Se elige la cuenta, el vídeo y el pilar.
 */
export function Pilares() {
  const [hechos, ver] = useState(false);
  const consulta = useQuery({
    queryKey: ["pilares"],
    queryFn: () => api<PilaresJson>(ruta),
    refetchInterval: (q) => (q.state.data?.pilares.some(enMarcha) ? 5000 : 60_000),
  });
  const datos = consulta.data;
  const activos = datos?.pilares.filter(enMarcha).length ?? 0;
  return (
    <div className="min-w-0 space-y-6 pb-28 md:pb-8 [&_button]:min-h-11 [&_input]:min-h-11">
      <h1 className="text-2xl font-semibold tracking-tight">Pilares</h1>
      <div className="grid max-w-md grid-cols-2 gap-1 rounded-xl bg-muted p-1">
        {["Hacer un pilar", activos ? `Mis pilares (${activos} en marcha)` : "Mis pilares"].map((titulo, i) => (
          <Button key={i} variant={hechos === !!i ? "outline" : "ghost"} aria-pressed={hechos === !!i} className="h-auto px-1 whitespace-normal" onClick={() => ver(!!i)}>
            {titulo}
          </Button>
        ))}
      </div>
      {!datos ? (
        <p role={consulta.error ? "alert" : undefined}>{consulta.error?.message ?? "Buscando vídeos…"}</p>
      ) : hechos ? (
        <Lista pilares={datos.pilares} refrescar={() => void consulta.refetch()} />
      ) : (
        <Elegir cuentas={datos.cuentas} listo={() => { ver(true); void consulta.refetch(); }} />
      )}
    </div>
  );
}

function Portada({ elemento, version, className }: { elemento: string; version: number; className?: string }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={archivo(elemento, version) + "&portada=1"} loading="lazy" alt="" className={cn("absolute inset-0 size-full object-cover", className)} />
  );
}

function Elegir({ cuentas, listo }: { cuentas: PilaresJson["cuentas"]; listo: () => void }) {
  const [cuenta, filtrar] = useState(cuentas[0]?.cuenta ?? "");
  const [limite, ampliar] = useState(24);
  const [elegido, elegir] = useState<VideoJson>();
  const videos = cuentas.find((c) => c.cuenta === cuenta)?.videos ?? [];
  if (!cuentas.length) return <p>Todavía no hay vídeos terminados.</p>;
  return (
    <section className="space-y-4">
      <select
        className="h-11 w-full max-w-md min-w-0 rounded-lg border bg-background px-3 text-base"
        aria-label="Cuenta"
        value={cuenta}
        onChange={(e) => { filtrar(e.target.value); ampliar(24); }}
      >
        {cuentas.map((c) => <option key={c.cuenta} value={c.cuenta}>{`${c.cuenta} (${c.videos.length})`}</option>)}
      </select>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
        {videos.slice(0, limite).map((v) => (
          <button
            key={v.elemento}
            type="button"
            onClick={() => elegir(v)}
            className="flex min-w-0 flex-col overflow-hidden rounded-xl border bg-card text-left text-sm outline-none hover:border-foreground/30 focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            <span className="relative block aspect-[9/16] w-full shrink-0 bg-muted"><Portada elemento={v.elemento} version={v.version} /></span>
            <span className="block p-2.5 [overflow-wrap:anywhere]">
              <span className="line-clamp-2 font-semibold">{v.titulo}</span>
              <span className="block text-xs text-muted-foreground">{dia(v.fecha)}</span>
            </span>
          </button>
        ))}
      </div>
      {videos.length > limite && <Button variant="outline" onClick={() => ampliar(limite + 24)}>Ver más</Button>}
      <Dialog open={!!elegido} onOpenChange={(abierto) => { if (!abierto) elegir(undefined); }}>
        <DialogContent className="max-h-[90dvh] grid-cols-1 overflow-y-auto sm:max-w-2xl [&_button]:min-h-11 [&_input]:min-h-11 [&_input]:text-base [&_textarea]:text-base">
          {elegido && <Formulario key={elegido.elemento} video={elegido} listo={() => { elegir(undefined); listo(); }} />}
        </DialogContent>
      </Dialog>
    </section>
  );
}

function Formulario({ video, listo }: { video: VideoJson; listo: () => void }) {
  const [tipo, cambiar] = useState<Tipo>(() => TIPOS.find((t) => !video.motivos[t.tipo])?.tipo ?? "audio");
  const [conEnlace, usarEnlace] = useState(false);
  const [texto, escribir] = useState("");
  const [enlace, pegar] = useState("");
  const [sitio, describir] = useState("");
  const [cancion, ponerCancion] = useState<SongJson>();
  const [enviando, mandar] = useState(false);
  const [viendo, ver] = useState(false);
  const motivo = video.motivos[tipo];
  const cambio =
    tipo === "audio" ? cancion && { cancionId: cancion.id }
    : tipo === "sitio" ? sitio.trim() && { sitio: sitio.trim() }
    : conEnlace ? enlace.trim() && { enlace: enlace.trim() }
    : texto.trim() && { texto: texto.trim() };

  async function hacer() {
    if (!cambio || motivo || enviando) return;
    mandar(true);
    try {
      await enviar({ elemento: video.elemento, version: video.version, tipo, ...cambio });
      toast.success("Pilar en marcha.");
      listo();
    } catch (e) {
      fallo(e);
      mandar(false);
    }
  }

  return (
    <form className="grid min-w-0 gap-4 sm:grid-cols-[11rem_minmax(0,1fr)]" onSubmit={(e) => { e.preventDefault(); void hacer(); }}>
      <div className="flex min-w-0 gap-3 sm:block sm:space-y-2">
        {viendo ? (
          <video src={archivo(video.elemento, video.version)} playsInline controls autoPlay className="aspect-[9/16] w-28 shrink-0 self-start rounded-lg bg-black sm:w-full" />
        ) : (
          <button type="button" aria-label={"Ver " + video.titulo} onClick={() => ver(true)} className="relative grid aspect-[9/16] w-28 shrink-0 place-items-center self-start overflow-hidden rounded-lg bg-muted sm:w-full">
            <Portada elemento={video.elemento} version={video.version} />
            <Play className="relative size-11 rounded-full bg-black/50 p-3 text-white" aria-hidden />
          </button>
        )}
        <div className="min-w-0 pr-8 [overflow-wrap:anywhere] sm:pr-0">
          <DialogTitle>{video.titulo}</DialogTitle>
          <DialogDescription className="mt-1 whitespace-pre-line">
            {[video.texto && `Texto: ${video.texto}`, video.cancion && `Canción: ${video.cancion}`].filter(Boolean).join("\n") || dia(video.fecha)}
          </DialogDescription>
        </div>
      </div>
      <div className="min-w-0 space-y-4 sm:pt-6">
        <div role="group" aria-label="Qué cambia" className="grid grid-cols-3 gap-1 rounded-xl bg-muted p-1">
          {TIPOS.map(({ tipo: t, nombre, icono: Icono }) => (
            <Button key={t} type="button" variant={tipo === t ? "outline" : "ghost"} aria-pressed={tipo === t} className="px-1" onClick={() => cambiar(t)}>
              <Icono aria-hidden />{nombre}
            </Button>
          ))}
        </div>
        {motivo ? (
          <p className="rounded-lg bg-muted p-3 text-sm">{motivo}</p>
        ) : tipo === "texto" ? (
          <div className="space-y-3">
            <div role="group" aria-label="De dónde sale el texto" className="flex flex-wrap gap-2">
              <Button type="button" variant={conEnlace ? "outline" : "secondary"} aria-pressed={!conEnlace} onClick={() => usarEnlace(false)}>Escribirlo</Button>
              <Button type="button" variant={conEnlace ? "secondary" : "outline"} aria-pressed={conEnlace} onClick={() => usarEnlace(true)}>De un enlace</Button>
            </div>
            {conEnlace ? (
              <Input type="url" inputMode="url" aria-label="Enlace del vídeo con el texto" placeholder="https://www.instagram.com/reel/…" value={enlace} onChange={(e) => pegar(e.target.value)} />
            ) : (
              <Textarea aria-label="Texto nuevo" placeholder="Escribe el texto tal y como tiene que salir" rows={3} value={texto} onChange={(e) => escribir(e.target.value)} />
            )}
          </div>
        ) : tipo === "audio" ? (
          <div className="space-y-2">
            <p className="text-sm">{cancion ? <>Canción elegida: <strong>{songLabel(cancion)}</strong></> : "Elige la canción nueva"}</p>
            <SongList autoFocus={false} extras={[]} selected={cancion?.id ?? null} onPick={(s) => { if (typeof s !== "string") ponerCancion(s); }} className="max-h-72" />
          </div>
        ) : (
          <div className="space-y-2">
            <Textarea aria-label="Sitio nuevo" placeholder="Por ejemplo: en un garaje con las paredes claras" rows={3} value={sitio} onChange={(e) => describir(e.target.value)} />
            <p className="text-sm text-muted-foreground">Se graba otra vez en ese sitio. Primero verás la imagen para aprobarla.</p>
          </div>
        )}
        {!motivo && <Button type="submit" className="w-full" disabled={!cambio || enviando}>{enviando ? "Enviando…" : `Hacer el pilar de ${tipo}`}</Button>}
      </div>
    </form>
  );
}

function Lista({ pilares, refrescar }: { pilares: PilarJson[]; refrescar: () => void }) {
  const [activo, ver] = useState<number>();
  const fotos = useSavesToPhotos();
  if (!pilares.length) return <p>Todavía no has hecho ningún pilar.</p>;
  return (
    <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
      {pilares.map((p) => {
        const url = p.estado === "hecho" && p.elemento && p.version ? archivo(p.elemento, p.version) : null;
        return (
          <li key={p.id} className="flex min-w-0 gap-3 rounded-xl border bg-card p-3 text-sm">
            {url && activo === p.id ? (
              <video src={url} playsInline controls autoPlay className="aspect-[9/16] w-2/5 self-start rounded-lg bg-black" />
            ) : url ? (
              <button type="button" aria-label={"Ver " + p.titulo} onClick={() => ver(p.id)} className="relative grid aspect-[9/16] w-2/5 shrink-0 place-items-center self-start overflow-hidden rounded-lg bg-muted">
                <Portada elemento={p.elemento!} version={p.version!} />
                <Play className="relative size-11 rounded-full bg-black/50 p-3 text-white" aria-hidden />
              </button>
            ) : null}
            <div className="min-w-0 flex-1 space-y-1.5 [overflow-wrap:anywhere]">
              <p className="font-semibold">{p.titulo}</p>
              <p className="text-xs text-muted-foreground">{p.cuenta} · {dia(p.fecha)}</p>
              <p className="whitespace-pre-line"><span className="text-muted-foreground">{TIPOS.find((t) => t.tipo === p.tipo)?.nombre}: </span>{p.detalle}</p>
              <p role="status" className={cn("font-medium", p.estado === "fallido" && "text-destructive")}>{ESTADOS[p.estado]}</p>
              {p.error && <p>{p.error}</p>}
              {p.estado === "fallido" && (
                <Button variant="outline" onClick={async () => { try { await enviar({ reintentar: p.id }); refrescar(); } catch (e) { fallo(e); } }}>Reintentar</Button>
              )}
              {p.loteId && <Button variant="outline" asChild className="h-11"><Link href={`/lotes/${p.loteId}`}>Abrir el lote</Link></Button>}
              {url && (fotos ? (
                <SaveToPhotos label="Descargar" videos={[{ url: url + "&descargar=1", fileName: p.elemento + ".mp4" }]} />
              ) : (
                <Button asChild className="h-11"><a href={url + "&descargar=1"}>Descargar</a></Button>
              ))}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
