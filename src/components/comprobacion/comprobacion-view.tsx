"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import { es } from "date-fns/locale";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { PageHeader } from "@/components/shell/page-header";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { api, type Serialized } from "@/lib/api";
import type { Evidence, Verdict } from "@/lib/comprobacion";
import { cn } from "@/lib/utils";
import type { BatchSummary } from "@/server/videos/batches";
import type { AppliedChange, Indicator, RejectionUse, VideoCheck } from "@/server/videos/comprobacion";

type Check = Serialized<VideoCheck>;
type Ind = Serialized<Indicator>;
type Change = Serialized<AppliedChange>;
type Rejection = Serialized<RejectionUse>;

const TABS = [
  { key: "video", label: "Por vídeo" },
  { key: "indicadores", label: "Indicadores" },
  { key: "cambios", label: "Cambios aplicados" },
  { key: "rechazos", label: "Tus correcciones" },
] as const;

const pct = (v: number | null) => (v === null ? "—" : `${Math.round(v * 100)} %`);
const num = (v: number | null) => (v === null ? "—" : v.toLocaleString("es-ES", { maximumFractionDigits: 1 }));
const sec = (v: number | null) => (v === null ? "—" : `${v.toLocaleString("es-ES", { maximumFractionDigits: 1 })} s`);
const when = (iso: string) => format(new Date(iso), "d MMM yyyy, HH:mm", { locale: es });
const videoHref = (productId: number, videoId: number) => `/productos/${productId}/videos/${videoId}`;

const VERDICT: Record<Verdict, { icon: string; label: string; tone: string }> = {
  cumplida: { icon: "✅", label: "Cumplida", tone: "text-success" },
  incumplida: { icon: "❌", label: "No cumplida", tone: "text-destructive" },
  sin_comprobar: { icon: "◻️", label: "Sin comprobar", tone: "text-muted-foreground" },
};
const EVIDENCE: Record<Evidence["kind"], string> = { medida: "Medida", vision: "Fotogramas", ninguna: "Sin evidencia" };
const KIND: Record<string, string> = { replicar: "Replicar", adaptacion_concepto: "Adaptación", solo_gancho: "Solo gancho", desde_cero: "Desde cero" };

export function ComprobacionPage({ tab, videoId, batchId }: { tab: string | null; videoId: number | null; batchId: number | null }) {
  const active = TABS.some((t) => t.key === tab) ? tab! : "video";
  const query = (key: string) => {
    const p = new URLSearchParams({ ver: key });
    if (batchId) p.set("lote", String(batchId));
    return `/comprobacion?${p}`;
  };
  return (
    <div className="flex flex-1 flex-col gap-6">
      <PageHeader title="Comprobación">
        <p className="max-w-3xl text-sm text-muted-foreground">
          Pruebas con datos de la base, no palabras: lo que pediste frente a lo que se generó y se pagó, con la evidencia de cada orden. Un ✅ solo sale con una medida o un
          fotograma que lo muestra; una duda es «sin comprobar».
        </p>
      </PageHeader>
      <nav className="-mb-px flex w-full flex-wrap items-center gap-6 border-b text-sm" aria-label="Secciones">
        {TABS.map((t) => (
          <Link key={t.key} href={query(t.key)} className={cn("border-b-2 pb-2", active === t.key ? "border-primary font-medium" : "border-transparent text-muted-foreground hover:text-foreground")}>
            {t.label}
          </Link>
        ))}
      </nav>
      {active === "video" ? <PorVideo videoId={videoId} batchId={batchId} /> : null}
      {active === "indicadores" ? <Indicadores /> : null}
      {active === "cambios" ? <Cambios /> : null}
      {active === "rechazos" ? <Rechazos /> : null}
    </div>
  );
}

// ───────────────────────── Por vídeo ─────────────────────────

function PorVideo({ videoId, batchId }: { videoId: number | null; batchId: number | null }) {
  const router = useRouter();
  const batches = useQuery({ queryKey: ["comprobacion", "lotes"], queryFn: () => api<{ batches: Serialized<BatchSummary>[] }>("/api/lotes") });
  const lote = batchId ?? (videoId ? null : batches.data?.batches[0]?.id ?? null);
  const url = videoId ? `/api/comprobacion?video=${videoId}` : lote ? `/api/comprobacion?lote=${lote}` : null;
  const checks = useQuery({ queryKey: ["comprobacion", url], queryFn: () => api<Check[]>(url!), enabled: !!url });
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <label htmlFor="lote" className="text-muted-foreground">Lote</label>
        <select
          id="lote"
          className="h-9 rounded-md border bg-background px-2"
          value={lote ?? ""}
          onChange={(e) => router.push(`/comprobacion?ver=video&lote=${e.target.value}`)}
        >
          {videoId && !batchId ? <option value="">Solo el vídeo #{videoId}</option> : null}
          {(batches.data?.batches ?? []).map((b) => (
            <option key={b.id} value={b.id}>
              Lote {b.id} · {b.name}
            </option>
          ))}
        </select>
      </div>
      {checks.isLoading || (!url && batches.isLoading) ? <Skeleton className="h-64" /> : null}
      {checks.error ? <p className="text-sm text-destructive">{(checks.error as Error).message}</p> : null}
      {checks.data?.length === 0 ? <p className="text-sm text-muted-foreground">Este lote no tiene vídeos que puedas ver.</p> : null}
      {checks.data ? <BatchSummaryLine checks={checks.data} /> : null}
      {checks.data?.map((c) => <VideoCard key={c.video.id} check={c} open={checks.data!.length === 1 || c.summary.incumplidas > 0} />)}
    </div>
  );
}

function BatchSummaryLine({ checks }: { checks: Check[] }) {
  if (checks.length < 2) return null;
  const s = checks.reduce((a, c) => ({ ok: a.ok + c.summary.cumplidas, bad: a.bad + c.summary.incumplidas, none: a.none + c.summary.sinComprobar, credits: a.credits + c.produced.totalCredits, wasted: a.wasted + c.produced.rejectedCredits }), { ok: 0, bad: 0, none: 0, credits: 0, wasted: 0 });
  return (
    <p className="text-sm">
      {checks.length} vídeos · <span className="text-success">✅ {s.ok}</span> · <span className="text-destructive">❌ {s.bad}</span> · <span className="text-muted-foreground">◻️ {s.none} sin comprobar</span> ·{" "}
      {s.credits} créditos gastados ({s.wasted} en rondas rechazadas)
    </p>
  );
}

function VideoCard({ check: c, open }: { check: Check; open: boolean }) {
  const { video: v, produced: p } = c;
  return (
    <details className="panel px-4 py-3" open={open}>
      <summary className="flex cursor-pointer flex-wrap items-baseline gap-x-3 gap-y-1">
        <span className="font-medium">
          {v.title} · {v.productName}
        </span>
        <span className="text-xs text-muted-foreground">
          #{v.id} · {KIND[v.kind] ?? v.kind}
          {v.batchId ? ` · lote ${v.batchId}` : ""} · {v.editStatus === "hecho" ? "montado" : "sin terminar"}
        </span>
        <span className="text-sm tabular-nums">
          <span className="text-success">✅ {c.summary.cumplidas}</span> · <span className="text-destructive">❌ {c.summary.incumplidas}</span> ·{" "}
          <span className="text-muted-foreground">◻️ {c.summary.sinComprobar}</span> · {p.totalCredits} créditos
        </span>
      </summary>
      <div className="mt-4 grid gap-6 lg:grid-cols-2">
        <section className="flex flex-col gap-3">
          <h3 className="text-sm font-semibold">Lo que pediste</h3>
          <Asked check={c} />
          {c.orders.length === 0 ? (
            <p className="text-sm text-muted-foreground">{c.planSource ? "La tarjeta no tenía órdenes." : "Aún no hay plan de la tarjeta (falta el desglose)."}</p>
          ) : (
            <ol className="flex flex-col gap-3">
              {c.orders.map((o) => (
                <li key={o.id} className="flex flex-col gap-1 border-l-2 pl-3" style={{ borderColor: o.verdict === "cumplida" ? "var(--success)" : o.verdict === "incumplida" ? "var(--destructive)" : "var(--border)" }}>
                  <span className="text-sm">
                    <span className="mr-1 tabular-nums text-muted-foreground">{o.id}.</span>
                    {o.text}
                  </span>
                  <span className={cn("text-xs font-medium", VERDICT[o.verdict].tone)}>
                    {VERDICT[o.verdict].icon} {VERDICT[o.verdict].label}
                  </span>
                  <ul className="flex flex-col gap-0.5">
                    {o.evidence.map((e, i) => (
                      <li key={i} className="text-xs text-muted-foreground">
                        <span className="font-medium text-foreground/80">{EVIDENCE[e.kind]}:</span> {e.text}
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ol>
          )}
        </section>
        <section className="flex flex-col gap-3">
          <h3 className="text-sm font-semibold">Lo que se hizo</h3>
          <Produced check={c} />
          <Planned videoId={v.id} />
        </section>
      </div>
    </details>
  );
}

function Asked({ check: c }: { check: Check }) {
  const texts = [
    ...(c.asked.note ? [{ label: "Tarjeta", text: c.asked.note }] : []),
    ...(c.asked.adaptation ? [{ label: "Adaptación", text: c.asked.adaptation }] : []),
    ...(c.asked.productNotes ? [{ label: "Indicaciones del lote", text: c.asked.productNotes }] : []),
    ...c.asked.answers.map((a) => ({ label: a.question, text: a.answer })),
  ];
  if (!texts.length) return <p className="text-sm text-muted-foreground">Sin texto en la tarjeta.</p>;
  return (
    <details className="rounded-md bg-muted/50 px-3 py-2">
      <summary className="cursor-pointer text-xs text-muted-foreground">Tu texto, tal cual ({texts.length})</summary>
      <dl className="mt-2 flex flex-col gap-2 text-xs">
        {texts.map((t, i) => (
          <div key={i}>
            <dt className="font-medium">{t.label}</dt>
            <dd className="whitespace-pre-line text-muted-foreground">«{t.text}»</dd>
          </div>
        ))}
      </dl>
      <p className="mt-2 text-[11px] text-muted-foreground">Las órdenes numeradas son cómo lo entendió el plan de la tarjeta, una por cosa comprobable.</p>
    </details>
  );
}

function Produced({ check: c }: { check: Check }) {
  const p = c.produced;
  const rejected = p.rounds.filter((r) => r.rejectReason);
  return (
    <div className="flex flex-col gap-2 text-sm">
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
        <dt className="text-muted-foreground">Réplica</dt>
        <dd>
          {p.replica ? (
            <>
              {p.replica.modelLabel}: {sec(p.replica.fromS)}–{sec(p.replica.toS)} de {sec(p.replica.segmentS)}
              {p.replica.whole ? <span className="font-medium"> (la referencia entera)</span> : null} · {p.replica.credits} créditos
            </>
          ) : (
            <span className="text-muted-foreground">ninguna</span>
          )}
        </dd>
        <dt className="text-muted-foreground">Tomas generadas</dt>
        <dd>
          {p.shots.length ? (
            <ol className="list-inside list-decimal">
              {p.shots.map((s) => (
                <li key={s.generationId}>
                  {s.modelLabel}
                  {s.durationS ? ` · ${sec(s.durationS)}` : ""} · {s.credits} créditos
                </li>
              ))}
            </ol>
          ) : (
            <span className="text-muted-foreground">ninguna</span>
          )}
        </dd>
        <dt className="text-muted-foreground">Imagen inicial</dt>
        <dd>
          {p.frames.rounds} {p.frames.rounds === 1 ? "ronda" : "rondas"} ({p.frames.rejected} rechazadas) · {p.frames.credits} créditos
        </dd>
        <dt className="text-muted-foreground">Topaz</dt>
        <dd>
          {p.upscales.count} · {p.upscales.credits} créditos
        </dd>
        <dt className="text-muted-foreground">Créditos</dt>
        <dd className="font-medium">
          {p.totalCredits} en total · {p.rejectedCredits} en rondas rechazadas
        </dd>
        <dt className="text-muted-foreground">Montaje</dt>
        <dd>
          {c.edit ? (
            <>
              #{c.edit.runId} · {c.edit.status === "done" ? "terminado" : c.edit.status}
              {c.edit.finishedAt ? ` · ${when(c.edit.finishedAt)}` : ""} ·{" "}
              {c.edit.checked === "si" ? "órdenes comprobadas con fotogramas" : c.edit.checked === "no_se_pudo" ? "la comprobación no se pudo hacer" : c.edit.checked === "anterior" ? "solo se comprobó un montaje anterior" : "sin comprobación"}
              {c.edit.note ? <span className="block text-xs text-muted-foreground">{c.edit.note}</span> : null}
            </>
          ) : (
            <span className="text-muted-foreground">aún no</span>
          )}
        </dd>
      </dl>
      {rejected.length ? (
        <details>
          <summary className="cursor-pointer text-xs text-muted-foreground">Rondas rechazadas ({rejected.length})</summary>
          <ul className="mt-1 flex flex-col gap-1 text-xs text-muted-foreground">
            {rejected.map((r) => (
              <li key={r.generationId}>
                {r.kind} ronda {r.round} · {r.credits} créditos · {r.rejectReason}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </div>
  );
}

interface PlanBudget {
  replicated: { fromS: number; toS: number; planes: number; model: string; whole: boolean } | null;
  generated: Array<{ index: number; model: string; durationS: number; description: string }>;
  credits: { replicated: number; generated: number[]; total: number };
}

/** El plan de producción previsto (antes de gastar), si esta versión lo tiene; si no, se dice. */
function Planned({ videoId }: { videoId: number }) {
  const plan = useQuery({ queryKey: ["comprobacion", "plan", videoId], queryFn: () => api<PlanBudget>(`/api/videos/${videoId}/plan-produccion`), retry: false });
  return (
    <div className="rounded-md border border-dashed px-3 py-2 text-xs">
      <p className="font-medium">Plan previsto antes de gastar</p>
      {plan.isLoading ? <Skeleton className="mt-1 h-4" /> : null}
      {plan.error ? <p className="text-muted-foreground">Aún no disponible: {(plan.error as Error).message || "esta versión no calcula el plan de producción"}.</p> : null}
      {plan.data ? (
        <ul className="mt-1 flex flex-col gap-0.5 text-muted-foreground">
          {plan.data.replicated ? (
            <li>
              Réplica {sec(plan.data.replicated.fromS)}–{sec(plan.data.replicated.toS)} ({plan.data.replicated.planes} planos{plan.data.replicated.whole ? ", la referencia entera" : ""}) con {plan.data.replicated.model} · {plan.data.credits.replicated} créditos
            </li>
          ) : null}
          {plan.data.generated.map((g, i) => (
            <li key={g.index}>
              Toma {g.index}: {g.model} · {sec(g.durationS)} · {plan.data!.credits.generated[i] ?? "—"} créditos · {g.description}
            </li>
          ))}
          <li className="font-medium text-foreground">Presupuesto: {plan.data.credits.total} créditos</li>
        </ul>
      ) : null}
    </div>
  );
}

// ───────────────────────── Indicadores ─────────────────────────

const TREND = { mejor: { icon: "▲", tone: "text-success", label: "mejor que la semana anterior" }, peor: { icon: "▼", tone: "text-destructive", label: "peor que la semana anterior" }, igual: { icon: "=", tone: "text-muted-foreground", label: "igual" } } as const;

function T({ t }: { t: "mejor" | "peor" | "igual" | null }) {
  if (!t) return null;
  return (
    <span className={cn("ml-1 text-[10px]", TREND[t].tone)} title={TREND[t].label} aria-label={TREND[t].label}>
      {TREND[t].icon}
    </span>
  );
}

function Indicadores() {
  const q = useQuery({ queryKey: ["comprobacion", "indicadores"], queryFn: () => api<Ind[]>("/api/comprobacion/indicadores") });
  if (q.isLoading) return <Skeleton className="h-64" />;
  if (q.error) return <p className="text-sm text-destructive">{(q.error as Error).message}</p>;
  const rows = q.data ?? [];
  const groups = [...new Set(rows.map((r) => r.productName))];
  return (
    <div className="flex flex-col gap-4">
      <p className="max-w-3xl text-xs text-muted-foreground">
        Por semana (de creación del vídeo) y producto. «A la primera»: la primera ronda no se rechazó (ni por ti ni por el sistema); no cuentan las rondas invalidadas por error. Órdenes
        cumplidas: sobre todas las órdenes, también las sin comprobar. ▲ mejor y ▼ peor que la semana anterior con datos.
      </p>
      {groups.map((name) => (
        <div key={name} className="panel overflow-x-auto px-4 py-3">
          <h3 className="mb-2 text-sm font-semibold">{name}</h3>
          <table className="w-full text-sm tabular-nums">
            <thead className="text-left text-xs text-muted-foreground">
              <tr>
                <th className="py-1 pr-3 font-normal">Semana</th>
                <th className="pr-3 font-normal">Vídeos</th>
                <th className="pr-3 font-normal">Órdenes cumplidas</th>
                <th className="pr-3 font-normal">Imagen a la primera</th>
                <th className="pr-3 font-normal">Clip a la primera</th>
                <th className="pr-3 font-normal">Créditos por vídeo terminado</th>
                <th className="pr-3 font-normal">Sin terminar</th>
                <th className="pr-3 font-normal">Tus correcciones por vídeo</th>
                <th className="pr-3 font-normal">A la primera con ejemplos / sin</th>
              </tr>
            </thead>
            <tbody>
              {rows
                .filter((r) => r.productName === name)
                .map((r) => (
                  <tr key={r.week} className="border-t">
                    <td className="py-1 pr-3">{r.week}</td>
                    <td className="pr-3">{r.videos}</td>
                    <td className="pr-3">
                      {pct(r.orders.pct)}
                      <T t={r.trend.orders} /> <span className="text-xs text-muted-foreground">({r.orders.cumplidas}/{r.orders.total}, ❌ {r.orders.incumplidas}, ◻️ {r.orders.sinComprobar})</span>
                    </td>
                    <td className="pr-3">
                      {pct(r.frameFirst.pct)}
                      <T t={r.trend.frame} /> <span className="text-xs text-muted-foreground">({r.frameFirst.ok}/{r.frameFirst.n})</span>
                    </td>
                    <td className="pr-3">
                      {pct(r.clipFirst.pct)}
                      <T t={r.trend.clip} /> <span className="text-xs text-muted-foreground">({r.clipFirst.ok}/{r.clipFirst.n})</span>
                    </td>
                    <td className="pr-3">
                      {num(r.creditsPerFinished)}
                      <T t={r.trend.credits} />
                    </td>
                    <td className="pr-3">
                      {r.unfinished}
                      <T t={r.trend.unfinished} />
                    </td>
                    <td className="pr-3">
                      {num(r.corrections.perVideo)}
                      <T t={r.trend.corrections} /> <span className="text-xs text-muted-foreground">({r.corrections.total})</span>
                    </td>
                    <td className="pr-3">
                      {pct(r.examples.withPct)} <span className="text-xs text-muted-foreground">({r.examples.withOk}/{r.examples.withN})</span> / {pct(r.examples.withoutPct)}{" "}
                      <span className="text-xs text-muted-foreground">({r.examples.withoutOk}/{r.examples.withoutN})</span>
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      ))}
    </div>
  );
}

// ───────────────────────── Cambios aplicados ─────────────────────────

const STAGE: Record<Change["stage"], string> = { imagen: "imagen", clip: "clip", montaje: "montaje" };

function Cambios() {
  const q = useQuery({ queryKey: ["comprobacion", "cambios"], queryFn: () => api<{ changes: Change[]; error: string | null }>("/api/comprobacion/cambios") });
  if (q.isLoading) return <Skeleton className="h-64" />;
  if (q.error) return <p className="text-sm text-destructive">{(q.error as Error).message}</p>;
  const { changes, error } = q.data!;
  return (
    <div className="flex flex-col gap-3">
      <p className="max-w-3xl text-xs text-muted-foreground">
        Los últimos cambios publicados en <code>main</code>. «Lo fija»: las pruebas y casos del banco que entraron con el cambio. «Confirmado»: después del cambio aprobaste una
        {" "}imagen, un clip o un montaje (según el paso del cambio) generado después de publicarlo. Sin eso, «sin confirmar».
      </p>
      {error ? <p className="text-sm text-destructive">{error}</p> : null}
      <ul className="flex flex-col gap-3">
        {changes.map((c) => (
          <li key={c.sha} className="panel flex flex-col gap-1 px-4 py-3">
            <span className="text-sm font-medium">{c.title}</span>
            <span className="text-xs text-muted-foreground">
              {c.date ? when(c.date) : ""} · {c.sha.slice(0, 7)}
              {c.pr ? ` · PR ${c.pr}` : ""} · paso: {STAGE[c.stage]}
            </span>
            <span className="text-xs">
              <span className="font-medium">Lo fija:</span>{" "}
              {c.proofs.length ? c.proofs.join(", ") : <span className="text-destructive">ninguna prueba ni caso del banco entró con este cambio</span>}
            </span>
            <span className="text-xs">
              {c.confirmedBy ? (
                <span className="text-success">
                  ✅ Confirmado por{" "}
                  <Link className="underline" href={videoHref(c.confirmedBy.productId, c.confirmedBy.videoId)}>
                    {c.confirmedBy.title} (#{c.confirmedBy.videoId})
                  </Link>{" "}
                  · {when(c.confirmedBy.at)}
                </span>
              ) : (
                <span className="text-muted-foreground">
                  ◻️ Sin confirmar
                  {c.pending.length ? (
                    <>
                      {" "}· hechos después sin tu aprobación:{" "}
                      {c.pending.map((p, i) => (
                        <span key={p.videoId}>
                          {i ? ", " : ""}
                          <Link className="underline" href={videoHref(p.productId, p.videoId)}>
                            #{p.videoId}
                          </Link>
                        </span>
                      ))}
                    </>
                  ) : (
                    " · aún no hay ningún vídeo hecho después"
                  )}
                </span>
              )}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

// ───────────────────────── Tus correcciones ─────────────────────────

const REJ_STAGE: Record<string, string> = { imagen: "imagen", clip: "clip", montaje: "montaje", rotulos: "rótulos", doblaje: "doblaje", desglose: "desglose", pinterest: "Pinterest" };
const CONVERSION: Record<Rejection["conversion"]["estado"], { label: string; tone: string }> = {
  preferencia: { label: "Aprendida para el producto", tone: "text-success" },
  refuerzo: { label: "Refuerza una preferencia que ya tenía el producto", tone: "text-success" },
  solo_este_video: { label: "Solo vale para ese vídeo: no se convirtió en nada", tone: "text-muted-foreground" },
  descartada: { label: "No se convierte", tone: "text-destructive" },
  pendiente: { label: "Sin convertir", tone: "text-muted-foreground" },
};
const outcomeTone = (o: "aprobado" | "corregido" | null) => (o === "aprobado" ? "text-success" : o === "corregido" ? "text-destructive" : "text-muted-foreground");

function Rechazos() {
  const q = useQuery({ queryKey: ["comprobacion", "rechazos"], queryFn: () => api<Rejection[]>("/api/comprobacion/rechazos") });
  if (q.isLoading) return <Skeleton className="h-64" />;
  if (q.error) return <p className="text-sm text-destructive">{(q.error as Error).message}</p>;
  const rows = q.data ?? [];
  const learned = rows.filter((r) => r.preference).length;
  const used = rows.filter((r) => r.appliedIn.length > 0).length;
  return (
    <div className="flex flex-col gap-3">
      <p className="max-w-3xl text-xs text-muted-foreground">
        Cada rechazo tuyo con motivo, cada cambio que pides en el montaje y cada montaje que rechazas es una corrección ({rows.length}; {learned} aprendidas para su producto; {used} ya
        usadas en otros vídeos). Se convierten al momento (en menos de un minuto). En el mismo vídeo, cada intento nuevo lleva TODAS tus correcciones de esa fase, en orden; si dos se
        contradicen, manda la última. Lo aprendido solo vale para su producto y lo puedes desactivar. Verde: se aprobó; rojo: se volvió a corregir.
      </p>
      <ul className="flex flex-col gap-2">
        {rows.map((r) => (
          <CorrectionItem key={r.signalId} r={r} />
        ))}
      </ul>
    </div>
  );
}

function CorrectionItem({ r }: { r: Rejection }) {
  const client = useQueryClient();
  const toggle = useMutation({
    mutationFn: (activa: boolean) => api(`/api/comprobacion/preferencias/${r.preference!.id}`, { method: "POST", body: JSON.stringify({ activa }) }),
    onSuccess: () => client.invalidateQueries({ queryKey: ["comprobacion", "rechazos"] }),
    onError: (error) => toast.error(error.message),
  });
  const conv = CONVERSION[r.conversion.estado];
  const p = r.preference;
  return (
    <li className="panel flex flex-col gap-2 px-4 py-3">
      <span className="text-xs text-muted-foreground">
        {when(r.at)} · {REJ_STAGE[r.stage] ?? r.stage}
        {r.videoId ? ` · vídeo #${r.videoId}` : ""}
      </span>
      <span className="text-sm">
        <span className="text-xs text-muted-foreground">Lo que escribiste: </span>«{r.reason}»
      </span>
      <div className="flex flex-col gap-0.5 text-xs">
        <span>
          <span className="text-muted-foreground">En qué quedó: </span>
          <span className={conv.tone}>{conv.label}</span>
          <span className="text-muted-foreground"> — {r.conversion.motivo}</span>
        </span>
        {p ? (
          <span className="flex flex-wrap items-center gap-2">
            <span>
              «{p.directive}» <span className="text-muted-foreground">({p.stages.map((s) => REJ_STAGE[s] ?? s).join(", ")} · peso {Math.round(p.weight * 100)} % · {p.supports} a favor)</span>
              {p.status !== "activa" ? <span className="text-destructive"> · {p.retiredBy === "dueno" ? "desactivada" : "retirada porque no funcionaba"}</span> : null}
            </span>
            {r.canEdit ? (
              <Button size="sm" variant="outline" className="h-6 px-2 text-xs" disabled={toggle.isPending} onClick={() => toggle.mutate(p.status !== "activa")}>
                {p.status === "activa" ? "Desactivar" : "Activar"}
              </Button>
            ) : null}
          </span>
        ) : null}
      </div>
      <Uses title="En el mismo vídeo (los intentos siguientes)" empty="Aún no hay otro intento de este vídeo." uses={r.sameVideo.map((u) => ({ key: `${u.where}`, ...u }))} />
      <Uses
        title="En otros vídeos"
        empty={p ? "Aún no se ha aplicado en ningún vídeo posterior." : "Ninguno: no se convirtió en nada aplicable."}
        uses={r.appliedIn.map((a, i) => ({ key: `${a.videoId}-${a.how}-${i}`, ...a, where: `${a.how}${a.where ? ` · ${a.where}` : ""}`, snippet: a.snippet ?? null }))}
      />
    </li>
  );
}

function Uses({ title, empty, uses }: { title: string; empty: string; uses: Array<{ key: string; videoId: number; productId: number; title: string; where: string; snippet: string | null; outcome: "aprobado" | "corregido" | null }> }) {
  return (
    <div className="flex flex-col gap-0.5 text-xs">
      <span className="text-muted-foreground">{title}:</span>
      {uses.length === 0 ? (
        <span className="text-muted-foreground">{empty}</span>
      ) : (
        <ul className="flex flex-col gap-1 pl-3">
          {uses.map((u) => (
            <li key={u.key} className="flex flex-col">
              <span className={outcomeTone(u.outcome)}>
                <Link className="underline" href={videoHref(u.productId, u.videoId)}>
                  {u.title} (#{u.videoId})
                </Link>{" "}
                · {u.where} · {u.outcome ?? "sin revisar"}
              </span>
              <span className="font-mono text-[11px] text-muted-foreground">{u.snippet ? u.snippet : "(su texto no aparece literal en el prompt guardado de ese intento)"}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
