"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, ChevronDown, ChevronRight, ImageOff } from "lucide-react";
import Link from "next/link";
import { useMemo, useRef, useState } from "react";
import { PageHeader } from "@/components/shell/page-header";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/lib/api";
import { agruparCobros, sumaCobros, type GrupoCobros } from "@/lib/gastos-grupos";
import { cn } from "@/lib/utils";
import type { CobroDeRecarga, CobrosConVideos, CuentaHiggsfield, GastoPeriodo, Periodo, RecargaResumen, ResumenGastos } from "@/server/videos/gastos-higgsfield";

const PERIODOS: Array<{ id: Periodo; label: string }> = [
  { id: "hoy", label: "Hoy" },
  { id: "7d", label: "7 días" },
  { id: "mes", label: "Mes" },
  { id: "rango", label: "Rango" },
];
const KIND: Record<string, string> = {
  frame: "Imagen",
  clip: "Vídeo",
  upscale: "Mejora de calidad",
  limpieza: "Limpieza de textos (ya apagada)",
  mockup: "Mockup",
  marca: "Imagen de marca",
};
/** Los movimientos de la cuenta se leen del historial de Higgsfield: no se repite la lectura en cada clic. */
const FRESCO_MS = 60_000;

const fmt = (n: number) => new Intl.NumberFormat("es-ES", { useGrouping: "always" } as Intl.NumberFormatOptions).format(n);
const red = (n: number) => Math.round(n * 100) / 100;
const fecha = (iso: string) => new Intl.DateTimeFormat("es-ES", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Madrid" }).format(new Date(iso));
const dia = (iso: string) => new Intl.DateTimeFormat("es-ES", { day: "numeric", month: "short", year: "numeric", timeZone: "Europe/Madrid" }).format(new Date(iso));
const hoyISO = () => new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Madrid" });
const neto = (r: RecargaResumen) => red(r.gastado - r.devuelto);
const quienUsa = (c: CuentaHiggsfield) => (c.usan.length > 0 ? c.usan.join(", ") : "Sin asignar");

function useRecargas(cuenta: string) {
  return useQuery({
    queryKey: ["gastos-higgsfield", "recargas", cuenta],
    queryFn: () => api<{ recargas: RecargaResumen[]; saldo: number | null; diferencia: number | null }>(`/api/gastos-higgsfield/recargas?cuenta=${encodeURIComponent(cuenta)}`),
    staleTime: FRESCO_MS,
  });
}

const enCurso = (recargas: RecargaResumen[]) => recargas.filter((r) => r.tipo !== null && r.restante > 0);

/** Círculo verde: lo que queda de la recarga en curso sobre su total. */
function Anillo({ queda, total, className }: { queda: number; total: number; className?: string }) {
  const r = 54;
  const c = 2 * Math.PI * r;
  const parte = total > 0 ? Math.max(0, Math.min(1, queda / total)) : 0;
  return (
    <svg viewBox="0 0 128 128" className={cn("shrink-0", className)} role="img" aria-label={`Quedan ${fmt(queda)} de ${fmt(total)} créditos`}>
      <circle cx="64" cy="64" r={r} fill="none" strokeWidth="13" className="stroke-foreground/10" />
      {parte > 0 ? (
        <circle cx="64" cy="64" r={r} fill="none" strokeWidth="13" strokeLinecap={parte > 0.02 ? "round" : "butt"} stroke="#22c55e" strokeDasharray={`${c * parte} ${c}`} transform="rotate(-90 64 64)" />
      ) : null}
      <text x="64" y="73" textAnchor="middle" className="fill-foreground text-[26px] font-semibold tabular-nums">{Math.round(parte * 100)}%</text>
    </svg>
  );
}

function Miniatura({ id }: { id: number | null }) {
  if (id === null) {
    return (
      <span className="flex h-14 w-10 shrink-0 items-center justify-center rounded-md bg-foreground/[0.06] text-muted-foreground">
        <ImageOff className="size-4" aria-hidden />
      </span>
    );
  }
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={`/api/resultados/${id}/miniatura`} alt="" loading="lazy" className="h-14 w-10 shrink-0 rounded-md object-cover" />;
}

const Flecha = ({ abierta }: { abierta: boolean }) =>
  abierta ? <ChevronDown className="size-4 shrink-0 text-muted-foreground" aria-hidden /> : <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />;

// ─── Tarjetas de cuentas ─────────────────────────────────────────────────────────────────────────

function TarjetaCuenta({ c, elegida, onClick }: { c: CuentaHiggsfield; elegida: boolean; onClick: () => void }) {
  const query = useRecargas(c.cuenta);
  const activas = enCurso(query.data?.recargas ?? []);
  const total = activas.reduce((s, r) => s + r.creditos, 0);
  return (
    <button
      type="button"
      aria-pressed={elegida}
      onClick={onClick}
      className={cn("panel flex items-center gap-3 p-3 text-left transition-colors hover:bg-foreground/[0.03]", elegida && "bg-foreground/[0.05] ring-2 ring-primary")}
    >
      {query.isLoading ? <Skeleton className="size-16 shrink-0 rounded-full" /> : <Anillo queda={activas.reduce((s, r) => s + r.restante, 0)} total={total} className="size-16" />}
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-sm font-medium" title={c.cuenta}>{c.cuenta}</span>
        <span className="truncate text-xs text-muted-foreground">{quienUsa(c)}</span>
        <span className="mt-1 text-sm tabular-nums">
          <b>{c.saldo === null ? "Saldo sin leer" : fmt(c.saldo)}</b>
          {c.saldo !== null ? <span className="text-muted-foreground">{total > 0 ? ` de ${fmt(total)}` : " créditos"}</span> : null}
        </span>
        <span className="text-xs text-muted-foreground tabular-nums">
          {query.isLoading ? "Leyendo lo gastado…" : query.isError ? "No se pudo leer lo gastado" : activas.length > 0 ? `${fmt(red(activas.reduce((s, r) => s + neto(r), 0)))} gastados de la recarga` : "Sin recarga en curso"}
        </span>
      </span>
    </button>
  );
}

// ─── Cobros por vídeo ────────────────────────────────────────────────────────────────────────────

function Cobro({ c }: { c: CobroDeRecarga }) {
  const [base, n] = (c.kind ?? "").split(":");
  return (
    <li className="flex items-start justify-between gap-3 py-2 text-sm">
      <span className="flex min-w-0 flex-col">
        <span>
          {c.kind ? `${KIND[base] ?? c.kind}${n ? ` ${n}` : ""} · ` : ""}
          <span className="text-muted-foreground">{c.modelo}</span>
        </span>
        {c.prompt ? <span className="truncate text-xs text-muted-foreground">«{c.prompt}…»</span> : null}
        <span className="text-xs text-muted-foreground">
          {fecha(c.fecha)}
          {c.enlace ? (
            <a href={c.enlace} target="_blank" rel="noreferrer" className="ml-2 text-primary underline underline-offset-2">
              Abrir en Higgsfield
            </a>
          ) : null}
        </span>
      </span>
      <span className="shrink-0 text-right font-semibold tabular-nums">
        {fmt(c.creditos)}
        {c.total !== null ? <span className="block text-xs font-normal text-muted-foreground">de {fmt(c.total)}; el resto, de otra recarga</span> : null}
      </span>
    </li>
  );
}

function Grupo({ g }: { g: GrupoCobros }) {
  const [abierto, setAbierto] = useState(false);
  const v = g.video;
  const veces = g.cobros.length === 1 ? "1 cobro" : `${g.cobros.length} cobros`;
  return (
    <li>
      <button type="button" aria-expanded={abierto} onClick={() => setAbierto(!abierto)} className="flex w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-foreground/[0.03]">
        <Flecha abierta={abierto} />
        <Miniatura id={v?.miniatura ?? null} />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-sm font-medium">{g.titulo}{v ? <span className="font-normal text-muted-foreground"> · {v.producto}</span> : null}</span>
          <span className="truncate text-xs text-muted-foreground">
            {veces}
            {v ? ` · ${v.persona}${v.lote ? ` · ${v.lote}` : ""}` : g.tipo === "fuera" ? " · web de Higgsfield, Claude…" : ""}
          </span>
          {v?.excede ? <span className="text-xs font-medium text-destructive">{fmt(v.totalVideo)} créditos en total</span> : null}
        </span>
        <span className="text-base font-semibold tabular-nums">{fmt(g.total)}</span>
      </button>
      {abierto ? (
        <div className="border-t bg-foreground/[0.02] px-4 py-1 sm:pl-12">
          {v?.loteId ? (
            <Link href={`/lotes/${v.loteId}`} className="inline-block py-1 text-xs text-primary underline underline-offset-2">
              Ver el lote
            </Link>
          ) : null}
          <ul className="divide-y">
            {g.cobros.map((c, i) => (
              <Cobro key={`${c.fecha}-${i}`} c={c} />
            ))}
          </ul>
        </div>
      ) : null}
    </li>
  );
}

const PRIMEROS = 15;

/** Los cobros agrupados por vídeo. El pie suma lo mismo que el total de arriba. */
function PorVideo({ datos, cobrado, devuelto }: { datos: CobrosConVideos; cobrado: number; devuelto: number }) {
  const [todos, setTodos] = useState(false);
  const grupos = useMemo(() => agruparCobros(datos.cobros, datos.videos), [datos]);
  const suma = sumaCobros(datos.cobros);
  if (grupos.length === 0) return <p className="px-4 py-6 text-sm text-muted-foreground">Sin cobros.</p>;
  return (
    <>
      {datos.identificando ? <p role="status" className="border-b px-4 py-2 text-xs text-muted-foreground">Buscando de qué vídeo es cada cobro…</p> : null}
      <ul className="divide-y">
        {(todos ? grupos : grupos.slice(0, PRIMEROS)).map((g) => (
          <Grupo key={g.id} g={g} />
        ))}
      </ul>
      {!todos && grupos.length > PRIMEROS ? (
        <button type="button" onClick={() => setTodos(true)} className="w-full border-t px-4 py-2.5 text-sm font-medium text-primary hover:bg-foreground/[0.03]">
          Ver los {grupos.length - PRIMEROS} restantes ({fmt(red(grupos.slice(PRIMEROS).reduce((s, g) => s + g.total, 0)))} créditos)
        </button>
      ) : null}
      <dl className="flex flex-col gap-1 border-t px-4 py-3 text-sm tabular-nums">
        <div className="flex justify-between"><dt className="text-muted-foreground">{datos.cobros.length} cobros</dt><dd>{fmt(suma)}</dd></div>
        {devuelto > 0 ? <div className="flex justify-between"><dt className="text-muted-foreground">Devuelto por Higgsfield</dt><dd>−{fmt(devuelto)}</dd></div> : null}
        <div className="flex justify-between font-semibold"><dt>Gastado</dt><dd>{fmt(red(suma - devuelto))}</dd></div>
      </dl>
      {Math.abs(suma - cobrado) >= 0.05 ? <p className="border-t px-4 py-2 text-sm font-medium text-destructive">Los cobros suman {fmt(suma)} y lo cobrado es {fmt(cobrado)}.</p> : null}
    </>
  );
}

// ─── Recargas ────────────────────────────────────────────────────────────────────────────────────

function FilaRecarga({ cuenta, r }: { cuenta: string; r: RecargaResumen }) {
  const [abierta, setAbierta] = useState(false);
  const query = useQuery({
    queryKey: ["gastos-higgsfield", "recarga", cuenta, r.id],
    queryFn: () => api<CobrosConVideos>(`/api/gastos-higgsfield/recargas?cuenta=${encodeURIComponent(cuenta)}&recarga=${encodeURIComponent(r.id)}`),
    enabled: abierta,
    staleTime: FRESCO_MS,
    refetchInterval: (q) => (q.state.data?.identificando ? 5000 : false),
  });
  const notas = [
    r.tipo !== null && r.restante > 0 ? `quedan ${fmt(r.restante)}` : null,
    r.devuelto > 0 ? `cobrado ${fmt(r.gastado)}, devuelto ${fmt(r.devuelto)}` : null,
    r.caducado > 0 ? `${fmt(r.caducado)} caducados al renovar el plan` : null,
    r.sinExplicar > 0 ? `${fmt(r.sinExplicar)} que Higgsfield ya no tiene y no salen en ningún cobro` : null,
  ].filter(Boolean);
  return (
    <li>
      <button type="button" aria-expanded={abierta} onClick={() => setAbierta(!abierta)} className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-foreground/[0.03]">
        <Flecha abierta={abierta} />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="text-sm font-medium">{r.tipo ? `${r.tipo} · ${fmt(r.creditos)}` : "Antes de la primera recarga"}</span>
          <span className="text-xs text-muted-foreground">{[r.fecha ? dia(r.fecha) : null, ...notas].filter(Boolean).join(" · ")}</span>
        </span>
        <span className="text-right text-sm font-semibold tabular-nums">{fmt(neto(r))}<span className="block text-xs font-normal text-muted-foreground">gastados</span></span>
      </button>
      {abierta ? (
        <div className="border-t bg-foreground/[0.02]">
          {query.isLoading ? (
            <p className="px-4 py-4 text-sm text-muted-foreground">Leyendo los cobros en Higgsfield…</p>
          ) : query.isError || !query.data ? (
            <p className="px-4 py-4 text-sm text-destructive">No se pudieron leer los cobros de esta recarga.</p>
          ) : (
            <PorVideo datos={query.data} cobrado={r.gastado} devuelto={r.devuelto} />
          )}
        </div>
      ) : null}
    </li>
  );
}

// ─── Una cuenta ──────────────────────────────────────────────────────────────────────────────────

interface Filtro {
  periodo: Periodo;
  desde: string;
  hasta: string;
}

function Saldo({ c }: { c: CuentaHiggsfield }) {
  const query = useRecargas(c.cuenta);
  const datos = query.data;
  const activas = enCurso(datos?.recargas ?? []);
  const creditos = activas.reduce((s, r) => s + r.creditos, 0);
  const queda = red(activas.reduce((s, r) => s + r.restante, 0));
  const gastado = red(activas.reduce((s, r) => s + neto(r), 0));
  const listaSuma = activas.every((r) => Math.abs(r.sumaCobros - r.gastado) < 0.05);
  const diferencia = datos?.diferencia ?? null;
  return (
    <div className="flex items-center gap-4 p-4 sm:gap-6 sm:p-5">
      {query.isLoading ? <Skeleton className="size-24 shrink-0 rounded-full sm:size-32" /> : <Anillo queda={queda} total={creditos} className="size-24 sm:size-32" />}
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <h2 className="truncate text-base font-semibold">{c.cuenta}</h2>
        <p className="truncate text-sm text-muted-foreground">{quienUsa(c)}</p>
        {query.isLoading ? (
          <p className="text-sm text-muted-foreground">Leyendo los movimientos de la cuenta…</p>
        ) : query.isError || !datos ? (
          <p className="text-sm text-destructive">No se pudieron leer los movimientos de esta cuenta.</p>
        ) : (
          <>
            <p className="text-sm tabular-nums">
              {activas.length > 0 ? (
                <>Quedan <b>{fmt(queda)}</b> de {fmt(creditos)} · gastados <b>{fmt(gastado)}</b></>
              ) : (
                "Sin recarga en curso"
              )}
            </p>
            {diferencia === null || datos.saldo === null ? (
              <p className="text-xs text-muted-foreground">No se pudo leer el saldo de Higgsfield ahora mismo.</p>
            ) : !listaSuma ? (
              <p className="text-xs font-medium text-destructive">No cuadra: los cobros no suman lo gastado.</p>
            ) : Math.abs(diferencia) < 1 ? (
              <p className="text-xs font-medium text-[#16a34a]">Cuadra con el saldo de Higgsfield ({fmt(datos.saldo)}).</p>
            ) : (
              <p className="text-xs font-medium text-destructive">
                Higgsfield dice {fmt(datos.saldo)}: {fmt(Math.abs(diferencia))} {diferencia < 0 ? "menos" : "más"} de lo que sale de los movimientos.
              </p>
            )}
          </>
        )}
      </div>
    </div>
  );
}

function Cuenta({ c, filtro, onFiltro }: { c: CuentaHiggsfield; filtro: Filtro; onFiltro: (f: Filtro) => void }) {
  const [recargas, setRecargas] = useState(false);
  const lista = useRecargas(c.cuenta).data?.recargas ?? [];
  const params = new URLSearchParams({ cuenta: c.cuenta, periodo: filtro.periodo });
  if (filtro.periodo === "rango") {
    params.set("desde", filtro.desde);
    params.set("hasta", filtro.hasta);
  }
  const query = useQuery({
    queryKey: ["gastos-higgsfield", "cuenta", params.toString()],
    queryFn: () => api<GastoPeriodo>(`/api/gastos-higgsfield/cuentas?${params}`),
    staleTime: FRESCO_MS,
    refetchInterval: (q) => (q.state.data?.identificando ? 5000 : false),
  });
  const datos = query.data;
  const mayor = datos?.porModelo[0]?.creditos ?? 0;
  return (
    <div className="flex flex-col gap-4">
      <section className="panel overflow-hidden">
        <Saldo c={c} />
        <div className="flex flex-wrap items-center gap-2 border-t px-4 py-3 sm:px-5" role="group" aria-label={`Periodo de ${c.cuenta}`}>
          {PERIODOS.map((p) => (
            <Button key={p.id} size="sm" variant={filtro.periodo === p.id ? "default" : "outline"} aria-pressed={filtro.periodo === p.id} onClick={() => onFiltro({ ...filtro, periodo: p.id })}>
              {p.label}
            </Button>
          ))}
          {filtro.periodo === "rango" ? (
            <span className="flex items-center gap-2 text-sm">
              <input type="date" aria-label="Desde" value={filtro.desde} onChange={(e) => onFiltro({ ...filtro, desde: e.target.value })} className="h-8 rounded-md border bg-background px-2" />
              <span className="text-muted-foreground">a</span>
              <input type="date" aria-label="Hasta" value={filtro.hasta} onChange={(e) => onFiltro({ ...filtro, hasta: e.target.value })} className="h-8 rounded-md border bg-background px-2" />
            </span>
          ) : null}
        </div>
        <div className="border-t px-4 py-4 sm:px-5">
          {query.isLoading ? (
            <Skeleton className="h-28" />
          ) : query.isError || !datos ? (
            <p role="alert" className="text-sm text-destructive">{query.error instanceof Error ? query.error.message : "No se pudo leer el gasto de esta cuenta."}</p>
          ) : (
            <div className="grid gap-4 md:grid-cols-[14rem_1fr]">
              <div>
                <p className="text-sm text-muted-foreground">Gastado</p>
                <p className="text-3xl font-semibold tabular-nums">{fmt(datos.gastado)}</p>
                {datos.devuelto > 0 ? <p className="text-xs text-muted-foreground tabular-nums">{fmt(datos.cobrado)} cobrados − {fmt(datos.devuelto)} devueltos</p> : null}
              </div>
              {datos.porModelo.length > 0 ? (
                <ul className="flex flex-col gap-2" aria-label="Cobrado por modelo">
                  {datos.porModelo.map((m) => (
                    <li key={m.modelo} className="flex flex-col gap-1 text-sm">
                      <span className="flex justify-between gap-3">
                        <span className="truncate">{m.modelo}</span>
                        <span className="font-medium tabular-nums">{fmt(m.creditos)}</span>
                      </span>
                      <span className="h-1.5 overflow-hidden rounded-full bg-foreground/[0.07]" aria-hidden>
                        <span className="block h-full rounded-full bg-primary" style={{ width: `${mayor > 0 ? Math.max(1, (m.creditos / mayor) * 100) : 0}%` }} />
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted-foreground">Sin gasto en este periodo.</p>
              )}
            </div>
          )}
        </div>
      </section>

      <section className="panel overflow-hidden">
        <h3 className="border-b px-4 py-3 text-sm font-semibold">En qué se ha gastado</h3>
        {query.isLoading ? (
          <p className="px-4 py-6 text-sm text-muted-foreground">Leyendo los cobros en Higgsfield…</p>
        ) : datos ? (
          <PorVideo key={params.toString()} datos={datos} cobrado={datos.cobrado} devuelto={datos.devuelto} />
        ) : null}
      </section>

      <section className="panel overflow-hidden">
        <button type="button" aria-expanded={recargas} onClick={() => setRecargas(!recargas)} className="flex w-full items-center gap-2 px-4 py-3 text-left text-sm font-semibold hover:bg-foreground/[0.03]">
          <Flecha abierta={recargas} />
          Recargas e historial
          {lista.length > 0 ? <span className="ml-auto font-normal text-muted-foreground">{lista.length}</span> : null}
        </button>
        {recargas ? (
          lista.length > 0 ? (
            <ul className="divide-y border-t">
              {lista.map((r) => (
                <FilaRecarga key={r.id} cuenta={c.cuenta} r={r} />
              ))}
            </ul>
          ) : (
            <p className="border-t px-4 py-4 text-sm text-muted-foreground">Todavía no hay recargas leídas.</p>
          )
        ) : null}
      </section>
    </div>
  );
}

// ─── Aviso de vídeos caros ───────────────────────────────────────────────────────────────────────

function Avisos() {
  const qc = useQueryClient();
  const query = useQuery({ queryKey: ["gastos-higgsfield", "avisos"], queryFn: () => api<ResumenGastos>("/api/gastos-higgsfield?periodo=hoy") });
  const visto = useMutation({
    mutationFn: (videoIds: number[]) => api("/api/gastos-higgsfield/avisos", { method: "POST", body: JSON.stringify({ videoIds }), headers: { "Content-Type": "application/json" } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["gastos-higgsfield", "avisos"] }),
  });
  const nuevos = query.data?.avisosNuevos ?? [];
  if (!query.data || nuevos.length === 0) return null;
  return (
    <section role="alert" className="flex flex-col gap-2 rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3">
      <p className="flex items-center gap-2 text-sm font-semibold text-destructive">
        <AlertTriangle className="size-4" aria-hidden />
        {nuevos.length === 1 ? "Un vídeo ha pasado" : `${nuevos.length} vídeos han pasado`} de {query.data.umbral} créditos
      </p>
      <ul className="text-sm">
        {nuevos.map((a) => (
          <li key={a.videoId}>
            {a.titulo} · <span className="font-semibold tabular-nums">{fmt(a.creditos)} créditos</span>
          </li>
        ))}
      </ul>
      <div>
        <Button size="sm" variant="outline" disabled={visto.isPending} onClick={() => visto.mutate(nuevos.map((a) => a.videoId))}>
          Visto
        </Button>
      </div>
    </section>
  );
}

export function GastosHiggsfieldView() {
  const [elegida, setElegida] = useState<string | null>(null);
  // Cada cuenta recuerda su propio periodo.
  const [filtros, setFiltros] = useState<Record<string, Filtro>>({});
  const detalle = useRef<HTMLDivElement>(null);
  const query = useQuery({
    queryKey: ["gastos-higgsfield", "cuentas"],
    queryFn: () => api<{ cuentas: CuentaHiggsfield[] }>("/api/gastos-higgsfield/cuentas"),
    staleTime: FRESCO_MS,
  });
  const cuentas = query.data?.cuentas ?? [];
  const actual = cuentas.find((c) => c.cuenta === elegida) ?? cuentas[0];
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Gastos Higgsfield" />
      <Avisos />
      {query.isLoading ? (
        <Skeleton className="h-64" />
      ) : query.isError ? (
        <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-3 text-sm">{query.error instanceof Error ? query.error.message : "No se pudieron leer las cuentas."}</p>
      ) : !actual ? (
        <p className="text-sm text-muted-foreground">No hay cuentas de Higgsfield conectadas.</p>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3" role="group" aria-label="Cuentas de Higgsfield">
            {cuentas.map((c) => (
              <TarjetaCuenta
                key={c.cuenta}
                c={c}
                elegida={c.cuenta === actual.cuenta}
                onClick={() => {
                  setElegida(c.cuenta);
                  // En el móvil las tarjetas ocupan la pantalla: se baja a la cuenta elegida.
                  if (window.matchMedia("(max-width: 639px)").matches) requestAnimationFrame(() => detalle.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
                }}
              />
            ))}
          </div>
          <div ref={detalle} className="scroll-mt-20">
            <Cuenta
              key={actual.cuenta}
              c={actual}
              filtro={filtros[actual.cuenta] ?? { periodo: "mes", desde: hoyISO(), hasta: hoyISO() }}
              onFiltro={(f) => setFiltros((antes) => ({ ...antes, [actual.cuenta]: f }))}
            />
          </div>
        </>
      )}
    </div>
  );
}
