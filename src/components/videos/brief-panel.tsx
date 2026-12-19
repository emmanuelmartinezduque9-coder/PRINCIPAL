"use client";

import { songChoice } from "@/components/songs/labels";
import { NO_SONG } from "@/lib/sin-cancion";
import { porTomas } from "@/lib/video-por-tomas";
import { translationHint } from "@/lib/translation-language";

import { useQueryClient } from "@tanstack/react-query";
import { Layers } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { toast } from "sonner";
import { BodyPicker, HookStepper } from "@/components/library/body-picker";
import { Panel } from "@/components/shell/panel";
import { MusicPicker } from "@/components/songs/music-picker";
import type { SongJson } from "@/components/songs/labels";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/api";
import { createLatestSaver, type LatestSaver } from "@/lib/latest-saver";
import { cn } from "@/lib/utils";
import type { VideoKind } from "@/server/videos/brief";
import { KIND_LABELS, KINDS, kindOf, MAX_ADAPTATION, MAX_NOTE } from "./brief-labels";
import { appendDictation, DictateButton } from "./dictate-button";
import type { VideoViewJson } from "./labels";
import { Segmented } from "./segmented";
import { ClipModelSelect, clipModelHint } from "./clip-model-picker";
import { emergencyQuestion, emergencyAnswer, SEEDANCE, DESDE_CERO_CLIP_MODELS, resolveVideoClipModel, CLIP_MODEL_LABEL, type ClipModelChoice } from "@/lib/clip-models";

type BriefChanges = { kind?: VideoKind; adaptation?: string | null; note?: string | null; hookSeconds?: number; bodyClipIds?: number[]; bodyClipTrims?: Record<string, { fromS: number; toS: number }>; seedanceConfirmed?: boolean; clipModel?: ClipModelChoice };

/** Guarda en el vídeo; se ve al instante y, si el servidor no lo acepta, vuelve a como estaba. */
function useSaveBrief(videoId: number) {
  const client = useQueryClient();
  return async (changes: BriefChanges): Promise<boolean> => {
    const key = ["video", videoId];
    const before = client.getQueryData<VideoViewJson>(key);
    client.setQueryData<VideoViewJson>(key, (view) => (view ? { ...view, video: { ...view.video, ...changes } } : view));
    try {
      await api(`/api/videos/${videoId}`, { method: "PUT", body: JSON.stringify(changes) });
      return true;
    } catch (error) {
      if (before) client.setQueryData(key, before);
      toast.error(error instanceof Error ? error.message : "No se pudo guardar.");
      return false;
    } finally {
      void client.invalidateQueries({ queryKey: key });
    }
  };
}

/** «Música»: se ve al instante y, si el servidor no la acepta, vuelve a como estaba. No toca el desglose. */
function useSaveSong(videoId: number) {
  const client = useQueryClient();
  return async (choice: SongJson | string) => {
    const song = typeof choice === "string" ? null : choice;
    const songId = songChoice(choice);
    const key = ["video", videoId];
    const before = client.getQueryData<VideoViewJson>(key);
    client.setQueryData<VideoViewJson>(key, (view) =>
      view
        ? {
            ...view,
            video: { ...view.video, songId: song?.id ?? null, audioMode: song ? "cancion" : songId === NO_SONG ? NO_SONG : "original" },
            song: song ? { id: song.id, number: song.number, title: song.title, dropMs: song.dropMs, startMs: song.startMs, durationMs: song.durationMs } : null,
          }
        : view,
    );
    try {
      await api(`/api/videos/${videoId}`, { method: "PUT", body: JSON.stringify({ songId }) });
    } catch (error) {
      if (before) client.setQueryData(key, before);
      toast.error(error instanceof Error ? error.message : "No se pudo guardar.");
    } finally {
      void client.invalidateQueries({ queryKey: key });
    }
  };
}

/**
 * Un texto de varias líneas que se guarda al salir del campo. Mientras se escribe vale lo
 * escrito; después, lo que tenga el vídeo. Con `dictate`, «Dictar» añade lo dictado y lo guarda.
 */
function SavedText({
  value,
  onSave,
  label,
  max,
  rows,
  readOnly,
  dictate,
  placeholder,
  help,
}: {
  value: string | null;
  onSave: (text: string | null) => Promise<boolean>;
  label: string;
  max: number;
  rows: number;
  readOnly?: boolean;
  dictate?: boolean;
  placeholder?: string;
  help?: string;
}) {
  const id = useId();
  const [draft, setDraft] = useState<string | null>(null);
  const shown = draft ?? value ?? "";
  async function save(text: string) {
    const clean = text.trim() || null;
    if (clean !== value) await onSave(clean);
    setDraft(null);
  }
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <div className="flex min-h-7 items-center justify-between gap-2">
        <label htmlFor={id} className="text-sm font-medium">
          {label}
        </label>
        {dictate && !readOnly ? <DictateButton onText={(text) => void save(appendDictation(shown, text).slice(0, max))} /> : null}
      </div>
      <Textarea
        id={id}
        placeholder={placeholder}
        aria-describedby={help ? `${id}-help` : undefined}
        value={shown}
        maxLength={max}
        rows={rows}
        readOnly={readOnly}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={() => {
          if (draft !== null) void save(draft);
        }}
        className="max-h-96 resize-y"
      />
      {help ? <p id={`${id}-help`} className="text-xs text-muted-foreground">{help}</p> : null}
      {shown.length > max * 0.9 ? (
        <span className="self-end text-xs text-muted-foreground tabular-nums">
          {shown.length.toLocaleString("es-ES")}/{max.toLocaleString("es-ES")}
        </span>
      ) : null}
    </div>
  );
}

/**
 * «Duración del gancho»: cada clic se ve al momento y se guarda cuando se deja de pulsar (así
 * pasar de 4 a 7 es un solo guardado y no tres). Lo que se pulsa mientras un guardado está en
 * marcha no se pierde: queda en cola y se guarda lo último en cuanto ese termina
 * (`createLatestSaver`). Mientras hay algo por guardar se enseña lo pulsado; después, lo del vídeo.
 */
function SavedHookSeconds({ value, onSave, disabled }: { value: number; onSave: (seconds: number) => Promise<boolean>; disabled: boolean }) {
  const [draft, setDraft] = useState<number | null>(null);
  // `onSave` cambia en cada pintado: la cola llama siempre a la última.
  const save = useRef(onSave);
  useEffect(() => {
    save.current = onSave;
  });
  const saver = useRef<LatestSaver<number> | null>(null);
  useEffect(() => {
    const created = createLatestSaver<number>((seconds) => save.current(seconds), { delayMs: 450, onIdle: () => setDraft(null) });
    saver.current = created;
    // Al salir de la pantalla, lo que estuviera esperando se guarda ya.
    return () => created.flush();
  }, []);
  return (
    <HookStepper
      value={draft ?? value}
      onChange={(seconds) => {
        setDraft(seconds);
        saver.current?.push(seconds);
      }}
      disabled={disabled}
    />
  );
}

/**
 * «Traducción». En Genjutsu, apagada por defecto (orden del 29/11/2026); en los modelos con voz propia (Muse, Wan,
 * Seedance), encendida: el clip ya habla en el idioma del producto.
 */
function DubDialogueSwitch({ view }: { view: VideoViewJson }) {
  const client = useQueryClient();
  const id = useId();
  const [saving, setSaving] = useState(false);
  const { video, mine } = view;
  async function change(next: boolean) {
    const key = ["video", video.id];
    const before = client.getQueryData<VideoViewJson>(key);
    client.setQueryData<VideoViewJson>(key, (current) => (current ? { ...current, dubDialogue: next } : current));
    setSaving(true);
    try {
      await api(`/api/videos/${video.id}`, { method: "PUT", body: JSON.stringify({ dubDialogue: next }) });
    } catch (error) {
      if (before) client.setQueryData(key, before);
      toast.error(error instanceof Error ? error.message : "No se pudo guardar.");
    } finally {
      setSaving(false);
      void client.invalidateQueries({ queryKey: key });
    }
  }
  return (
    <label htmlFor={id} className={cn("flex min-h-10 shrink-0 items-center gap-2 rounded-md border bg-muted/30 px-3 text-sm font-medium", mine && "cursor-pointer")}>
      <Switch id={id} checked={view.dubDialogue} disabled={!mine || saving} onCheckedChange={(next) => void change(next)} />
      Traducción <span className="text-xs font-normal text-muted-foreground">· {translationHint(view.translationLanguage)}</span>
    </label>
  );
}

/**
 * Tipo de vídeo, «Cambios específicos» (con dictado) y «Qué adaptación quieres» (solo con
 * adaptación). Con «Solo gancho», la duración del gancho y los cuerpos que van detrás (de los
 * cuerpos del producto). Si el vídeo es de un lote con indicaciones para su producto, se ven (no
 * se cambian aquí).
 */
export function BriefPanel({ view }: { view: VideoViewJson }) {
  const { video, mine, productNotes } = view;
  const emergency = mine && video.batchId === null && !video.approvedClipResultId
    ? emergencyQuestion(video, view.analysis?.result?.cardPlan?.segments) : null;
  const save = useSaveBrief(video.id);
  const saveSong = useSaveSong(video.id);
  const kind = kindOf(video.kind);
  const fromScratch = porTomas(kind);
  const adapting = kind === "adaptacion_concepto";
  const usesIdea = adapting || fromScratch;
  const hookOnly = kind === "solo_gancho";

  return (
    <Panel className="gap-4">
      <div className="flex flex-col gap-3 md:flex-row md:flex-wrap md:items-center">
        <Segmented
          label="Tipo de vídeo"
          options={KINDS.map((value) => ({ value, label: KIND_LABELS[value].long, short: KIND_LABELS[value].short, icon: KIND_LABELS[value].icon }))}
          value={kind}
          onChange={(next) => {
            if (next !== kind) void save({ kind: next });
          }}
          disabled={!mine}
          className="shrink-0"
        />
        {hookOnly ? <SavedHookSeconds value={video.hookSeconds} onSave={(hookSeconds) => save({ hookSeconds })} disabled={!mine} /> : null}
        <MusicPicker value={view.song} other={fromScratch && video.audioMode === "original" ? null : video.audioMode} fromScratch={fromScratch} onChange={(choice) => void saveSong(choice)} readOnly={!view.songEditable} className="max-w-64 shrink-0" />
        <div className="shrink-0" title={fromScratch ? undefined : clipModelHint(video.clipModel ?? view.clipModel, view.clipModel)}>
          {mine ? (
            <ClipModelSelect compact fromScratch={fromScratch} allowedChoices={fromScratch ? DESDE_CERO_CLIP_MODELS : undefined} value={fromScratch ? resolveVideoClipModel(video) : video.clipModel ?? view.clipModel} onChange={(clipModel) => clipModel && void save({ clipModel, seedanceConfirmed: clipModel === SEEDANCE ? true : undefined })} />
          ) : (
            <span className="text-sm text-muted-foreground">{fromScratch ? CLIP_MODEL_LABEL[resolveVideoClipModel(video)] : CLIP_MODEL_LABEL[video.clipModel as ClipModelChoice] ?? view.clipModel}</span>
          )}
        </div>
        {emergency && <div className="flex flex-wrap items-center gap-2 text-sm">
          <span>{emergency.text}</span>
          {emergency.options.map(option => <button key={option.value} type="button" className="rounded-md border px-3 py-1" onClick={() => void save(emergencyAnswer(option.value)!)}>{option.label}</button>)}
        </div>}
        {!fromScratch && <DubDialogueSwitch view={view} />}
        {productNotes ? (
          <p className="flex min-w-0 items-start gap-2 text-sm text-muted-foreground" title={productNotes}>
            <Layers className="mt-0.5 size-4 shrink-0" role="img" aria-label="Indicaciones del lote" />
            <span className="line-clamp-2 whitespace-pre-line">{productNotes}</span>
          </p>
        ) : null}
      </div>
      {!fromScratch && view.clipModelProblem ? <p className="text-sm text-destructive">{view.clipModelProblem}</p> : null}
      {(hookOnly || adapting) && (mine || view.bodies.length > 0) ? (
        <div className="flex flex-col gap-2">
          <span className="text-sm font-medium">Cuerpos</span>
          <BodyPicker productId={video.productId} value={video.bodyClipIds} trims={video.bodyClipTrims} onTrimsChange={(bodyClipTrims) => void save({ bodyClipTrims })} onChange={(bodyClipIds) => void save({ bodyClipIds })} readOnly={!mine} />
        </div>
      ) : null}
      {mine || video.note || usesIdea ? (
        <div className={cn("grid gap-4", usesIdea && "lg:grid-cols-2")}>
          {mine || video.note ? (
            <SavedText label="Cambios específicos" max={MAX_NOTE} rows={usesIdea ? 5 : 3} value={video.note} onSave={(note) => save({ note })} readOnly={!mine} dictate />
          ) : null}
          {usesIdea ? (
            <SavedText
              label={kind === "adaptar_referencia" ? "Tu idea (opcional)" : fromScratch ? "Tu idea (de principio a fin)" : "Qué adaptación quieres"}
              placeholder={kind === "adaptar_referencia" ? "Puedes dejarla en blanco" : fromScratch ? "Escribe el vídeo toma a toma: quién sale, dónde, qué hace y en qué orden. Los rótulos que quieras fijos, entre comillas." : undefined}
              help={kind === "adaptar_referencia" ? "Se copia el gancho y se usa el cuerpo del producto." : fromScratch ? "El vídeo de referencia solo marca el ritmo y la edición (planos, cortes, canción y rótulos)." : undefined}
              max={MAX_ADAPTATION}
              rows={5}
              value={video.adaptation}
              onSave={(adaptation) => save({ adaptation })}
              readOnly={!mine}
              dictate
            />
          ) : null}
        </div>
      ) : null}
    </Panel>
  );
}
