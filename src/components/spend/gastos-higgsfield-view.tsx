"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, ChevronDown, ChevronRight, ImageOff } from "lucide-react";
import Link from "next/link";
import { Fragment, useState } from "react";
import { PageHeader } from "@/components/shell/page-header";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";
import type { GastoCuenta, GeneracionGasto, Periodo, CobroDeRecarga, RecargaResumen, ResumenGastos, TipoGasto } from "@/server/videos/gastos-higgsfield";

const ETIQUETA: Record<TipoGasto, string> = {
  imagen: "Imágenes",
  video: "Vídeo (clips)",
  mejora: "Mejoras",
  doblaje: "Doblajes",
  mockup: "Mockups",
  marca: "Imágenes de marca",
};
const TIPO_FILA: Record<TipoGasto, string> = { imagen: "Imagen", video: "Vídeo", mejora: "Mejora", doblaje: "Doblaje", mockup: "Mockup", marca: "Marca" };
const ESTADO: Record<string, string> = {
  intent: "Preparando",
  submitting: "Enviando",
  submitted: "Enviado",
  done: "Hecho",
  failed: "Falló",
  not_sent: "No enviado",
  unknown: "Desconocido",
  skipped: "Omitido",
};
const PERIODOS: Array<{ id: Periodo; label: string }> = [
  { id: "hoy", label: "Hoy" },
  { id: "7d", label: "7 días" },
  { id: "mes", label: "Mes" },
  { id: "rango", label: "Rango" },
];

const fmt = (n: number) => new Intl.NumberFormat("es-ES").format(n);
const fecha = (iso: string) => new Intl.DateTimeFormat("es-ES", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Madrid" }).format(new Date(iso));
const hoyISO = () => new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Madrid" });

function Cifra({ label, value, destacada }: { label: string; value: number; destacada?: boolean }) {
  return (
    <div className={cn("flex flex-col gap-1 rounded-lg border px-4 py-3", destacada && "bg-foreground/[0.04]")}>
      <span className="text-xs text-muted-foreground">{label}</span>
      <span className={cn("font-semibold tabular-nums", destacada ? "text-2xl" : "text-lg")}>{fmt(value)}</span>
    </div>
  );
}

function Miniatura({ src, alt }: { src: string | null; alt: string }) {
  if (!src) {
    return (
      <span className="flex size-12 shrink-0 items-center justify-center rounded-md bg-foreground/[0.06] text-muted-foreground">
        <ImageOff className="size-4" aria-hidden />
      </span>
    );
  }
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} alt={alt} loading="lazy" className="size-12 shrink-0 rounded-md object-cover" />;
}

function DetalleVideo({ videoId }: { videoId: number }) {
  const query = useQuery({
    queryKey: ["gastos-higgsfield", "video", videoId],
    queryFn: () => api<{ generaciones: GeneracionGasto[] }>(`/api/gastos-higgsfield/videos/${videoId}`),
  });
  if (query.isLoading) return <Skeleton className="m-3 h-20" />;
  if (query.isError || !query.data) return <p className="px-5 py-3 text-sm text-destructive">No se pudo cargar el detalle.</p>;
  const gens = query.data.generaciones;
  if (gens.length === 0) return <p className="px-5 py-3 text-sm text-muted-foreground">Sin generaciones.</p>;
  const rondas = [...new Set(gens.map((g) => g.ronda))];
  return (
    <div className="flex flex-col gap-3 bg-foreground/[0.02] px-5 py-3">
      {rondas.map((ronda) => (
        <div key={String(ronda)} className="flex flex-col gap-1.5">
          <h4 className="text-xs font-semibold text-muted-foreground">{ronda === null ? "Doblajes" : `Ronda ${ronda}`}</h4>
          <ul className="flex flex-col divide-y rounded-md border bg-background">
            {gens
              .filter((g) => g.ronda === ronda)
              .map((g) => (
                <li key={g.id} className="flex items-center gap-3 px-3 py-2">
                  <div className="flex gap-1">
                    {g.miniaturas.length > 0 ? (
                      g.miniaturas.slice(0, 4).map((id, i) =>
                        g.enlaces[i] ? (
                          <a key={id} href={g.enlaces[i].url} target="_blank" rel="noreferrer" title="Abrir en Higgsfield">
                            <Miniatura src={`/api/resultados/${id}/miniatura`} alt={`${TIPO_FILA[g.tipo]} ${g.kind}`} />
                          </a>
                        ) : (
                          <Miniatura key={id} src={`/api/resultados/${id}/miniatura`} alt={`${TIPO_FILA[g.tipo]} ${g.kind}`} />
                        ),
                      )
                    ) : (
                      <Miniatura src={null} alt="" />
                    )}
                  </div>
                  <div className="flex min-w-0 flex-1 flex-col">
                    <span className="text-sm font-medium">
                      {TIPO_FILA[g.tipo]} <span className="font-normal text-muted-foreground">· {g.kind}</span>
                    </span>
                    <span className="truncate text-xs text-muted-foreground">
                      {g.modelo ?? "modelo sin apuntar"} · {ESTADO[g.estado] ?? g.estado} · {fecha(g.fecha)}
                    </span>
                    {g.enlaces.length > 0 ? (
                      <span className="flex flex-wrap gap-x-3 text-xs">
                        {g.enlaces.map((e, i) => (
                          <a key={e.url} href={e.url} target="_blank" rel="noreferrer" className="text-primary underline underline-offset-2">
                            Abrir en Higgsfield{g.enlaces.length > 1 ? ` ${i + 1}` : ""}
                          </a>
                        ))}
                      </span>
                    ) : null}
                  </div>
                  <span className="text-right text-sm tabular-nums">
                    <span className="font-semibold">{fmt(g.creditos)}</span>
                    {g.presupuestado > 0 ? <span className="block text-xs text-muted-foreground">+{fmt(g.presupuestado)} sin cobrar</span> : null}
                  </span>
                </li>
              ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

const dia = (iso: string) => new Intl.DateTimeFormat("es-ES", { day: "numeric", month: "short", year: "numeric", timeZone: "Europe/Madrid" }).format(new Date(iso));

function useCobros(cuenta: string, recarga: string) {
  return useQuery({
    queryKey: ["gastos-higgsfield", "recarga", cuenta, recarga],
    queryFn: () => api<{ cobros: CobroDeRecarga[] }>(`/api/gastos-higgsfield/recargas?cuenta=${encodeURIComponent(cuenta)}&recarga=${encodeURIComponent(recarga)}`),
  });
}

/** Lo que suma la lista de cobros; tiene que ser lo cobrado en la recarga. */
const suma = (cobros: CobroDeRecarga[]) => Math.round(cobros.reduce((s, c) => s + c.creditos, 0) * 100) / 100;

function CobrosDeRecarga({ cuenta, r }: { cuenta: string; r: RecargaResumen }) {
  const query = useCobros(cuenta, r.id);
  if (query.isLoading) return <p className="text-xs text-muted-foreground">Leyendo todos los cobros de esta recarga en Higgsfield…</p>;
  if (query.isError || !query.data) return <p className="text-xs text-destructive">No se pudieron leer los cobros de esta recarga.</p>;
  const cobros = query.data.cobros;
  if (cobros.length === 0) return <p className="text-xs text-muted-foreground">Sin cobros en esta recarga.</p>;
  const app = cobros.filter((c) => c.deLaApp).reduce((s, c) => s + c.creditos, 0);
  const fuera = cobros.filter((c) => !c.deLaApp).reduce((s, c) => s + c.creditos, 0);
  return (
    <>
      <p className="mb-1 text-xs text-muted-foreground">
        {cobros.length} cobros · desde la app {fmt(app)} · fuera de la app (web de Higgsfield, Claude…) {fmt(fuera)}
        {r.devuelto > 0 ? ` · devuelto ${fmt(r.devuelto)}` : ""} · total gastado {fmt(Math.round((suma(cobros) - r.devuelto) * 100) / 100)}
      </p>
      {Math.abs(suma(cobros) - r.gastado) >= 0.05 ? (
        <p className="mb-1 text-xs font-medium text-destructive">La lista suma {fmt(suma(cobros))} y lo cobrado es {fmt(r.gastado)}.</p>
      ) : null}
      <ul className="divide-y">
        {cobros.map((c, k) => (
          <li key={`${c.fecha}-${k}`} className="flex items-baseline justify-between gap-3 py-1.5 text-xs">
            <span className="min-w-0">
              <span className="text-muted-foreground">{fecha(c.fecha)} · {c.modelo} · </span>
              {c.deLaApp ? (
                <>
                  <span className="font-medium">{c.titulo ?? "Sin vídeo"}</span>
                  {c.lote ? <span className="text-muted-foreground"> · {c.lote}</span> : null}
                  {c.kind ? <span className="text-muted-foreground"> · {c.kind}</span> : null}
                </>
              ) : (
                <>
                  <span className="font-medium">Fuera de la app</span>
                  {c.prompt ? <span className="text-muted-foreground"> · «{c.prompt}…»</span> : null}
                </>
              )}
              {c.enlace ? (
                <a href={c.enlace} target="_blank" rel="noreferrer" className="ml-2 text-primary underline underline-offset-2">
                  Abrir en Higgsfield
                </a>
              ) : null}
            </span>
            <span className="shrink-0 font-semibold tabular-nums">
              {fmt(c.creditos)}
              {c.total !== null ? <span className="font-normal text-muted-foreground"> de {fmt(c.total)} (el resto, de otra recarga)</span> : null}
            </span>
          </li>
        ))}
      </ul>
    </>
  );
}

/** Círculo verde: lo que queda de la recarga sobre su total. */
function Anillo({ queda, total }: { queda: number; total: number }) {
  const r = 52;
  const c = 2 * Math.PI * r;
  const parte = total > 0 ? Math.max(0, Math.min(1, queda / total)) : 0;
  return (
    <svg viewBox="0 0 128 128" className="size-36 shrink-0" role="img" aria-label={`Quedan ${fmt(queda)} de ${fmt(total)} créditos`}>
      <circle cx="64" cy="64" r={r} fill="none" strokeWidth="12" className="stroke-foreground/10" />
      <circle
        cx="64" cy="64" r={r} fill="none" strokeWidth="12" strokeLinecap="round" stroke="#22c55e"
        strokeDasharray={`${c * parte} ${c}`} transform="rotate(-90 64 64)"
      />
      <text x="64" y="62" textAnchor="middle" className="fill-foreground text-[22px] font-semibold tabular-nums">{fmt(Math.round(queda))}</text>
      <text x="64" y="82" textAnchor="middle" className="fill-muted-foreground text-[11px]">de {fmt(total)}</text>
    </svg>
  );
}

const neto = (r: RecargaResumen) => Math.round((r.gastado - r.devuelto) * 100) / 100;

function RecargaActiva({ cuenta, r, cuadra }: { cuenta: string; r: RecargaResumen; cuadra: boolean | null }) {
  const lista = useCobros(cuenta, r.id).data?.cobros;
  // En verde solo si coinciden las tres cuentas: la lista de cobros, lo gastado y el saldo de Higgsfield.
  const listaSuma = lista ? Math.abs(suma(lista) - r.gastado) < 0.05 : null;
  return (
    <div className="rounded-lg border border-[#22c55e]/40 bg-[#22c55e]/[0.04] p-3">
      <div className="flex flex-wrap items-center gap-4">
        <Anillo queda={r.restante} total={r.creditos} />
        <div className="flex min-w-0 flex-col gap-1 text-sm">
          <span className="font-semibold">{r.tipo} · {dia(r.fecha!)}</span>
          <span>Recargados <b className="tabular-nums">{fmt(r.creditos)}</b> · gastados <b className="tabular-nums">{fmt(neto(r))}</b> · quedan <b className="tabular-nums">{fmt(r.restante)}</b></span>
          <span className="text-xs text-muted-foreground">
            {r.cobros} cobros · cobrado {fmt(r.gastado)}{r.devuelto > 0 ? `, devuelto ${fmt(r.devuelto)}` : ""}
            {r.caducado > 0 ? ` · ${fmt(r.caducado)} caducados` : ""}
          </span>
          {cuadra === false || listaSuma === false ? (
            <span className="text-xs font-medium text-destructive">
              {listaSuma === false ? "No cuadra: la lista de cobros no suma lo gastado." : "No cuadra con el saldo de Higgsfield."}
            </span>
          ) : cuadra && listaSuma ? (
            <span className="text-xs font-medium text-[#16a34a]">Cuadra: los cobros suman lo gastado y coincide con el saldo de Higgsfield.</span>
          ) : null}
          {r.porModelo.length > 0 ? <span className="text-xs text-muted-foreground">{r.porModelo.slice(0, 6).map((m) => `${m.modelo} ${fmt(m.creditos)}`).join(" · ")}</span> : null}
        </div>
      </div>
      <div className="mt-3 border-t pt-2">
        <CobrosDeRecarga cuenta={cuenta} r={r} />
      </div>
    </div>
  );
}

function Recargas({ cuenta }: { cuenta: string }) {
  const [abierta, setAbierta] = useState<string | null>(null);
  const [historial, setHistorial] = useState(false);
  const query = useQuery({
    queryKey: ["gastos-higgsfield", "recargas", cuenta],
    queryFn: () => api<{ recargas: RecargaResumen[]; saldo: number | null; diferencia: number | null }>(`/api/gastos-higgsfield/recargas?cuenta=${encodeURIComponent(cuenta)}`),
  });
  if (query.isLoading) return <Skeleton className="mt-2 h-36" />;
  if (query.isError || !query.data) return <p className="mt-2 text-xs text-destructive">No se pudo leer el historial de recargas.</p>;
  if (query.data.recargas.length === 0) return <p className="mt-2 text-xs text-muted-foreground">Sin movimientos.</p>;
  const activas = query.data.recargas.filter((r) => r.tipo !== null && r.restante > 0);
  const pasadas = query.data.recargas.filter((r) => !activas.includes(r));
  const { saldo, diferencia } = query.data;
  const cuadra = diferencia === null ? null : Math.abs(diferencia) < 1;
  return (
    <div className="mt-2 flex flex-col gap-3">
      {activas.length === 0 ? <p className="text-xs text-muted-foreground">Ninguna recarga con saldo ahora mismo.</p> : activas.map((r) => <RecargaActiva key={r.id} cuenta={cuenta} r={r} cuadra={cuadra} />)}
      {saldo !== null && diferencia !== null ? (
        <p className={cn("text-xs", cuadra ? "text-[#16a34a]" : "text-destructive")}>
          Saldo que dice Higgsfield ahora: <b className="tabular-nums">{fmt(saldo)}</b>
          {cuadra
            ? " · cuadra con los movimientos"
            : ` · según los movimientos deberían quedar ${fmt(Math.round((saldo - diferencia) * 100) / 100)} (${fmt(Math.abs(diferencia))} ${diferencia < 0 ? "de menos" : "de más"} en Higgsfield)`}
        </p>
      ) : (
        <p className="text-xs text-muted-foreground">No se pudo leer el saldo de Higgsfield ahora mismo.</p>
      )}
      {pasadas.length > 0 ? (
        <div>
          <button type="button" className="flex items-center gap-1.5 text-sm font-semibold" aria-expanded={historial} onClick={() => setHistorial(!historial)}>
            {historial ? <ChevronDown className="size-4" aria-hidden /> : <ChevronRight className="size-4" aria-hidden />}
            Historial ({pasadas.length} recargas gastadas)
          </button>
          {historial ? (
            <ul className="mt-2 flex flex-col gap-2">
              {pasadas.map((r) => (
                <li key={r.id} className="rounded-md border">
                  <button type="button" className="flex w-full flex-col gap-0.5 px-3 py-2 text-left" aria-expanded={abierta === r.id} onClick={() => setAbierta(abierta === r.id ? null : r.id)}>
                    <span className="flex items-baseline justify-between gap-3">
                      <span className="flex items-center gap-1.5 text-sm font-medium">
                        {abierta === r.id ? <ChevronDown className="size-4 shrink-0" aria-hidden /> : <ChevronRight className="size-4 shrink-0" aria-hidden />}
                        {r.tipo ? `${r.tipo} · ${fmt(r.creditos)} créditos · ${dia(r.fecha!)}` : "Antes de la primera recarga del historial"}
                      </span>
                      <span className="text-sm font-semibold tabular-nums">{fmt(neto(r))} gastados</span>
                    </span>
                    <span className="ml-5.5 text-xs text-muted-foreground">
                      {r.cobros} cobros
                      {r.devuelto > 0 ? ` · cobrado ${fmt(r.gastado)}, devuelto ${fmt(r.devuelto)}` : ""}
                      {r.caducado > 0 ? ` · ${fmt(r.caducado)} caducados al renovar el plan` : ""}
                      {r.sinExplicar > 0 ? ` · ${fmt(r.sinExplicar)} que Higgsfield ya no tiene y no salen en ningún cobro` : ""}
                    </span>
                  </button>
                  {abierta === r.id ? (
                    <div className="border-t px-3 py-2">
                      <CobrosDeRecarga cuenta={cuenta} r={r} />
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function PorCuenta({ params }: { params: string }) {
  const query = useQuery({
    queryKey: ["gastos-higgsfield", "cuentas", params],
    queryFn: () => api<{ cuentas: GastoCuenta[] }>(`/api/gastos-higgsfield/cuentas?${params}`),
  });
  const total = query.data?.cuentas.reduce((sum, c) => sum + c.gastado, 0) ?? 0;
  return (
    <section className="panel overflow-hidden">
      <h2 className="flex items-baseline justify-between border-b px-5 py-3 text-sm font-semibold tracking-tight">
        <span>Por cuenta de Higgsfield</span>
        {query.data ? <span className="tabular-nums">{fmt(total)} créditos</span> : null}
      </h2>
      <p className="border-b px-5 py-2 text-xs text-muted-foreground">Gasto real que apunta cada cuenta en su historial de Higgsfield (todo lo gastado con ella, también fuera de la app).</p>
      {query.isLoading ? (
        <Skeleton className="m-4 h-24" />
      ) : query.isError || !query.data ? (
        <p className="px-5 py-4 text-sm text-destructive">No se pudo leer las cuentas.</p>
      ) : query.data.cuentas.length === 0 ? (
        <p className="px-5 py-4 text-sm text-muted-foreground">No hay cuentas de Higgsfield conectadas.</p>
      ) : (
        <ul className="divide-y">
          {query.data.cuentas.map((c) => (
            <li key={c.cuenta} className="flex flex-col gap-1 px-5 py-3">
              <div className="flex items-baseline justify-between gap-3">
                <span className="min-w-0 truncate text-sm font-medium">{c.cuenta}</span>
                <span className="text-sm font-semibold tabular-nums">{c.error ? "—" : fmt(c.gastado)}</span>
              </div>
              <span className="text-xs text-muted-foreground">
                {c.usan.length > 0 ? `La usa: ${c.usan.join(", ")}` : "Sin asignar"}
                {c.error ? ` · ${c.error}` : ` · ${c.movimientos} cobros${c.devuelto > 0 ? ` · ${fmt(c.devuelto)} devueltos` : ""}`}
              </span>
              {c.porModelo.length > 0 ? (
                <span className="text-xs text-muted-foreground">{c.porModelo.slice(0, 6).map((m) => `${m.modelo} ${fmt(m.creditos)}`).join(" · ")}</span>
              ) : null}
              {c.error ? null : <Recargas cuenta={c.cuenta} />}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function GastosHiggsfieldView() {
  const [periodo, setPeriodo] = useState<Periodo>("mes");
  const [desde, setDesde] = useState(hoyISO());
  const [hasta, setHasta] = useState(hoyISO());
  const [abierto, setAbierto] = useState<number | null>(null);
  const qc = useQueryClient();
  const params = new URLSearchParams({ periodo });
  if (periodo === "rango") {
    params.set("desde", desde);
    params.set("hasta", hasta);
  }
  const query = useQuery({
    queryKey: ["gastos-higgsfield", params.toString()],
    queryFn: () => api<ResumenGastos>(`/api/gastos-higgsfield?${params}`),
  });
  const visto = useMutation({
    mutationFn: (videoIds: number[]) => api("/api/gastos-higgsfield/avisos", { method: "POST", body: JSON.stringify({ videoIds }), headers: { "Content-Type": "application/json" } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["gastos-higgsfield"] }),
  });
  const data = query.data;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Gastos Higgsfield" />

      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Periodo">
        {PERIODOS.map((p) => (
          <Button key={p.id} size="sm" variant={periodo === p.id ? "default" : "outline"} aria-pressed={periodo === p.id} onClick={() => setPeriodo(p.id)}>
            {p.label}
          </Button>
        ))}
        {periodo === "rango" ? (
          <span className="flex items-center gap-2 text-sm">
            <input type="date" aria-label="Desde" value={desde} onChange={(e) => setDesde(e.target.value)} className="h-8 rounded-md border bg-background px-2" />
            <span className="text-muted-foreground">a</span>
            <input type="date" aria-label="Hasta" value={hasta} onChange={(e) => setHasta(e.target.value)} className="h-8 rounded-md border bg-background px-2" />
          </span>
        ) : null}
      </div>

      {query.isLoading ? (
        <Skeleton className="h-64" />
      ) : query.isError || !data ? (
        <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-3 text-sm">
          {query.error instanceof Error ? query.error.message : "No se pudieron cargar los gastos."}
        </p>
      ) : (
        <>
          {data.avisosNuevos.length > 0 ? (
            <section role="alert" className="flex flex-col gap-2 rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3">
              <p className="flex items-center gap-2 text-sm font-semibold text-destructive">
                <AlertTriangle className="size-4" aria-hidden />
                {data.avisosNuevos.length === 1 ? "Un vídeo ha pasado" : `${data.avisosNuevos.length} vídeos han pasado`} de {data.umbral} créditos
              </p>
              <ul className="text-sm">
                {data.avisosNuevos.map((a) => (
                  <li key={a.videoId}>
                    {a.titulo} · <span className="font-semibold tabular-nums">{fmt(a.creditos)} créditos</span>
                  </li>
                ))}
              </ul>
              <div>
                <Button size="sm" variant="outline" disabled={visto.isPending} onClick={() => visto.mutate(data.avisosNuevos.map((a) => a.videoId))}>
                  Visto
                </Button>
              </div>
            </section>
          ) : null}

          <section className="panel flex flex-col gap-4 p-5">
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4 lg:grid-cols-7">
              <Cifra label="Total gastado" value={data.total} destacada />
              {(Object.keys(ETIQUETA) as TipoGasto[]).map((t) => (
                <Cifra key={t} label={ETIQUETA[t]} value={data.porTipo[t]} />
              ))}
            </div>
            <p className="text-sm text-muted-foreground">
              Según lo que apunta la app de cada generación. Presupuestados sin cobrar todavía: <span className="font-semibold text-foreground tabular-nums">{fmt(data.presupuestado)}</span> créditos (enviados o en duda, aparte del total).
            </p>
          </section>

          <PorCuenta params={params.toString()} />

          <section className="panel overflow-hidden">
            <h2 className="border-b px-5 py-3 text-sm font-semibold tracking-tight">Por vídeo</h2>
            {data.videos.length === 0 ? (
              <p className="px-5 py-6 text-sm text-muted-foreground">Sin gasto en este periodo</p>
            ) : (
              <table className="w-full text-sm">
                <thead className="text-left text-xs text-muted-foreground">
                  <tr className="border-b">
                    <th className="px-5 py-2 font-medium">Vídeo</th>
                    <th className="px-3 py-2 font-medium max-md:hidden">Producto</th>
                    <th className="px-3 py-2 font-medium max-md:hidden">Persona</th>
                    <th className="px-3 py-2 font-medium max-md:hidden">Fecha</th>
                    <th className="px-5 py-2 text-right font-medium">Créditos</th>
                  </tr>
                </thead>
                <tbody>
                  {data.videos.map((v) => (
                    <Fragment key={v.videoId}>
                      <tr
                        className={cn("cursor-pointer border-b hover:bg-foreground/[0.03]", v.excede && "bg-destructive/[0.06]")}
                        onClick={() => setAbierto(abierto === v.videoId ? null : v.videoId)}
                      >
                        <td className="px-5 py-2.5">
                          <button type="button" className="flex items-center gap-1.5 text-left font-medium" aria-expanded={abierto === v.videoId}>
                            {abierto === v.videoId ? <ChevronDown className="size-4 shrink-0" aria-hidden /> : <ChevronRight className="size-4 shrink-0" aria-hidden />}
                            <span>{v.titulo}</span>
                          </button>
                          {v.lote ? (
                            <Link href={`/lotes/${v.loteId}`} onClick={(e) => e.stopPropagation()} className="ml-5.5 text-xs text-muted-foreground hover:underline">
                              {v.lote}
                            </Link>
                          ) : null}
                          {v.excede ? (
                            <span className="ml-5.5 mt-1 flex w-fit items-center gap-1 rounded-full bg-destructive px-2 py-0.5 text-xs font-semibold text-white">
                              <AlertTriangle className="size-3" aria-hidden />
                              Más de {data.umbral} créditos · {fmt(v.totalVideo)} en total
                            </span>
                          ) : null}
                        </td>
                        <td className="px-3 py-2.5 max-md:hidden">{v.producto}</td>
                        <td className="px-3 py-2.5 max-md:hidden">{v.persona}</td>
                        <td className="px-3 py-2.5 whitespace-nowrap text-muted-foreground max-md:hidden">{fecha(v.fecha)}</td>
                        <td className="px-5 py-2.5 text-right tabular-nums">
                          <span className={cn("font-semibold", v.excede && "text-destructive")}>{fmt(v.creditos)}</span>
                          {v.presupuestado > 0 ? <span className="block text-xs text-muted-foreground">+{fmt(v.presupuestado)} sin cobrar</span> : null}
                        </td>
                      </tr>
                      {abierto === v.videoId ? (
                        <tr className="border-b">
                          <td colSpan={5} className="p-0">
                            <DetalleVideo videoId={v.videoId} />
                          </td>
                        </tr>
                      ) : null}
                    </Fragment>
                  ))}
                </tbody>
              </table>
            )}
          </section>

          <section className="panel overflow-hidden">
            <h2 className="border-b px-5 py-3 text-sm font-semibold tracking-tight">Imágenes de producto (mockups y marca)</h2>
            {data.imagenesProducto.length === 0 ? (
              <p className="px-5 py-6 text-sm text-muted-foreground">Sin imágenes de producto en este periodo</p>
            ) : (
              <ul className="divide-y">
                {data.imagenesProducto.map((img) => (
                  <li key={img.id} className="flex items-center gap-3 px-5 py-2.5">
                    <Miniatura src={img.fotoId ? `/api/fotos/${img.fotoId}` : null} alt={`${img.detalle} de ${img.producto}`} />
                    <div className="flex min-w-0 flex-1 flex-col">
                      <span className="text-sm font-medium">
                        {img.detalle} <span className="font-normal text-muted-foreground">· {img.producto}</span>
                      </span>
                      <span className="text-xs text-muted-foreground">{fecha(img.fecha)}</span>
                    </div>
                    <span className="text-sm font-semibold tabular-nums">{fmt(img.creditos)}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
    </div>
  );
}
