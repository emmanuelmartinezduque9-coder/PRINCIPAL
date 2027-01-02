"use client";

import { NO_SONG_CHOICE, SongList } from "@/components/songs/song-list";
import { NO_SONG } from "@/lib/sin-cancion";
import { avatarImageUrl } from "@/components/avatars/labels";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowUpRight, Check, CornerDownLeft, Loader2, PartyPopper, Search, SearchX, Upload } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { EmptyState } from "@/components/shell/empty-state";
import { PageHeader } from "@/components/shell/page-header";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { api, ApiError } from "@/lib/api";
import { cn } from "@/lib/utils";
import { UploadPlacePhoto } from "@/components/videos/upload-place-photo";
import { useReferenceUploads } from "@/components/videos/upload-provider";
import { videoHref, type BatchQuestionJson, type BatchRowJson, type BatchViewJson } from "./labels";
import { RowThumb } from "./row-thumb";

const SKIP = "__saltar__";
/** Con más opciones que estas (la biblioteca de canciones), la pregunta lleva buscador y solo enseña lo que encaja. */
const SEARCH_FROM = 8;
const fold = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const message = (error: unknown, fallback: string) => (error instanceof Error ? error.message : fallback);

/**
 * «Subir vídeo» en la propia pregunta: si la referencia no se pudo traer (Instagram la marca solo para
 * adultos, enlace caído…), se arrastra o se elige aquí el archivo y el lote sigue solo (Emmanuel, 30/12/2026).
 */
export function UploadReference({ videoId }: { videoId: number }) {
  const { uploads, enqueue } = useReferenceUploads();
  const input = useRef<HTMLInputElement>(null);
  const upload = uploads[videoId];
  const uploading = upload?.kind === "uploading";
  const [over, setOver] = useState(false);
  return (
    <div
      data-dropzone
      onDragOver={(event) => {
        if (!event.dataTransfer.types.includes("Files")) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = uploading ? "none" : "copy";
        setOver(!uploading);
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(false);
      }}
      onDrop={(event) => {
        event.preventDefault();
        setOver(false);
        const file = event.dataTransfer.files[0];
        if (file && !uploading) enqueue(videoId, file);
      }}
      className={cn(
        "flex min-h-32 flex-col items-center justify-center gap-2.5 rounded-xl border-2 border-dashed p-5 text-center transition-colors",
        over ? "border-brand bg-brand/10" : "border-border",
      )}
    >
      <input
        ref={input}
        type="file"
        accept="video/mp4,video/quicktime,video/webm,.mp4,.mov,.webm"
        className="hidden"
        aria-label="Vídeo de referencia"
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) enqueue(videoId, file);
          event.target.value = "";
        }}
      />
      <Button type="button" className="h-10 px-4 tabular-nums" disabled={uploading} onClick={() => input.current?.click()}>
        {uploading ? <Loader2 className="animate-spin" data-icon="inline-start" /> : <Upload data-icon="inline-start" />}
        {uploading ? (upload.queued ? "En cola" : `Subiendo ${Math.round(upload.fraction * 100)} %`) : "Subir vídeo"}
      </Button>
      {uploading ? null : <p className="text-sm text-muted-foreground">{over ? "Suéltalo aquí" : "o arrastra el vídeo hasta aquí"}</p>}
      {upload?.kind === "failed" ? <p role="alert" className="text-sm text-destructive">{upload.message}</p> : null}
    </div>
  );
}

/** Una pregunta: la miniatura del vídeo, la pregunta y sus respuestas (botones, fotos o texto). */
function QuestionItem({ batchId, question, row }: { batchId: number; question: BatchQuestionJson; row: BatchRowJson | undefined }) {
  const client = useQueryClient();
  const [text, setText] = useState("");
  const [saving, setSaving] = useState<string | null>(null);
  const [search, setSearch] = useState("");

  async function answer(value: string) {
    if (saving) return;
    setSaving(value);
    try {
      await api(`/api/lotes/${batchId}/preguntas`, { method: "POST", body: JSON.stringify({ videoId: question.videoId, key: question.key, value }) });
      setText("");
      await Promise.all([client.invalidateQueries({ queryKey: ["batch-questions", batchId] }), client.invalidateQueries({ queryKey: ["batch", batchId] })]);
    } catch (error) {
      toast.error(message(error, "No se pudo guardar la respuesta."));
    } finally {
      setSaving(null);
    }
  }

  const allChoices = question.options.filter((option) => option.value !== SKIP);
  // Muchas opciones: buscador y lista corta (Emmanuel, 06/12/2026). Sin escribir se ven las primeras; escribiendo, las que contienen lo buscado.
  // La canción se elige escuchándola, como en la biblioteca (19/12/2026), nunca en una lista de nombres.
  const isSong = question.kind === "cancion";
  const searchable = !isSong && allChoices.length > SEARCH_FROM;
  const words = fold(search).split(/\s+/).filter(Boolean);
  const matching = words.length ? allChoices.filter((option) => words.every((word) => fold(option.label).includes(word))) : allChoices;
  const choices = searchable ? matching.slice(0, words.length ? 24 : SEARCH_FROM) : allChoices;
  const skip = question.options.find((option) => option.value === SKIP);
  return (
    <li className={cn("panel grid grid-cols-[4.5rem_minmax(0,1fr)] gap-5 p-5 transition-shadow duration-200 hover:shadow-raised", isSong && "max-sm:grid-cols-1")}>
      {row ? (
        <Link href={videoHref(row)} tabIndex={-1} aria-hidden className={cn(isSong && "max-sm:hidden")}>
          <RowThumb row={row} className="h-32 w-[4.5rem] rounded-lg shadow-card" />
        </Link>
      ) : (
        <span />
      )}
      <div className="flex min-w-0 flex-col gap-3">
        <div className="flex min-w-0 flex-col gap-0.5">
          <span className="truncate text-xs text-muted-foreground">
            {row ? `${row.title} · ${row.productName}` : `Vídeo ${question.videoId}`}
          </span>
          <p className="font-medium text-pretty">{question.text}</p>
        </div>
        {searchable ? (
          <div className="relative max-w-sm">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <Input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Buscar"
              aria-label="Buscar respuesta"
              className="h-10 pl-9"
              autoFocus
            />
          </div>
        ) : null}
        {searchable && words.length > 0 && matching.length === 0 ? (
          <p className="text-sm text-muted-foreground">Ninguna coincide con «{search.trim()}».</p>
        ) : null}
        {searchable && matching.length > choices.length ? (
          <p className="text-xs text-muted-foreground tabular-nums">{choices.length} de {matching.length}{words.length ? "" : " · escribe para buscar"}</p>
        ) : null}
        {isSong ? (
          <div className="rounded-xl border bg-popover p-2">
            <SongList
              extras={allChoices.some((option) => option.value === NO_SONG) ? [NO_SONG_CHOICE] : []}
              selected={saving?.startsWith("song:") ? Number(saving.slice(5)) : saving}
              disabled={saving !== null}
              autoFocus={false}
              className="max-h-[28rem]"
              onPick={(choice) => void answer(typeof choice === "string" ? choice : `song:${choice.id}`)}
            />
          </div>
        ) : choices.length > 0 ? (
          <div className="flex flex-wrap gap-2" role="group" aria-label="Respuestas">
            {choices.map((option) =>
              option.photoId || option.avatarId ? (
                <button
                  key={option.value}
                  type="button"
                  disabled={saving !== null}
                  onClick={() => void answer(option.value)}
                  aria-label={option.label}
                  title={option.label}
                  className={cn(
                    "relative overflow-hidden rounded-xl ring-1 ring-foreground/10 outline-none transition-[box-shadow,transform] duration-150 hover:-translate-y-0.5 hover:shadow-raised hover:ring-2 hover:ring-brand/50 focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50",
                    option.avatarId ? "h-28 w-21" : "size-24",
                  )}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={option.avatarId ? avatarImageUrl(option.avatarId) : `/api/fotos/${option.photoId}`} alt="" className="size-full object-cover" />
                  {option.label !== "Avatar" ? (
                    <span className="absolute inset-x-0 bottom-0 truncate bg-gradient-to-t from-black/70 to-transparent px-1 pt-3 pb-0.5 text-[11px] font-medium text-white">
                      {option.label}
                    </span>
                  ) : null}
                  {saving === option.value ? (
                    <span className="absolute inset-0 grid place-items-center bg-background/60">
                      <Loader2 className="size-4 animate-spin" aria-hidden />
                    </span>
                  ) : null}
                </button>
              ) : (
                <Button key={option.value} variant="outline" className="h-10 px-4" disabled={saving !== null} onClick={() => void answer(option.value)}>
                  {saving === option.value ? <Loader2 className="animate-spin" data-icon="inline-start" /> : null}
                  {option.label}
                </Button>
              ),
            )}
          </div>
        ) : null}
        {question.freeText ? (
          <form
            className="flex gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              if (text.trim()) void answer(text.trim());
            }}
          >
            <Input
              value={text}
              maxLength={2000}
              onChange={(event) => setText(event.target.value)}
              placeholder={choices.length > 0 ? "Otra respuesta" : "Respuesta"}
              aria-label={`Respuesta a: ${question.text}`}
              className="h-9"
            />
            <Button type="submit" variant="secondary" size="icon" className="size-9 shrink-0" aria-label="Responder" disabled={!text.trim() || saving !== null}>
              {saving !== null && saving === text.trim() ? <Loader2 className="animate-spin" aria-hidden /> : <CornerDownLeft aria-hidden />}
            </Button>
          </form>
        ) : null}
        {question.kind === "referencia" ? <UploadReference videoId={question.videoId} /> : null}
        {question.kind === "sitio" ? <UploadPlacePhoto videoId={question.videoId} questionKey={question.key} /> : null}
        {question.href || skip ? (
          <div className="flex flex-wrap items-center gap-2">
            {question.href ? (
              <Link href={question.href} className={cn(buttonVariants({ variant: "ghost" }), "h-8 gap-1 px-2.5")}>
                {question.key === "sys:embalaje" ? "Subir foto / revisar caja" : "Abrir"}
                <ArrowUpRight className="size-3.5" aria-hidden />
              </Link>
            ) : null}
            {skip ? (
              <Button variant="ghost" className="h-8 px-2.5 text-muted-foreground" disabled={saving !== null} onClick={() => void answer(SKIP)}>
                {saving === SKIP ? <Loader2 className="animate-spin" data-icon="inline-start" /> : null}
                {skip.label}
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>
    </li>
  );
}

/** `/lotes/[id]/preguntas`: todas las preguntas del lote en una pantalla y, al final, el presupuesto. */
export function BatchQuestions({ batchId }: { batchId: number }) {
  const board = useQuery({
    queryKey: ["batch", batchId],
    queryFn: () => api<BatchViewJson>(`/api/lotes/${batchId}`),
    retry: (count, error) => !(error instanceof ApiError && error.status === 404) && count < 1,
    refetchInterval: (q) => (q.state.data?.auto.status === "preguntas" && !q.state.data.auto.readyToConfirm ? 4000 : false),
  });
  const auto = board.data?.auto;
  const questions = useQuery({
    queryKey: ["batch-questions", batchId, auto?.questions ?? 0, auto?.steps.preguntas ?? 0],
    queryFn: () => api<{ questions: BatchQuestionJson[] }>(`/api/lotes/${batchId}/preguntas`),
    enabled: auto !== undefined,
    refetchInterval: 4000,
  });
  const back = { href: `/lotes/${batchId}`, label: board.data?.batch.name ?? "Lote" };
  // Esta pantalla solo existe para las preguntas obligatorias (falta la foto del artículo, la adaptación):
  // sin ninguna pendiente, de vuelta al lote, que sigue solo (orden del dueño, 24/11/2026).
  const router = useRouter();
  const nothingToAnswer =
    auto !== undefined &&
    auto.autoConfirm &&
    (questions.data !== undefined && questions.data.questions.length === 0);
  useEffect(() => {
    if (nothingToAnswer) router.replace(`/lotes/${batchId}`);
  }, [nothingToAnswer, router, batchId]);

  if (board.isLoading) {
    return (
      <div className="flex flex-col gap-6" aria-label="Cargando">
        <Skeleton className="mt-7 h-9 w-72" />
        <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
          <div className="flex flex-col gap-3">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-40 rounded-xl" />
            ))}
          </div>
          <Skeleton className="h-64 rounded-xl" />
        </div>
      </div>
    );
  }
  if (board.isError || !board.data || !auto) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader back={{ href: "/lotes", label: "Lotes" }} title="Lote no encontrado" />
        <EmptyState icon={SearchX} title="Este lote no existe" />
      </div>
    );
  }

  const rows = board.data.rows;
  const list = questions.data?.questions ?? [];

  // Con el lote ya generando aún puede quedar una pregunta obligatoria de un vídeo (falta la foto de una
  // persona, la caja de una variante…): se enseña; solo sin ninguna se da por respondido (lotes 35, 38 y 39:
  // el aviso decía «responde» y esta página enseñaba «Preguntas respondidas» sin la pregunta).
  if (auto.status !== "preguntas" && list.length === 0) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader back={back} title="Preguntas del lote" />
        <EmptyState
          icon={Check}
          tone="success"
          title="Preguntas respondidas"
          action={
            <Link href={`/lotes/${batchId}`} className={cn(buttonVariants({ variant: "outline" }), "h-10 px-4")}>
              Ver el lote
            </Link>
          }
        />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader back={back} title="Preguntas del lote">
        <p className="text-sm text-muted-foreground tabular-nums">
          {list.length === 1 ? "1 pregunta" : `${list.length} preguntas`} · {auto.steps.preguntas}/{auto.total} vídeos listos
        </p>
      </PageHeader>
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        {list.length > 0 ? (
          <ul className="flex flex-col gap-3" aria-label="Preguntas">
            {list.map((question) => (
              <QuestionItem key={`${question.videoId}:${question.key}`} batchId={batchId} question={question} row={rows.find((row) => row.id === question.videoId)} />
            ))}
          </ul>
        ) : (
          <EmptyState icon={auto.readyToConfirm ? PartyPopper : Loader2} tone={auto.readyToConfirm ? "success" : "busy"} title={auto.readyToConfirm ? "Sin preguntas" : "Preparando…"} />
        )}
        {/* Lotes nuevos: con todo respondido se autoriza solo y empieza a generar (sin «Confirmar»). */}

      </div>
    </div>
  );
}
