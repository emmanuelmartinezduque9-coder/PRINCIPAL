"use client";

import { useQuery } from "@tanstack/react-query";
import { Check, ExternalLink, Music, Pencil, Play, Plus } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { ProductCover } from "@/components/products/product-list";
import { SongList, NO_SONG_CHOICE } from "@/components/songs/song-list";
import { songLabel } from "@/components/songs/labels";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { api, type Serialized } from "@/lib/api";
import { NO_SONG, type SongChoice } from "@/lib/sin-cancion";
import type { panel } from "@/server/panel/muro";
import type { pedidosVisibles } from "@/server/panel/pedidos";
import { textoEncargo } from "./encargo";
import { Descargas } from "./descargas";

type Datos = Serialized<Awaited<ReturnType<typeof panel>>>;
type Concepto = Datos["conceptos"][number];
type Pedidos = Serialized<Awaited<ReturnType<typeof pedidosVisibles>>>;
type Eleccion = { id: number; nota: string; cancion: SongChoice; titulo: string };
type Borrador = { productoId: number; varianteId: number | null; tienda: string; nota: string; conceptos: Eleccion[]; clave: string };
const tiendas = ["La que mejor encaje", "Lidl", "Aldi", "Kaufland", "dm", "Action", "MediaMarkt", "Sephora", "Louis Vuitton"];
const tiendasFrancia = [tiendas[0], "Carrefour", "Lidl", "Aldi", "Leclerc", "Monoprix", "Action", "Fnac", "Sephora", "Louis Vuitton"];
const tiendasDe = (pais?: string) => pais === "FR" ? tiendasFrancia : tiendas;
const nombreTienda = (t: string) => t === tiendas[0] ? "La que encaje con el ángulo" : t;
const ruta = "/api/conceptos/panel";
const pedidos = "/api/conceptos/pedidos";
const enviar = <T,>(url: string, datos: unknown) => api<T>(url, { method: "POST", keepalive: url === ruta, body: JSON.stringify(datos) });
const selector = "block h-11 w-full min-w-0 rounded-lg border bg-background px-3 text-base";
const tactil = "[&_button]:min-h-11 [&_input]:min-h-11 [&_textarea]:text-base";
const fallo = (e: unknown) => toast.error(e instanceof Error ? e.message : "No se pudo guardar.");

export function Panel() {
  const [videos, ver] = useState(false);
  const consulta = useQuery({
    queryKey: ["panel-conceptos"], queryFn: () => api<Datos>(ruta),
    refetchInterval: q => q.state.data?.conceptos.some(c => c.estado === "descargando") ? 4000 : 60000
  });
  return <div className={"min-w-0 space-y-6 pb-40 md:pb-28 " + tactil}>
    <h1 className="text-2xl font-semibold tracking-tight">Conceptos</h1>
    <div className="grid max-w-md grid-cols-2 gap-1 rounded-xl bg-muted p-1">
      {["Testear producto", "Descargar vídeos"].map((titulo, i) =>
        <Button key={titulo} variant={videos === !!i ? "outline" : "ghost"} aria-pressed={videos === !!i}
          className="px-1" onClick={() => ver(!!i)}>{titulo}</Button>)}
    </div>
    {videos ? <Descargas /> : consulta.data ? <Testear key={consulta.data.usuario} datos={consulta.data}
      refrescar={() => void consulta.refetch()} /> : <p>{consulta.error?.message ?? "Cargando productos…"}</p>}
  </div>;
}

function inicial(datos: Datos, identificador: string): Borrador {
  try {
    const previo = JSON.parse(localStorage.getItem(identificador) || "null");
    const producto = datos.productos.find(p => p.id === previo?.productoId);
    if (producto && Array.isArray(previo?.conceptos)) {
      return { ...previo, varianteId: producto.variantes.some(v => v.id === previo.varianteId) ? previo.varianteId : null };
    }
  } catch { /* Safari puede bloquear el almacenamiento. */ }
  return { productoId: datos.productos[0]?.id ?? 0, varianteId: null, tienda: tiendas[0], nota: "", conceptos: [], clave: "" };
}

function Testear({ datos, refrescar }: { datos: Datos; refrescar: () => void }) {
  const identificador = "conceptos-v1-" + datos.usuario;
  const [b, cambiar] = useState(() => inicial(datos, identificador));
  const [angulos, escribir] = useState<Record<number, string>>({});
  const [grupo, filtrar] = useState("");
  const [reproduce, ver] = useState<number>();
  const [musica, elegir] = useState<number>();
  const [editor, editar] = useState<Concepto | null>();
  const [ocupado, ocupar] = useState(false);
  const [enviando, esperar] = useState(false);
  const [encargo, mostrarEncargo] = useState<{ texto: string; guardado: boolean }>();
  const bloqueo = useRef(false);
  const historial = useQuery({ queryKey: ["pedidos-panel", datos.usuario], queryFn: () => api<Pedidos>(pedidos) });
  const producto = datos.productos.find(x => x.id === b.productoId);
  const angulo = angulos[b.productoId] ?? producto?.angulo ?? "";
  const total = b.conceptos.length;
  const faltan = b.conceptos.filter(x => !x.cancion).length;
  const aviso = !producto ? "Elige producto" :
    !total ? "Elige conceptos" : b.conceptos.some(x => !datos.conceptos.some(c => c.id === x.id && c.estado === "listo")) ?
      "Quita los no disponibles" : faltan === 1 ? "Falta 1 canción" : faltan ? "Faltan " + faltan + " canciones" : "";
  const seleccion = b.conceptos.find(x => x.id === musica);
  const grupos = [...new Set(datos.conceptos.map(c => c.grupo).filter(Boolean))];
  function guardar(cambios: Partial<Borrador>) {
    const nuevo = { ...b, clave: "", ...cambios };
    cambiar(nuevo);
    try { localStorage.setItem(identificador, JSON.stringify(nuevo)); } catch { toast.error("No se pudo guardar la selección en este dispositivo."); }
  }
  function actualizar(id: number, cambios: Partial<Eleccion>) {
    guardar({ conceptos: b.conceptos.map(x => x.id === id ? { ...x, ...cambios } : x) });
  }
  const pendientes = useRef(new Map<number, ReturnType<typeof setTimeout>>());
  const cola = useRef(Promise.resolve());
  function modificar(texto: string) {
    const productoId = b.productoId;
    escribir({ ...angulos, [productoId]: texto });
    if (b.clave) guardar({});
    clearTimeout(pendientes.current.get(productoId));
    pendientes.current.set(productoId, setTimeout(() => {
      pendientes.current.delete(productoId);
      cola.current = cola.current.then(async () => {
        await enviar(ruta, { accion: "angulo", productoId, texto });
        refrescar();
      }).catch(e => { fallo(e); });
    }, 450));
  }
  useEffect(() => {
    const salir = () => {
      for (const [productoId, reloj] of pendientes.current) {
        clearTimeout(reloj);
        void enviar(ruta, { accion: "angulo", productoId, texto: angulos[productoId] }).catch(fallo);
      }
      pendientes.current.clear();
    };
    window.addEventListener("pagehide", salir);
    return () => window.removeEventListener("pagehide", salir);
  }, [angulos]);
  async function mutar(datos: unknown) {
    ocupar(true);
    try {
      await enviar(ruta, datos);
      editar(undefined);
      refrescar();
      return true;
    } catch (e) { fallo(e); return false; }
    finally { ocupar(false); }
  }
  async function reintentar(p: Pedidos[number]) {
    esperar(true);
    try {
      await enviar(pedidos, { reintentar: p.id });
      if (p.clave === b.clave) guardar({ conceptos: [], nota: "" });
      toast.success("Lote enviado.");
    } catch (e) { fallo(e); }
    finally { esperar(false); void historial.refetch(); }
  }
  async function crear(soloChat: boolean) {
    if (!producto || aviso || bloqueo.current || (!soloChat && !angulo.trim())) return;
    const texto = soloChat ? textoEncargo({
      producto: producto.nombre, variante: producto.variantes.find(v => v.id === b.varianteId)?.nombre,
      angulo, tienda: nombreTienda(b.tienda), nota: b.nota,
      conceptos: b.conceptos.map(x => {
        const c = datos.conceptos.find(c => c.id === x.id)!;
        return { nombre: c.nombre, url: c.url, nota: x.nota, cancion: x.titulo };
      }),
    }) : "";
    bloqueo.current = true;
    // Un reintento de copia nunca debe reanudar un lote de la app.
    const clave = b.clave && b.clave.startsWith("chat-") === soloChat ? b.clave
      : (soloChat ? "chat-" : "") + crypto.getRandomValues(new Uint32Array(4)).join("-");
    guardar({ clave });
    esperar(true);
    try {
      const pedido = await enviar<Pedidos[number]>(pedidos, { ...b, clave, angulo, soloChat });
      guardar({ conceptos: [], nota: "" });
      if (soloChat) mostrarEncargo({ texto, guardado: true });
      else toast.success(pedido.batchId ? "Lote enviado." : "Pedido guardado. Lo hace el chat.");
    } catch (e) {
      if (soloChat) mostrarEncargo({ texto, guardado: false });
      else fallo(e);
    } finally { bloqueo.current = false; esperar(false); void historial.refetch(); }
  }
  return <>
    {encargo && <DialogoEncargo {...encargo} cerrar={() => mostrarEncargo(undefined)} />}
    <fieldset disabled={enviando} className="min-w-0 space-y-5">
      <legend className="mb-2 font-semibold">Producto</legend>
      <div className="flex gap-3 overflow-x-auto px-1 py-1">
        {datos.productos.map(p => <button key={p.id} aria-pressed={p.id === b.productoId}
          className="w-24 shrink-0 overflow-hidden rounded-xl border text-sm aria-pressed:ring-2 aria-pressed:ring-primary"
          onClick={() => guardar({ productoId: p.id, varianteId: null, ...(tiendasDe(p.pais).includes(b.tienda) ? {} : { tienda: tiendas[0] }) })}>
          <ProductCover photoId={p.foto} className="aspect-square w-full" />
          <span className="block truncate p-2">{p.nombre}</span>
        </button>)}
        {!datos.productos.length && <p>No hay productos activos.</p>}
      </div>
      <div className="grid min-w-0 gap-3 text-sm md:grid-cols-2">
        <label className="min-w-0">Variante
          <select className={selector} value={b.varianteId ?? ""} onChange={e => guardar({ varianteId: Number(e.target.value) || null })}>
            <option value="">Principal</option>
            {producto?.variantes.map(v => <option key={v.id} value={v.id}>{v.nombre}</option>)}
          </select>
        </label>
        <label className="min-w-0">Tienda
          <select className={selector} value={b.tienda} onChange={e => guardar({ tienda: e.target.value })}>
            {tiendasDe(producto?.pais).map(t => <option key={t} value={t}>{nombreTienda(t)}</option>)}
          </select>
        </label>
        <label className="min-w-0 [overflow-wrap:anywhere]">Ángulo de {producto?.nombre ?? "venta"}
          <Textarea disabled={!producto} maxLength={2000} value={angulo} onChange={e => modificar(e.target.value)} placeholder="¿A quién va dirigido y dónde se usa?" />
        </label>
        <label>Nota para todos (opcional)
          <Textarea maxLength={2000} value={b.nota} onChange={e => guardar({ nota: e.target.value })} />
        </label>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-5">
        <Button variant="outline" onClick={() => editar(null)}><Plus />Añadir concepto</Button>
        <Button variant="ghost" disabled={!total} onClick={() => guardar({ conceptos: [] })}>Quitar todos</Button>
        <select aria-label="Grupo" value={grupo} onChange={e => filtrar(e.target.value)} className={selector + " sm:max-w-60"}>
          <option value="">Todos los grupos</option>{grupos.map(g => <option key={g}>{g}</option>)}
        </select>
      </div>
      {!datos.almacen && <p role="alert">Falta configurar el almacén de archivos.</p>}
      <div className="grid grid-cols-2 items-start gap-3 sm:grid-cols-3 xl:grid-cols-5">
        {datos.conceptos.filter(c => !grupo || c.grupo === grupo).map(c => {
          const elegido = b.conceptos.find(x => x.id === c.id);
          const url = ruta + "?id=" + c.id;
          const quitar = () => guardar({ conceptos: b.conceptos.filter(x => x.id !== c.id) });
          return <article key={c.id} className={"min-w-0 overflow-hidden rounded-xl border bg-card text-sm [overflow-wrap:anywhere] " + (elegido ? "ring-2 ring-primary" : "")}>
            {c.estado !== "listo" ? <div className="grid aspect-[9/16] place-content-center gap-2 bg-muted p-2 text-center">
              {c.error || "Descargando…"}
              {c.reintentar &&
                <Button disabled={ocupado} variant="outline" onClick={() => mutar({ accion: "reintentar", id: c.id })}>Reintentar</Button>}
            </div> : reproduce === c.id ?
              <video controls autoPlay playsInline src={url} className="aspect-[9/16] w-full bg-black object-contain" /> :
              <button disabled={!datos.almacen} aria-label={"Ver " + c.nombre} onClick={() => ver(c.id)} className="relative grid aspect-[9/16] w-full place-items-center bg-muted">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {c.portada && datos.almacen && <img alt="" loading="lazy" src={url + "&portada=1"} className="absolute inset-0 size-full object-cover" />}
                <Play className="relative size-11 rounded-full bg-black/50 p-3 text-white" />
              </button>}
            <div className="space-y-2 p-2.5">
              <h3 className="font-semibold">{c.nombre}</h3>
              {c.idea && <p className="line-clamp-5 text-muted-foreground" title={c.idea}>{c.idea}</p>}
              {c.original && <p className="text-xs text-muted-foreground">En el original venden {c.original}</p>}
              <div className="flex items-center justify-between">
                <a className="inline-flex min-h-11 items-center gap-1 text-xs underline" href={c.url} target="_blank" rel="noreferrer">Original <ExternalLink size={13} /></a>
                <Button size="icon" className="min-w-11" variant="ghost" aria-label={"Editar " + c.nombre} onClick={() => editar(c)}><Pencil /></Button>
              </div>
              {c.estado === "listo" && <Button className="w-full" variant={elegido ? "secondary" : "default"} disabled={!elegido && total >= 20}
                onClick={() => {
                  if (elegido) return quitar();
                  guardar({ conceptos: [...b.conceptos, { id: c.id, nota: "", cancion: null, titulo: "" }] });
                  ver(undefined); elegir(c.id);
                }}>{elegido ? <><Check />Quitar</> : "Elegir"}</Button>}
              {elegido && <>
                <Button variant="outline" className="w-full" onClick={() => { ver(undefined); elegir(c.id); }}>
                  <Music /><span className="truncate">{elegido.titulo || "Canción"}</span>
                </Button>
                <Textarea aria-label={"Cambios para " + c.nombre} placeholder="Cambios (opcional)" value={elegido.nota} maxLength={2000}
                  onChange={e => actualizar(c.id, { nota: e.target.value })} />
              </>}
            </div>
          </article>;
        })}
      </div>
    </fieldset>
    <Dialog open={!!seleccion} onOpenChange={abierto => { if (!abierto) elegir(undefined); }}>
      <DialogContent className={tactil + " grid-cols-1 sm:max-w-lg"}>
        <DialogTitle>Elige una canción</DialogTitle>
        {seleccion && <SongList autoFocus={false} extras={[NO_SONG_CHOICE]} selected={seleccion.cancion} onPick={s => {
          actualizar(seleccion.id, typeof s === "string" ? { cancion: NO_SONG, titulo: "Sin canción" } : { cancion: s.id, titulo: songLabel(s) });
          elegir(undefined);
        }} />}
      </DialogContent>
    </Dialog>
    <Dialog open={editor !== undefined} onOpenChange={abierto => { if (!abierto) editar(undefined); }}>
      <DialogContent className={tactil + " grid-cols-1"}>
        <DialogTitle>{editor ? "Editar concepto" : "Añadir concepto"}</DialogTitle>
        <form className="space-y-3" onSubmit={e => {
          e.preventDefault();
          void mutar({ ...Object.fromEntries(new FormData(e.currentTarget)), accion: editor ? "editar" : "crear", id: editor?.id });
        }}>
          {!editor && <label>Enlace del vídeo<Input name="url" required type="url" placeholder="https://…" /></label>}
          <label>Nombre<Input name="nombre" required defaultValue={editor?.nombre} maxLength={160} /></label>
          <label>Idea (opcional)<Textarea name="idea" defaultValue={editor?.idea} maxLength={3000} /></label>
          <label>Grupo (opcional)<Input name="grupo" defaultValue={editor?.grupo} maxLength={100} /></label>
          <div className="flex justify-between">
            <Button disabled={ocupado}>Guardar</Button>
            {editor && <Button type="button" disabled={ocupado} variant="destructive" onClick={async () => {
              if (await mutar({ accion: "archivar", id: editor.id })) guardar({ conceptos: b.conceptos.filter(x => x.id !== editor.id) });
            }}>Archivar</Button>}
          </div>
        </form>
      </DialogContent>
    </Dialog>
    <section className="space-y-3">
      <h2 className="font-semibold">Pedidos enviados</h2>
      {historial.error?.message}
      {historial.data?.length === 0 && <p>Aún no hay pedidos.</p>}
      {historial.data?.map(p => <div key={p.id} className="border-t py-3 text-sm [overflow-wrap:anywhere]">
        <strong>{p.producto}</strong> · {new Date(p.createdAt).toLocaleDateString("es-ES")} · {p.estado.replace("_", " ")}
        <p>{p.conceptos.map(x => x.nombre).join(", ")}</p>
        {p.error && <p role="alert" className="text-destructive">{p.error}</p>}
        {p.automatico && p.estado === "nuevo" && p.usuario === datos.usuario &&
          <Button disabled={enviando} variant="outline" className="mr-3" onClick={() => reintentar(p)}>Reintentar pedido</Button>}
        {p.batchId && <Link className="inline-flex min-h-11 items-center underline" href={"/lotes/" + p.batchId}>Ver lote {p.batchId}</Link>}
      </div>)}
    </section>
    <div className="fixed inset-x-0 bottom-[calc(4rem+1px+env(safe-area-inset-bottom))] z-30 border-t bg-background/95 p-3 backdrop-blur md:bottom-0 md:left-56 lg:left-60">
      <div className="mx-auto flex max-w-[1240px] flex-wrap items-center justify-between gap-2">
        <div aria-live="polite" className="text-sm"><strong>{total} de 20 elegidos</strong><p>{aviso || (!angulo.trim() && "Para crear en la app falta el ángulo")}</p></div>
        <Button disabled={!!aviso || enviando} className="min-h-11" onClick={() => crear(true)}>Copiar encargo</Button>
        <Button disabled={!!aviso || !angulo.trim() || enviando} variant="ghost"
          className="min-h-11 w-full text-muted-foreground sm:w-auto"
          onClick={() => crear(false)}>Crear vídeos en la app</Button>
      </div>
    </div>
  </>;
}

function DialogoEncargo({ texto, guardado, cerrar }: { texto: string; guardado: boolean; cerrar: () => void }) {
  const contenido = useRef<HTMLPreElement>(null);
  const [etiqueta, indicar] = useState("Copiar pedido");
  async function copiar() {
    try {
      await navigator.clipboard.writeText(texto);
      indicar("Copiado");
    } catch {
      const seleccion = window.getSelection();
      if (!contenido.current || !seleccion) return indicar("Copia el texto manualmente");
      const rango = document.createRange();
      rango.selectNodeContents(contenido.current);
      seleccion.removeAllRanges();
      seleccion.addRange(rango);
      indicar("Texto marcado: cópialo");
    }
  }
  return <Dialog open onOpenChange={abierto => { if (!abierto) cerrar(); }}>
    <DialogContent showCloseButton={false} className={tactil + " grid-cols-1 sm:max-w-lg"}>
      <DialogTitle>{guardado ? "Pedido guardado" : "Copia el pedido"}</DialogTitle>
      <p>{guardado ? "Copia el pedido y pégalo en el chat." : "No se ha podido guardar aquí. Cópialo y pégalo en el chat."}</p>
      <pre ref={contenido} tabIndex={0} className="max-h-[45dvh] select-text overflow-auto rounded-lg bg-muted p-3 font-sans text-base whitespace-pre-wrap [overflow-wrap:anywhere]">{texto}</pre>
      <div className="flex flex-col gap-2 sm:flex-row">
        <Button onClick={copiar} aria-live="polite">{etiqueta}</Button>
        <Button variant="ghost" onClick={cerrar}>Seguir eligiendo</Button>
      </div>
    </DialogContent>
  </Dialog>;
}
