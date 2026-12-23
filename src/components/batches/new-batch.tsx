"use client";

import { NO_SONG } from "@/lib/sin-cancion";
import { porTomas } from "@/lib/video-por-tomas";
import { useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { CircleAlert, Copy, FileVideo, Link2, Loader2, MonitorOff, Pencil, Plus, RotateCcw, Send, Tag, Trash2, Upload, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { BodyPicker, HookStepper } from "@/components/library/body-picker";
import { productLabel, type ProductView } from "@/components/products/labels";
import { ActionBar } from "@/components/shell/action-bar";
import { PageHeader } from "@/components/shell/page-header";
import { MusicPicker } from "@/components/songs/music-picker";
import { Button, buttonVariants } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { MERCADOS } from "@/lib/mercados";
import { translationHint } from "@/lib/translation-language";
import { Textarea } from "@/components/ui/textarea";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { MAX_ADAPTATION, MAX_NOTE, MAX_PRODUCT_NOTES } from "@/components/videos/brief-labels";
import { appendDictation, DictateButton } from "@/components/videos/dictate-button";
import type { ProductPhoto } from "@/components/videos/labels";
import { useReferenceUploads } from "@/components/videos/upload-provider";
import { useMac } from "@/components/videos/use-mac";
import { api, ApiError } from "@/lib/api";
import { LinkThumb } from "@/components/videos/link-thumb";
import { frameUrl } from "@/components/videos/labels";
import { ConceptPicker, type ConceptChoice } from "./concept-picker";
import { AdaptationPicker, type AdaptationChoice, RegeneratePicker, type RegenerateChoice } from "./regenerate-picker";
import { linkLabel, parsePastedLinks } from "@/lib/links";
import { cn } from "@/lib/utils";
import { useAvatars } from "@/components/avatars/avatars-screen";
import type { AvatarJson } from "@/components/avatars/labels";
import {
  AvatarPicker,
  avatarBody,
  defaultAvatarChoice,
  KindSegmented,
  ProductCover,
  ProductPicker,
  VariantPicker,
  type AvatarChoice,
  type VariantJson,
} from "./batch-fields";
import { autoBatchName } from "./labels";
import { ReferenceImagesButton, ReferenceImagesField } from "@/components/videos/reference-images";
import type { ReferenceImage } from "@/lib/reference-images";
import { DRAFT_STORAGE_KEY, ownClipModel, submittedClipModel, effectiveEditReference, effectiveRefs, newGroup, nextKey, type Group, type Row, type Source } from "./draft";
import { ClipModelSelect } from "@/components/videos/clip-model-picker";
import { SEEDANCE_26, clipResolutionFor, translationOn, DESDE_CERO_CLIP_MODELS, CLIP_MODEL_HINT, DEFAULT_CLIP_MODEL_CHOICE, SEEDANCE } from "@/lib/clip-models";
import { PhotoPick } from "@/components/videos/photo-pick";
import type { Draft } from "./draft";
import { NewBatchDraftProvider, useNewBatchDraft } from "./draft-provider";
import { checkLink, EditReferenceButton, EditReferenceField } from "./edit-reference";
import { Indications } from "./indications";
import { ADAPTATION_OPERATIONS, ADAPTATION_OPERATION_LABELS, adaptationSummary, inferredAdaptationOperation, type AdaptationOperation } from "@/lib/adaptation-summary";

/** Lo mismo que admite el servidor. */
const MAX_REFERENCE_BYTES = 100 * 1024 * 1024;
const VIDEO_TYPES = /\.(mp4|mov|webm)$/i;
const ACCEPT = "video/mp4,video/quicktime,video/webm,.mp4,.mov,.webm";

const sizeLabel = (bytes: number) =>
  bytes < 1024 * 1024
    ? `${Math.max(1, Math.round(bytes / 1024))} KB`
    : `${(bytes / (1024 * 1024)).toLocaleString("es-ES", { maximumFractionDigits: 1 })} MB`;

const isVideoFile = (file: File) => VIDEO_TYPES.test(file.name) || /^video\/(mp4|quicktime|webm)$/.test(file.type);

const tooBig = (row: Row) => row.source.type === "file" && row.source.file.size > MAX_REFERENCE_BYTES;
/** Archivo soltado antes de recargar: hay que volver a arrastrarlo. */
const isMissing = (row: Row) => row.source.type === "missing";
/** Cómo se llama la tarjeta: el archivo, o el sitio y el código del enlace. */
const rowName = (row: Row) => {
  if (row.source.type === "library") return `Biblioteca · ${row.source.snapshot.family} · ${row.source.snapshot.version.slice(0, 8)}`;
  if (row.source.type === "scratch") return "Desde cero";
  if (row.source.type === "file") return row.source.file.name;
  if (row.source.type === "missing") return row.source.name;
  if (row.source.type === "video") return row.source.playable !== undefined ? row.source.title : `Regenerar · ${row.source.title}`;
  if (row.source.type === "adaptation") return `Adaptar · ${row.source.account} · ${row.source.title}`;
  const { host, code } = linkLabel(row.source.url);
  return code ? `${host} ${code}` : host;
};

/** Miniatura 9:16 de la tarjeta: el primer fotograma del archivo, o la portada del enlace. */
function RowPreview({ row }: { row: Row }) {
  if (row.source.type === "video" && row.source.playable) {
    return <video controls playsInline preload="none" aria-label={row.source.title}
      poster={frameUrl(row.source.videoId, 0, row.source.version)}
      src={`/api/videos/${row.source.videoId}/referencia`}
      className="aspect-[9/16] w-36 shrink-0 self-start rounded-lg bg-black object-contain" />;
  }
  return (
    <div className="relative grid h-[6.25rem] w-14 shrink-0 place-items-center overflow-hidden rounded-lg bg-muted text-muted-foreground ring-1 ring-foreground/[0.06] max-sm:hidden">
      {row.source.type === "file" ? (
        <video src={`${row.source.preview}#t=0.1`} muted playsInline preload="metadata" className="absolute inset-0 size-full object-cover" />
      ) : row.source.type === "missing" || row.source.type === "scratch" || row.source.type === "library" ? (
        <FileVideo className="size-5" aria-hidden />
      ) : row.source.type === "video" || row.source.type === "adaptation" ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={frameUrl(row.source.videoId, 0, row.source.version)} alt="" loading="lazy" className="absolute inset-0 size-full object-cover" />
      ) : (
        <LinkThumb url={row.source.url} />
      )}
    </div>
  );
}

/**
 * Tarjeta de un archivo que se soltó antes de recargar la página: el navegador no lo conserva, así
 * que se vuelve a arrastrar (o elegir) aquí mismo.
 */
function RedropZone({ name, onFile, disabled }: { name: string; onFile: (file: File) => void; disabled: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const take = (files: FileList | null) => {
    const file = files?.[0];
    if (file) onFile(file);
  };
  return (
    <>
      <input
        ref={input}
        type="file"
        accept={ACCEPT}
        className="sr-only"
        tabIndex={-1}
        aria-hidden
        onChange={(event) => {
          take(event.target.files);
          event.target.value = "";
        }}
      />
      <button
        type="button"
        disabled={disabled}
        aria-label={`Vuelve a arrastrar ${name}`}
        onClick={() => input.current?.click()}
        onDragOver={(event) => {
          event.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(event) => {
          event.preventDefault();
          setOver(false);
          take(event.dataTransfer.files);
        }}
        className={cn(
          "flex items-center justify-center gap-2 rounded-lg border border-dashed border-warning/60 bg-warning/5 px-4 py-2.5 text-sm text-foreground transition-colors outline-none hover:bg-warning/10 focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50",
          over && "border-brand bg-brand/5",
        )}
      >
        <RotateCcw className="size-4 text-warning-ink" aria-hidden />
        Vuelve a arrastrar este archivo
      </button>
    </>
  );
}

/**
 * Una sola zona para traer referencias: soltar vídeos (o elegirlos) y, para quien tiene Mac, pegar
 * enlaces (uno por línea; al pegar, con Intro o al salir del campo). Grande mientras el grupo está
 * vacío; después, una franja.
 */
export function SourceZone({
  onFiles,
  onLinks,
  big,
  disabled,
  links,
  offline,
  extra,
}: {
  onFiles: (files: File[]) => void;
  onLinks: (links: string[]) => void;
  /** Otra forma de añadir tarjetas (p. ej. «Regenerar un vídeo»), junto a «Añadir vídeos». */
  extra?: React.ReactNode;
  big: boolean;
  disabled: boolean;
  /** Quien mira puede pegar enlaces (tiene Mac). */
  links: boolean;
  offline: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [text, setText] = useState("");
  const [invalid, setInvalid] = useState(0);
  const hintId = useId();
  const pasteOff = disabled || offline;

  function commit(raw: string) {
    const parsed = parsePastedLinks(raw);
    if (parsed.links.length > 0) onLinks(parsed.links);
    setText(parsed.invalid.join("\n"));
    setInvalid(parsed.invalid.length);
  }
  const hint = !links
    ? null
    : offline
      ? "El Mac no está conectado para traer enlaces. Puedes soltar el archivo del vídeo"
      : invalid > 0
        ? invalid === 1
          ? "No es un enlace de Instagram, TikTok, YouTube o Facebook"
          : `${invalid} no son enlaces de Instagram, TikTok, YouTube o Facebook`
        : null;

  const linkField = links ? (
    <div
      className={cn(
        "flex min-w-0 items-start gap-2 rounded-lg border bg-background px-3 py-2 text-sm transition-colors focus-within:border-brand focus-within:ring-3 focus-within:ring-brand/15 dark:bg-input/30",
        big ? "w-full max-w-md" : "flex-1",
        invalid > 0 && "border-destructive/60",
        pasteOff && "opacity-60",
      )}
    >
      <Link2 className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
      <textarea
        aria-label="Pegar enlaces"
        aria-invalid={invalid > 0 || undefined}
        aria-describedby={hint ? hintId : undefined}
        placeholder="Pega enlaces de Instagram, TikTok…"
        value={text}
        rows={1}
        disabled={pasteOff}
        spellCheck={false}
        onChange={(event) => {
          setText(event.target.value);
          if (invalid > 0) setInvalid(0);
        }}
        onPaste={(event) => {
          event.preventDefault();
          commit(`${text}\n${event.clipboardData.getData("text")}`);
        }}
        onKeyDown={(event) => {
          if (event.key !== "Enter" || event.shiftKey) return;
          event.preventDefault();
          commit(text);
        }}
        onBlur={() => {
          if (text.trim()) commit(text);
        }}
        className={cn("field-sizing-content max-h-32 min-h-5 w-full min-w-0 resize-none bg-transparent text-foreground outline-none placeholder:text-muted-foreground", pasteOff && "cursor-not-allowed")}
      />
    </div>
  ) : null;

  return (
    <div className="flex flex-col gap-1.5">
      <input
        ref={input}
        type="file"
        multiple
        accept={ACCEPT}
        className="sr-only"
        tabIndex={-1}
        aria-hidden
        onChange={(event) => {
          if (event.target.files) onFiles([...event.target.files]);
          event.target.value = "";
        }}
      />
      <div
        role="group"
        aria-label="Añadir referencias"
        onDragOver={(event) => {
          if (disabled) return;
          event.preventDefault();
          setOver(true);
        }}
        onDragLeave={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(false);
        }}
        onDrop={(event) => {
          event.preventDefault();
          setOver(false);
          if (!disabled) onFiles([...event.dataTransfer.files]);
        }}
        className={cn(
          "relative rounded-xl border border-dashed transition-[background-color,border-color] duration-150",
          big ? "flex flex-col items-center gap-4 bg-sunken/60 px-6 py-10 text-center" : "flex flex-wrap items-center gap-3 bg-sunken/40 p-2.5",
          over ? "border-brand bg-brand/5" : "border-foreground/15",
          disabled && "opacity-60",
        )}
      >
        {big ? (
          <>
            <span aria-hidden className="relative flex items-center">
              <span className="grid size-12 -rotate-6 place-items-center rounded-xl bg-card text-muted-foreground shadow-raised ring-1 ring-border">
                <FileVideo className="size-5" />
              </span>
              <span className="-ml-3 grid size-12 rotate-6 place-items-center rounded-xl bg-card text-brand shadow-raised ring-1 ring-border">
                <Upload className="size-5" />
              </span>
            </span>
            <div className="flex flex-col gap-1">
              <p className="text-base font-medium">{links ? "Suelta vídeos o pega enlaces" : "Suelta aquí los vídeos de referencia"}</p>
              <p className="text-sm text-muted-foreground">MP4, MOV o WebM · hasta 100 MB</p>
            </div>
            <div className="flex w-full flex-wrap items-start justify-center gap-2">
              <Button variant="outline" className="h-9 gap-2 px-3.5" disabled={disabled} onClick={() => input.current?.click()}>
                <Upload data-icon="inline-start" />
                Elegir vídeos
              </Button>
              {extra}
              {linkField}
            </div>
          </>
        ) : (
          <>
            <Button variant="ghost" className="h-9 gap-2 px-3 text-muted-foreground" disabled={disabled} onClick={() => input.current?.click()}>
              <Upload data-icon="inline-start" />
              {over ? "Suelta para añadir" : "Añadir vídeos"}
            </Button>
            {extra}
            {linkField}
          </>
        )}
      </div>
      {hint ? (
        <p id={hintId} role={offline ? "status" : "alert"} className={cn("flex items-center gap-1.5 text-xs", offline ? "text-muted-foreground" : "text-destructive")}>
          {offline ? <MonitorOff className="size-3.5 shrink-0" aria-hidden /> : <CircleAlert className="size-3.5 shrink-0" aria-hidden />}
          {hint}
        </p>
      ) : null}
    </div>
  );
}

/** El nombre de la tarjeta; si es un enlace, con el lápiz para cambiarlo (se valida como al pegar). */
function SourceName({ row, index, disabled, onLink }: { row: Row; index: number; disabled: boolean; onLink: (url: string) => void }) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const name = rowName(row);
  const link = row.source.type === "link" ? linkLabel(row.source.url) : null;

  function save() {
    const checked = checkLink(text);
    if ("error" in checked) {
      setError(checked.error);
      return;
    }
    onLink(checked.url);
    setEditing(false);
  }

  if (editing && row.source.type === "link") {
    return (
      <div className="flex min-w-0 flex-col gap-1">
        <div className="flex items-center gap-1.5">
          <Input
            autoFocus
            aria-label="Enlace de la referencia"
            aria-invalid={error !== null || undefined}
            value={text}
            spellCheck={false}
            onChange={(event) => {
              setText(event.target.value);
              setError(null);
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                save();
              } else if (event.key === "Escape") setEditing(false);
            }}
            className="h-8 min-w-0 flex-1"
          />
          <Button className="h-8 px-3" onClick={save}>
            Guardar
          </Button>
          <Button variant="ghost" size="icon" className="size-8" aria-label="Cancelar" onClick={() => setEditing(false)}>
            <X aria-hidden />
          </Button>
        </div>
        {error ? (
          <p role="alert" className="flex items-center gap-1.5 text-xs text-destructive">
            <CircleAlert className="size-3.5 shrink-0" aria-hidden />
            {error}
          </p>
        ) : null}
      </div>
    );
  }

  return (
    <div className="flex min-w-0 items-center gap-2">
      <span className="grid h-5 min-w-5 shrink-0 place-items-center rounded-md bg-muted px-1 text-[11px] font-semibold text-muted-foreground tabular-nums">{index + 1}</span>
      <span className="min-w-0 truncate text-sm font-medium" title={row.source.type === "link" ? row.source.url : name}>
        {link ? link.host : name}
        {link?.code ? <span className="font-normal text-muted-foreground"> · {link.code}</span> : null}
        {row.source.type === "file" || row.source.type === "missing" ? (
          <span className="font-normal text-muted-foreground tabular-nums"> · {sizeLabel(row.source.type === "file" ? row.source.file.size : row.source.size)}</span>
        ) : null}
      </span>
      {row.source.type === "link" ? (
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              className="size-7 shrink-0 text-muted-foreground"
              aria-label="Cambiar enlace"
              disabled={disabled}
              onClick={() => {
                setText(row.source.type === "link" ? row.source.url : "");
                setError(null);
                setEditing(true);
              }}
            >
              <Pencil aria-hidden />
            </Button>
          </TooltipTrigger>
          <TooltipContent>Cambiar enlace</TooltipContent>
        </Tooltip>
      ) : null}
    </div>
  );
}

/**
 * Una tarjeta: la miniatura y el nombre; el tipo (segmentado) y los cambios; a la derecha, la
 * variante, quién sale y la música (cada uno, una imagen que abre su selector visual).
 */
function RowCard({
  row,
  productId,
  product,
  coverPhotoId,
  index,
  photos,
  avatars,
  loadingAvatars,
  avatar,
  library,
  variants,
  busy,
  editReference,
  groupEditReference,
  groupRefs,
  translationLanguage,
  onChange,
  onDuplicate,
  onRemove,
  onRedrop,
}: {
  row: Row;
  productId: number | null;
  product?: ProductView;
  coverPhotoId: number | null;
  index: number;
  photos: ProductPhoto[];
  avatars: ProductPhoto[];
  loadingAvatars: boolean;
  avatar: AvatarChoice | null;
  library: AvatarJson[];
  variants: VariantJson[];
  busy: boolean;
  /** El servidor guarda la «Edición de referencia». */
  editReference: boolean;
  /** La «Edición de referencia» del grupo, la que usa la tarjeta si no tiene la suya. */
  groupEditReference: string;
  /** Las imágenes de referencia del grupo, las que usa la tarjeta si no tiene las suyas. */
  groupRefs: ReferenceImage[];
  /** Idioma del producto (el de la «Traducción»); vacío sin producto. */
  translationLanguage: string;
  onChange: (changes: Partial<Row>) => void;
  onDuplicate: () => void;
  onRemove: () => void;
  onRedrop: (file: File) => void;
}) {
  const name = rowName(row);
  const referenceInput = useRef<HTMLInputElement>(null);
  const inferredOperation = row.source.type === "adaptation" ? inferredAdaptationOperation({ productId: row.source.productId, variantId: row.source.variantId }, { productId, variantId: row.variant }) : null;
  const operation = row.adaptationOperation ?? inferredOperation;
  const summary = operation && row.source.type === "adaptation" ? adaptationSummary(operation, row.source.mechanics) : null;
  const [refOpen, setRefOpen] = useState(false);
  const [imagesOpen, setImagesOpen] = useState(false);
  return (
    <li className="group/row flex max-sm:flex-col gap-4 px-5 py-4 transition-colors hover:bg-foreground/[0.015]">
      <RowPreview row={row} />
      <div className="flex min-w-0 flex-1 flex-col gap-3">
        <div className="flex min-w-0 flex-wrap items-start justify-between gap-3">
          <div className="min-w-48 flex-1 pt-0.5">
            <SourceName row={row} index={index} disabled={busy} onLink={(url) => onChange({ source: { type: "link", url } })} />
          </div>
          <div className="flex flex-wrap items-center justify-end gap-1.5">
            <VariantPicker variants={variants} coverPhotoId={coverPhotoId} value={row.variant} onChange={(variant) => onChange({ variant })} />
            <AvatarPicker
              avatars={avatars}
              library={library}
              loading={loadingAvatars}
              value={avatar}
              onChange={(choice) => onChange({ avatar: choice })}
            />
            <MusicPicker value={row.song} other={porTomas(row.kind) ? (row.noSong ? NO_SONG : null) : "original"} fromScratch={porTomas(row.kind)} onChange={(choice) => onChange({ song: typeof choice === "string" ? null : choice, noSong: choice === NO_SONG, ...(row.source.type === "adaptation" ? { preserveSourceSong: false } : {}) })} className="max-w-40" />
            {row.source.type === "adaptation" && row.source.sourceSongId !== null && !row.song ? <label className="flex h-8 items-center gap-2 rounded-md border px-2.5 text-xs">
              <input type="checkbox" checked={row.preserveSourceSong === true} disabled={busy} onChange={(event) => onChange({ preserveSourceSong: event.target.checked })} />
              Conservar canción del origen
            </label> : null}
            {/* Con canción elegida, el diálogo doblado suena encima de ella (PR 35, orden del dueño del 04/12/2026: no se
                esconde al elegir canción). «Desde cero» no tiene diálogo de la referencia. */}
            {!row.preserveSourceSong && !porTomas(row.kind) ? (
              <TranslationSwitch
                label={`Traducción de ${name}`}
                checked={translationOn(ownClipModel(row), row.dubDialogue)}
                language={translationLanguage}
                country={row.targetCountry}
                onCountry={(targetCountry) => onChange({ targetCountry })}
                disabled={busy}
                onChange={(dubDialogue) => onChange({ dubDialogue })}
              />
            ) : porTomas(row.kind) ? (
              <CountrySelect label={`Idioma de ${name}`} value={row.targetCountry} language={translationLanguage} disabled={busy} onChange={(targetCountry) => onChange({ targetCountry, ...(targetCountry ? { dubDialogue: undefined } : {}) })} />
            ) : null}
            <span title={porTomas(row.kind) ? undefined : CLIP_MODEL_HINT[ownClipModel(row)]}>
              <ClipModelSelect compact fromScratch={porTomas(row.kind)} allowedChoices={porTomas(row.kind) ? DESDE_CERO_CLIP_MODELS : row.source.type === "library" ? [DEFAULT_CLIP_MODEL_CHOICE, SEEDANCE_26, SEEDANCE] : undefined} label={`Modelo de ${name}`} value={ownClipModel(row)} onChange={(clipModel) => clipModel && onChange({ clipModel, clipModelExplicit: true, seedanceConfirmed: clipModel === SEEDANCE })} />
            </span>
            <span className="mx-1 h-5 w-px bg-border" aria-hidden />
            <ReferenceImagesButton count={row.refs?.length ?? 0} inherited={groupRefs.length} open={imagesOpen} onOpenChange={setImagesOpen} />
            {editReference && row.source.type !== "scratch" ? <EditReferenceButton value={row.editReference} inherited={groupEditReference} open={refOpen} onOpenChange={setRefOpen} /> : null}
            <Tooltip>
              <TooltipTrigger asChild>
                <Button variant="ghost" size="icon" className="size-8 text-muted-foreground" aria-label={`Duplicar ${name}`} disabled={busy} onClick={onDuplicate}>
                  <Copy aria-hidden />
                </Button>
              </TooltipTrigger>
              <TooltipContent>Duplicar</TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button variant="ghost" size="icon" className="size-8 text-muted-foreground hover:text-destructive" aria-label={`Quitar ${name}`} disabled={busy} onClick={onRemove}>
                  <Trash2 aria-hidden />
                </Button>
              </TooltipTrigger>
              <TooltipContent>Quitar</TooltipContent>
            </Tooltip>
          </div>
        </div>
        <div className="flex flex-wrap items-start gap-2.5">
          {row.source.type === "library" ? <select aria-label="Alcance del concepto" className="h-9 rounded-md border bg-background px-2 text-sm" disabled={busy} value={row.source.scope} onChange={(event) => { const scope = event.target.value as "solo_gancho" | "completo"; if (row.source.type === "library") onChange({ source: { ...row.source, scope }, kind: scope === "solo_gancho" ? "solo_gancho" : "adaptacion_concepto" }); }}><option value="completo">Concepto completo</option><option value="solo_gancho" disabled={row.source.snapshot.type === "cuerpo"}>Solo gancho</option></select> : row.source.type === "adaptation" ? (
            <select aria-label="Operación de adaptación" className="h-9 rounded-md border bg-background px-2 text-sm" disabled={busy} value={row.adaptationOperation ?? "auto"} onChange={(event) => onChange({ adaptationOperation: event.target.value === "auto" ? undefined : event.target.value as AdaptationOperation })}>
              <option value="auto">{inferredOperation ? ADAPTATION_OPERATION_LABELS[inferredOperation] : "Según el destino"} · automático</option>
              {ADAPTATION_OPERATIONS.map((value) => <option key={value} value={value}>{ADAPTATION_OPERATION_LABELS[value]}</option>)}
            </select>
          ) : row.source.type === "scratch" ? <span className="text-sm font-medium">Desde cero</span> : <KindSegmented value={row.kind} onChange={(kind) => onChange({ kind })} className="max-w-full overflow-x-auto" />}
          <div className="relative min-w-60 flex-1">
            <Textarea
              aria-label="Cambios específicos"
              placeholder="Cambios específicos"
              value={row.note}
              maxLength={MAX_NOTE}
              rows={1}
              onChange={(event) => onChange({ note: event.target.value })}
              className="field-sizing-content max-h-96 min-h-16 resize-y py-1.5 pr-9"
            />
            <DictateButton iconOnly className="absolute top-1 right-1" onText={(text) => onChange({ note: appendDictation(row.note, text).slice(0, MAX_NOTE) })} />
          </div>
        </div>
        {row.source.type === "video" && row.kind === "adaptacion_concepto" && row.adaptationOperation && (
          <select aria-label="Operación de adaptación" className="h-9 rounded-md border bg-background px-2 text-sm" disabled={busy}
            value={row.adaptationOperation} onChange={e => onChange({ adaptationOperation: e.target.value as AdaptationOperation })}>
            {ADAPTATION_OPERATIONS.map(value => <option key={value} value={value}>{ADAPTATION_OPERATION_LABELS[value]}</option>)}
          </select>
        )}
        {row.clipResolution !== undefined && <details className="text-sm">
          <summary className="cursor-pointer">Entorno, resolución, imágenes y rótulos · {clipResolutionFor(ownClipModel(row), row.clipResolution)}</summary>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            {productId && <PhotoPick role="entorno" productId={productId} photos={photos} selectedId={row.environmentPhotoId ?? null} onSelect={environmentPhotoId => onChange({ environmentPhotoId })} readOnly={busy} />}
            <label>Resolución <select value={clipResolutionFor(ownClipModel(row), row.clipResolution)} onChange={e => onChange({ clipResolution: e.target.value })}>
              {["480p", "720p", "1080p"].filter(r => r === clipResolutionFor(ownClipModel(row), r)).map(r => <option key={r}>{r}</option>)}
            </select></label>
            <label>Imágenes <select value={row.frameCount ?? ""} onChange={e => onChange({ frameCount: Number(e.target.value) || null })}>
              <option value="">Del lote</option>
              {[1,2,3,4].map(n => <option key={n}>{n}</option>)}
            </select></label>
            <Input aria-label="Rótulo principal" placeholder="Rótulo principal" maxLength={200} value={row.editMainText ?? ""} onChange={e => onChange({ editMainText: e.target.value || null })} />
            <Input aria-label="CTA" placeholder="CTA" maxLength={200} value={row.editCtaText ?? ""} onChange={e => onChange({ editCtaText: e.target.value || null })} />
          </div>
        </details>}
        {row.kind === "solo_gancho" && productId !== null ? <div className="flex flex-wrap items-center gap-2">
          <input ref={referenceInput} type="file" accept="video/mp4,video/quicktime,video/webm,.mp4,.mov,.webm" className="hidden" aria-label="Vídeo de referencia del gancho" onChange={(event) => { const file = event.target.files?.[0]; if (file) onRedrop(file); event.target.value = ""; }} />
          <Button type="button" variant={row.source.type === "library" ? "ghost" : "secondary"} className="h-9" disabled={busy} onClick={() => { if (row.source.type === "library" && row.referenceSource) onChange({ source: row.referenceSource }); else referenceInput.current?.click(); }}>Desde referencia</Button>
          <ConceptPicker productId={productId} products={product ? [product] : []} disabled={busy} hookOnly initialVariant={row.variant} onPick={(choice) => onChange({ ...(row.source.type !== "library" ? { referenceSource: row.source } : {}), source: { type: "library", snapshot: choice.snapshot, scope: "solo_gancho" }, kind: "solo_gancho", variant: choice.variantId, hookSeconds: choice.snapshot.family === "1,2,3" ? 6 : row.hookSeconds, clipModel: DEFAULT_CLIP_MODEL_CHOICE, clipModelExplicit: false })} />
        </div> : null}
        {row.source.type === "library" ? <div className="space-y-1 text-xs text-muted-foreground"><p>{row.source.snapshot.fixedMechanic.description} · Adaptación nueva pendiente de aprobación.</p><p>Muse Video 2.0 por defecto. Genjutsu y Wan requieren un vídeo fuente reproducible, que esta versión histórica no tiene adjunto.</p></div> : null}
        {summary ? <div className="flex flex-col gap-1 text-xs text-muted-foreground"><p>Se conserva: {summary.preserved}.</p><p>Se adapta: {summary.adapted}.</p></div> : null}
        {row.source.type === "missing" ? <RedropZone name={name} onFile={onRedrop} disabled={busy} /> : null}
        {(row.kind === "adaptacion_concepto" || porTomas(row.kind)) ? (
          <div className="flex flex-col gap-1.5">
            {porTomas(row.kind) ? <label htmlFor={`idea-${row.key}`} className="text-sm font-medium">{row.kind === "adaptar_referencia" ? "Tu idea (opcional)" : "Tu idea (de principio a fin)"}</label> : null}
            <Textarea
              id={`idea-${row.key}`}
              aria-label={row.kind === "adaptar_referencia" ? "Tu idea (opcional)" : porTomas(row.kind) ? "Tu idea (de principio a fin)" : "Qué adaptación quieres"}
              placeholder={row.kind === "adaptar_referencia" ? "Opcional" : porTomas(row.kind) ? "Escribe el vídeo toma a toma: quién sale, dónde, qué hace y en qué orden. Los rótulos que quieras fijos, entre comillas." : row.note.trim() ? "Qué adaptación quieres (opcional: ya vale lo de Indicaciones)" : "Qué adaptación quieres"}
              value={row.adaptation}
              maxLength={MAX_ADAPTATION}
              rows={2}
              onChange={(event) => onChange({ adaptation: event.target.value })}
              className={cn("min-h-16 resize-y", row.adaptation.trim() === "" && row.note.trim() === "" && (porTomas(row.kind) ? "border-brand/40" : "border-kind-adapt/40"))}
            />
            {porTomas(row.kind) ? <p className="text-xs text-muted-foreground">{row.kind === "adaptar_referencia" ? "Copia el gancho y usa el cuerpo del producto." : row.source.type === "scratch" ? "Claude decide las tomas y su duración a partir de tu idea. Elige la canción de la biblioteca." : "La referencia solo marca el ritmo y la edición (planos, cortes y rótulos)."}</p> : null}
          </div>
        ) : null}
        {(row.kind === "solo_gancho" || row.kind === "adaptacion_concepto") && productId !== null ? (
          <div className="flex flex-wrap items-start gap-x-4 gap-y-3">
            {row.kind === "solo_gancho" ? <HookStepper value={row.hookSeconds} onChange={(hookSeconds) => onChange({ hookSeconds })} disabled={busy} /> : null}
            <BodyPicker productId={productId} value={row.bodies} trims={row.bodyClipTrims} onTrimsChange={(bodyClipTrims) => onChange({ bodyClipTrims })} onChange={(bodies) => onChange({ bodies })} className="min-w-0 flex-1" />
          </div>
        ) : null}
        {imagesOpen || (row.refs?.length ?? 0) > 0 ? (
          <ReferenceImagesField value={row.refs ?? []} inherited={groupRefs} onChange={(refs) => onChange({ refs })} disabled={busy} compact />
        ) : null}
        {editReference && row.source.type !== "scratch" && refOpen ? (
          <EditReferenceField value={row.editReference} onSave={(url) => onChange({ editReference: url ?? "" })} onClose={() => setRefOpen(false)} />
        ) : null}
        {row.error ? (
          <p role="alert" className="flex items-center gap-1.5 text-sm text-destructive">
            <CircleAlert className="size-4 shrink-0" aria-hidden />
            {row.error}
          </p>
        ) : null}
      </div>
    </li>
  );
}

/** País e idioma de un vídeo (orden de Emmanuel, 23/12/2026); sin elegir, los del producto. */
function CountrySelect({ label, value, language, onChange, disabled }: { label: string; value: string | undefined; language: string; onChange: (country: string | undefined) => void; disabled?: boolean }) {
  return (
    <select
      aria-label={label}
      value={value ?? ""}
      disabled={disabled}
      onChange={(event) => onChange(event.target.value || undefined)}
      className="h-8 max-w-56 rounded-md border bg-background px-2 text-sm"
    >
      <option value="">{language ? `Del producto (${translationHint(language).replace("al ", "")})` : "El de cada producto"}</option>
      {MERCADOS.map((mercado) => (
        <option key={mercado.pais} value={mercado.pais}>{`${mercado.bandera} ${mercado.nombre} · ${translationHint(mercado.idioma).replace("al ", "")}`}</option>
      ))}
    </select>
  );
}

/** «Traducción» y a qué país: el diálogo, los textos y la localización del vídeo van en ese idioma. */
function TranslationSwitch({ label, checked, language, country, onCountry, onChange, disabled }: { label: string; checked: boolean; language: string; country: string | undefined; onCountry: (country: string | undefined) => void; onChange: (next: boolean) => void; disabled?: boolean }) {
  const id = useId();
  return (
    <span className="flex flex-wrap items-center gap-1.5">
      <label htmlFor={id} className="flex h-8 items-center gap-2 rounded-md border bg-muted/30 px-2.5 text-sm font-medium">
        <Switch id={id} aria-label={label} checked={checked} disabled={disabled} onCheckedChange={onChange} />
        Traducción
      </label>
      {checked ? <CountrySelect label={`País de la ${label.charAt(0).toLowerCase()}${label.slice(1)}`} value={country} language={language} disabled={disabled} onChange={onCountry} /> : null}
    </span>
  );
}

/** «Descartar borrador», con confirmación: vacía el formulario entero. */
function DiscardDraft({ onDiscard }: { onDiscard: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="ghost" className="h-9 gap-2 px-3 text-muted-foreground hover:text-destructive">
          <Trash2 data-icon="inline-start" />
          Descartar borrador
        </Button>
      </DialogTrigger>
      <DialogContent className="gap-6 p-6 sm:max-w-sm" aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle>¿Descartar el borrador?</DialogTitle>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" className="h-10 px-4" onClick={() => setOpen(false)}>
            Cancelar
          </Button>
          <Button
            variant="destructive"
            className="h-10 px-4"
            onClick={() => {
              onDiscard();
              setOpen(false);
            }}
          >
            Descartar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Cabecera de un producto del lote: la portada grande (la de la variante elegida para las tarjetas
 * nuevas) y, a su lado, el producto, el tipo de las tarjetas nuevas, las variantes como muestras
 * y las «Indicaciones» plegadas.
 */
function GroupHeader({
  group,
  product,
  products,
  variants,
  removable,
  busy,
  onProduct,
  onChange,
  onRemove,
}: {
  group: Group;
  product: ProductView | undefined;
  products: ProductView[];
  variants: VariantJson[];
  removable: boolean;
  busy: boolean;
  onProduct: (productId: number) => void;
  onChange: (change: Partial<Group>) => void;
  onRemove: () => void;
}) {
  const [notesOpen, setNotesOpen] = useState(group.notes.trim() !== "");
  const [refOpen, setRefOpen] = useState(false);
  const [imagesOpen, setImagesOpen] = useState(false);
  const variant = variants.find((v) => v.id === group.variant);
  const coverId = variant?.articlePhotoIds[0] ?? product?.coverPhotoId ?? null;
  return (
    <div className="flex gap-5 p-5">
      <span className="relative grid size-20 shrink-0 place-items-center overflow-hidden rounded-xl bg-muted sm:size-28 text-muted-foreground shadow-card ring-1 ring-foreground/[0.06]">
        {coverId ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img key={coverId} src={`/api/fotos/${coverId}`} alt="" className="absolute inset-0 size-full animate-in object-cover duration-200 fade-in-0" />
        ) : (
          <ProductCover product={undefined} className="size-full rounded-none bg-transparent ring-0" />
        )}
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-3">
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2">
          <div className="flex min-w-44 items-center gap-2">
            <ProductPicker products={products} value={group.productId} onChange={onProduct} />
            {group.rows.length > 0 ? (
              <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground tabular-nums">{group.rows.length}</span>
            ) : null}
          </div>
          <div className="ml-auto flex items-center gap-2">
            {group.clipModelExplicit && <ClipModelSelect compact label="Modelo del producto" value={group.clipModel} onChange={clipModel => clipModel && onChange({ clipModel })} />}
            {group.kind === "solo_gancho" ? <HookStepper value={group.hookSeconds} onChange={(hookSeconds) => onChange({ hookSeconds })} disabled={busy} /> : null}
            {removable ? (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button variant="ghost" size="icon" className="size-8 text-muted-foreground" aria-label={`Quitar ${product?.name ?? "este producto"} del lote`} disabled={busy} onClick={onRemove}>
                    <X aria-hidden />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Quitar del lote</TooltipContent>
              </Tooltip>
            ) : null}
          </div>
        </div>
        {product ? (
          <>
            {/* La variante se elige en cada tarjeta, nunca para todo el producto (orden de Emmanuel, 26/11/2026). */}
            <div className="flex min-w-0 items-start gap-3">
              <Indications value={group.notes} open={notesOpen} onOpenChange={setNotesOpen} className="min-w-0 flex-1">
                <Textarea
                  autoFocus={group.notes === ""}
                  aria-label={`Indicaciones para los vídeos de ${product.name}`}
                  placeholder={`Para todos los vídeos de ${product.name}`}
                  value={group.notes}
                  maxLength={MAX_PRODUCT_NOTES}
                  rows={2}
                  onChange={(event) => onChange({ notes: event.target.value })}
                  className="min-h-16 resize-y"
                />
              </Indications>
              <ReferenceImagesButton count={group.refs?.length ?? 0} inherited={0} open={imagesOpen} onOpenChange={setImagesOpen} />
              <EditReferenceButton value={group.editReference} open={refOpen} onOpenChange={setRefOpen} />
            </div>
            {imagesOpen || (group.refs?.length ?? 0) > 0 ? (
              <ReferenceImagesField value={group.refs ?? []} onChange={(refs) => onChange({ refs })} disabled={busy} compact />
            ) : null}
            {refOpen ? (
              <EditReferenceField
                value={group.editReference}
                onSave={(url) => onChange({ editReference: url ?? "" })}
                onClose={() => setRefOpen(false)}
              />
            ) : null}
          </>
        ) : null}
      </div>
    </div>
  );
}

export function CopyBatch({ id }: { id: string }) {
  const copy = useQuery({
    queryKey: ["duplicate-batch", id],
    queryFn: () => api<Draft>(`/api/lotes/${encodeURIComponent(id)}/duplicar`),
    retry: false,
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  if (copy.isError) return <p role="alert">{copy.error.message}</p>;
  if (!copy.data) return <p>Cargando lote…</p>;
  return <NewBatchDraftProvider initial={copy.data} storageKey={`${DRAFT_STORAGE_KEY}:copia:${id}`}><NewBatch /></NewBatchDraftProvider>;
}

/**
 * `/lotes/nuevo`, agrupado por producto: cada grupo tiene su producto (portada grande y variantes
 * como muestras), sus «Indicaciones» y sus tarjetas (una por referencia que se suelta o enlace que
 * se pega). La variante y el tipo del grupo son los que reciben las tarjetas nuevas. Cada tarjeta
 * elige tipo, cambios, variante, quién sale y música; con «Solo gancho», además la duración del
 * gancho y los cuerpos. «Enviar lote» (un solo botón, como el «Preparar lote» de Codex) crea el lote
 * (con un nombre automático si se deja vacío), guarda las indicaciones, crea los vídeos, pone las
 * subidas en la cola (como mucho 2 a la vez) y lo envía: desde ahí va solo hasta «Revisar
 * imágenes». Los vídeos de enlace se crean ya con su enlace y los trae el Mac de quien los crea.
 *
 * Pegar enlaces está disponible con un Mac propio o compartido conectado.
 */
export function NewBatch() {
  const router = useRouter();
  const client = useQueryClient();
  const { enqueue } = useReferenceUploads();
  const mac = useMac();
  const editReference = true; // el servidor ya guarda `editReferenceUrl`
  // Todo el formulario vive en el borrador del diseño: salir y volver no pierde nada.
  const { draft, setFrameCount, setAutoAnalyze, hasDraft, setName, setGroups, setBatchId, setDubDialogue, setTargetCountry, preview, release, clear } = useNewBatchDraft();
  const { name, autoAnalyze, groups, batchId } = draft;
  const [busy, setBusy] = useState(false);

  const products = useQuery({
    queryKey: ["products"],
    queryFn: () => api<{ products: ProductView[] }>("/api/productos"),
  });
  const productList = useMemo(() => products.data?.products ?? [], [products.data]);
  const productOf = (id: number | null) => productList.find((product) => product.id === id);

  const productIds = [...new Set(groups.map((group) => group.productId).filter((id): id is number => id !== null))];
  const photoQueries = useQueries({
    queries: productIds.map((id) => ({
      queryKey: ["photos", id],
      queryFn: () => api<{ photos: ProductPhoto[] }>(`/api/productos/${id}/fotos`),
    })),
  });
  const variantQueries = useQueries({
    queries: productIds.map((id) => ({
      queryKey: ["variants", id],
      queryFn: () => api<{ variants: VariantJson[] }>(`/api/productos/${id}/variantes`),
    })),
  });
  const variantsOf = (id: number | null): VariantJson[] => {
    const index = id === null ? -1 : productIds.indexOf(id);
    return (index >= 0 ? variantQueries[index]?.data?.variants : undefined) ?? [];
  };
  const libraryQuery = useAvatars();
  const library = useMemo(() => (libraryQuery.data?.avatars ?? []).filter((avatar) => !avatar.retired), [libraryQuery.data]);
  const avatarsOf = (id: number | null) => {
    const index = id === null ? -1 : productIds.indexOf(id);
    const query = index >= 0 ? photoQueries[index] : undefined;
    return { loading: !query?.data, avatars: (query?.data?.photos ?? []).filter((photo) => photo.role === "avatar") };
  };
  /** El avatar que se mandará: el elegido o, si no, «Automático» (`defaultAvatarChoice`). */
  const avatarOf = (group: Group, row: Row): AvatarChoice | null => {
    if (row.avatar !== null) return row.avatar;
    return defaultAvatarChoice(productOf(group.productId));
  };

  /** Una tarjeta nueva, con el tipo, la duración del gancho y la variante que tenga elegidos su grupo. */
  const newRow = (source: Source, group: Pick<Group, "kind" | "hookSeconds" | "variant" | "clipModel" | "clipModelExplicit">): Row => ({
    key: nextKey("fila"),
    source,
    avatar: null,
    // Cada tarjeta elige su variante; el grupo ya no la impone (orden de Emmanuel, 26/11/2026).
    variant: null,
    kind: group.kind,
    adaptation: "",
    hookSeconds: group.hookSeconds,
    bodies: [],
    note: "",
    editReference: "",
    song: null,
    clipModel: group.clipModelExplicit ? group.clipModel : DEFAULT_CLIP_MODEL_CHOICE,
    clipModelExplicit: group.clipModelExplicit ?? false,
    refs: [],
    // La «Traducción» de todo el lote, si está marcada.
    dubDialogue: draft.dubDialogue,
    targetCountry: draft.targetCountry,
    open: false,
    error: null,
  });

  const updateGroup = (key: string, change: (group: Group) => Group) => setGroups((all) => all.map((group) => (group.key === key ? change(group) : group)));
  const updateRow = (groupKey: string, rowKey: string, changes: Partial<Row>) =>
    updateGroup(groupKey, (group) => ({ ...group, rows: group.rows.map((row) => (row.key === rowKey ? { ...row, ...changes } : row)) }));

  function addFiles(groupKey: string, files: File[]) {
    const defaults = groups.find((group) => group.key === groupKey) ?? newGroup();
    const videos = files.filter(isVideoFile);
    if (videos.length < files.length) toast.error("Solo vídeos MP4, MOV o WebM.");
    const rows = videos.map((file): Row => {
      const row = newRow({ type: "file", file, preview: preview(file) }, defaults);
      return { ...row, error: tooBig(row) ? "Pesa más de 100 MB." : null };
    });
    updateGroup(groupKey, (group) => ({ ...group, rows: [...group.rows, ...rows] }));
  }

  /** Cada enlace pegado es una tarjeta más; uno que ya está en el grupo no se repite. */
  function addLinks(groupKey: string, links: string[]) {
    updateGroup(groupKey, (group) => {
      const present = new Set(group.rows.flatMap((row) => (row.source.type === "link" ? [row.source.url] : [])));
      const fresh = links.filter((url) => !present.has(url));
      return { ...group, rows: [...group.rows, ...fresh.map((url) => newRow({ type: "link", url }, group))] };
    });
  }

  /** El mismo cambio de producto desde la cabecera y desde los dos selectores. */
  const groupWithProduct = (group: Group, productId: number): Group => group.productId === productId ? group : ({ ...group, productId, variant: null, rows: group.rows.map((row) => ({ ...row, avatar: null, environmentPhotoId: null, variant: null, bodies: [], bodyClipTrims: {} })) });

  /** «Regenerar un vídeo»: reutiliza la referencia y el tipo del vídeo elegido. */
  function addRegeneration(groupKey: string, choice: RegenerateChoice) {
    updateGroup(groupKey, (group) => {
      group = groupWithProduct(group, choice.productId);
      const row = newRow({ type: "video", videoId: choice.videoId, title: choice.title, version: choice.version }, group);
      return { ...group, rows: [...group.rows, { ...row, kind: choice.kind, hookSeconds: choice.hookSeconds, ...(choice.noSong ? { noSong: true } : {}) }] };
    });
  }

  function addConcept(groupKey: string, choice: ConceptChoice) {
    updateGroup(groupKey, (group) => {
      group = groupWithProduct(group, choice.productId);
      const row = newRow({ type: "library", snapshot: choice.snapshot, scope: choice.scope }, group);
      return { ...group, rows: [...group.rows, { ...row, kind: choice.scope === "solo_gancho" ? "solo_gancho" : "adaptacion_concepto", variant: choice.variantId, hookSeconds: choice.snapshot.family === "1,2,3" ? 6 : row.hookSeconds, clipModel: DEFAULT_CLIP_MODEL_CHOICE, clipModelExplicit: false, open: true }] };
    });
  }

  function addAdaptation(groupKey: string, choice: AdaptationChoice) {
    updateGroup(groupKey, (group) => {
      group = groupWithProduct(group, choice.targetProductId);
      const row = newRow({ type: "adaptation", videoId: choice.videoId, title: choice.title, version: choice.version, productId: choice.productId, variantId: choice.variantId, account: choice.account, tramos: choice.tramos, shots: choice.shots, snapshotSha256: choice.snapshotSha256, sourceSongId: choice.sourceSongId, mechanics: choice.mechanics }, group);
      return { ...group, rows: [...group.rows, { ...row, kind: "adaptacion_concepto", clipModel: row.clipModel }] };
    });
  }

  function duplicate(groupKey: string, row: Row) {
    updateGroup(groupKey, (group) => {
      const at = group.rows.findIndex((r) => r.key === row.key);
      const source: Source = row.source.type === "file" ? { ...row.source, preview: preview(row.source.file) } : row.source;
      const copy: Row = { ...row, seedanceConfirmed: false, key: nextKey("fila"), source, ...(row.referenceSource?.type === "file" ? { referenceSource: { ...row.referenceSource, preview: preview(row.referenceSource.file) } } : {}), error: tooBig(row) ? row.error : null };
      return { ...group, rows: [...group.rows.slice(0, at + 1), copy, ...group.rows.slice(at + 1)] };
    });
  }

  /** El archivo de una tarjeta que se soltó antes de recargar, otra vez en memoria. */
  function redrop(groupKey: string, row: Row, file: File) {
    if (!isVideoFile(file)) {
      toast.error("Solo vídeos MP4, MOV o WebM.");
      return;
    }
    const next: Row = { ...row, source: { type: "file", file, preview: preview(file) } };
    updateRow(groupKey, row.key, { source: next.source, error: tooBig(next) ? "Pesa más de 100 MB." : null });
  }

  function removeRow(groupKey: string, row: Row) {
    release(row);
    updateGroup(groupKey, (group) => ({ ...group, rows: group.rows.filter((r) => r.key !== row.key) }));
  }

  function removeGroup(group: Group) {
    group.rows.forEach(release);
    setGroups((all) => all.filter((g) => g.key !== group.key));
  }

  const rowCount = groups.reduce((sum, group) => sum + group.rows.length, 0);
  const allRows = groups.flatMap((group) => group.rows);
  const translatable = allRows.filter((row) => !porTomas(row.kind));
  // El idioma de la «Traducción» de todo el lote: el de sus productos (si son de varios idiomas, cada vídeo el suyo).
  const lotLanguages = [...new Set(groups.map((group) => productOf(group.productId)?.language).filter((l): l is string => Boolean(l)))];
  const lotLanguage = lotLanguages.length === 1 ? lotLanguages[0] : "";
  const filled = groups.filter((group) => group.rows.length > 0);
  const anyTooBig = groups.some((group) => group.rows.some(tooBig));
  const anyMissing = groups.some((group) => group.rows.some(isMissing));
  const complete = filled.every(
    (group) =>
      group.productId !== null &&
      group.rows.every((row) => avatarOf(group, row) !== null && (!["adaptacion_concepto", "desde_cero"].includes(row.kind) || row.adaptation.trim() !== "" || (row.source.type !== "scratch" && row.note.trim() !== "") || row.source.type === "adaptation" || row.source.type === "library")),
  );
  const automaticName = autoBatchName(new Date(), filled.map((group) => productOf(group.productId)?.name ?? ""));
  const canCreate = rowCount > 0 && complete && !anyTooBig && !anyMissing && !busy;

  async function create() {
    if (!canCreate) return;
    setBusy(true);
    try {
      let id = batchId;
      if (id === null) {
        const body = { name: name.trim() || automaticName, autoAnalyze, frameCount: draft.frameCount, dubDialogue: draft.dubDialogue === true };
        id = (await api<{ batch: { id: number } }>("/api/lotes", { method: "POST", body: JSON.stringify(body) })).batch.id;
        setBatchId(id);
      }
      const done = new Set<string>();
      for (const group of filled) {
        // Las indicaciones antes que los vídeos: así el primer desglose ya las lleva.
        try {
          await api(`/api/lotes/${id}/productos/${group.productId}`, {
            method: "PUT",
            body: JSON.stringify({
              notes: group.notes.trim() || null,
              ...(editReference ? { editReferenceUrl: group.editReference.trim() || null } : {}),
              // El modelo del grupo (pasa a los vídeos del grupo sin uno propio).
              clipModel: group.clipModelExplicit ? group.clipModel : null,
            }),
          });
        } catch (error) {
          toast.error(error instanceof Error ? error.message : "No se pudieron guardar las indicaciones.");
          continue;
        }
        // De uno en uno: así los vídeos quedan numerados en el orden de las tarjetas.
        for (const row of group.rows) {
          const avatar = avatarOf(group, row);
          try {
            const { video } = await api<{ video: { id: number } }>(`/api/lotes/${id}/videos`, {
              method: "POST",
              body: JSON.stringify({
                productId: group.productId,
                ...avatarBody(avatar!),
                variantId: row.variant,
                environmentPhotoId: row.environmentPhotoId,
                clipResolution: row.clipResolution,
                frameCount: row.frameCount,
                editMainText: row.editMainText,
                editCtaText: row.editCtaText,
                kind: row.kind,
                // Lo escrito en «Indicaciones» basta como adaptación (orden de Emmanuel, 01/12/2026: no se exige rellenar las dos).
                adaptation: row.kind === "adaptar_referencia" ? row.adaptation.trim() || null : ["adaptacion_concepto", "desde_cero"].includes(row.kind) ? row.adaptation.trim() || row.note.trim() : null,
                ...(row.kind === "solo_gancho" ? { hookSeconds: row.hookSeconds } : {}),
                ...(["solo_gancho", "adaptacion_concepto"].includes(row.kind) ? { bodyClipIds: row.bodies, bodyClipTrims: Object.fromEntries(Object.entries(row.bodyClipTrims ?? {}).filter(([id]) => row.bodies.includes(Number(id)))) } : {}),
                note: row.note.trim() || null,
                songId: row.song?.id ?? (row.noSong && porTomas(row.kind) ? NO_SONG : null),
                // El modelo del vídeo: el de la tarjeta o, en «Automático», el de su grupo.
                clipModel: submittedClipModel(row),
                seedanceConfirmed: row.seedanceConfirmed === true,
                // «Traducción»: la voz del propio clip (Muse, Wan, Seedance) o ElevenLabs en el montaje (Genjutsu).
                dubDialogue: translationOn(ownClipModel(row), row.dubDialogue),
                // El país de la «Traducción»; apagada, el del producto.
                targetCountry: translationOn(ownClipModel(row), row.dubDialogue) ? row.targetCountry ?? null : null,
                // Las imágenes de referencia subidas a mano: las de la tarjeta o, si no tiene, las de su grupo.
                references: effectiveRefs(group, row),
                // La «Edición de referencia»: la de la tarjeta o, si no tiene, la de su grupo.
                ...(editReference && row.source.type !== "scratch" ? { editReferenceUrl: effectiveEditReference(group, row) || null } : {}),
                // Con enlace, el vídeo nace esperando al Mac; con archivo, se sube después.
                ...(row.source.type === "scratch" ? { source: { type: "scratch" } } : {}),
                ...(row.source.type === "library" ? { conceptVersion: row.source.snapshot.version, conceptScope: row.source.scope } : {}),
                ...(row.source.type === "link" ? { linkUrl: row.source.url } : {}),
                // «Regenerar un vídeo»: reutiliza la referencia preparada (y el desglose) de ese vídeo.
                ...(row.source.type === "video" ? { regenerateFrom: row.source.videoId, adaptationOperation: row.adaptationOperation } : {}),
                ...(row.source.type === "adaptation" ? { adaptFrom: row.source.videoId, ...(row.source.shots ? { adaptationShots: row.source.shots } : { adaptationTramos: row.source.tramos }), adaptationSnapshotSha256: row.source.snapshotSha256, preserveSourceSong: row.preserveSourceSong === true, ...(row.adaptationOperation ? { adaptationOperation: row.adaptationOperation } : {}) } : {}),
              }),
            });
            if (row.source.type === "file") enqueue(video.id, row.source.file);
            done.add(row.key);
          } catch (error) {
            updateRow(group.key, row.key, { error: error instanceof Error ? error.message : "No se pudo crear." });
          }
        }
      }
      // Un solo botón, como el «Preparar lote» de Codex: crear, subir y enviar. El envío autoriza las
      // imágenes; lo que aún se sube o trae el Mac se desglosa en cuanto llega.
      if (done.size > 0) {
        try {
          await api(`/api/lotes/${id}/enviar`, { method: "POST" });
        } catch (error) {
          // Un lote ya enviado (al añadir vídeos) sigue solo: no es un error.
          if (!(error instanceof ApiError && error.status === 409)) throw error;
        }
      }
      void client.invalidateQueries({ queryKey: ["batches"] });
      if (done.size === rowCount) {
        // Todo enviado: el borrador se vacía (los archivos siguen en la cola de subida).
        clear();
        router.push(`/lotes/${id}`);
        return;
      }
      // Las vistas previas de las tarjetas creadas ya no hacen falta.
      for (const group of groups) for (const row of group.rows) if (done.has(row.key)) release(row);
      setGroups((all) => all.map((group) => ({ ...group, rows: group.rows.filter((row) => !done.has(row.key)) })));
      toast.error("Algunos vídeos no se han podido crear.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "No se pudo crear el lote.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-1 flex-col gap-6">
      <PageHeader back={{ href: "/lotes", label: "Lotes" }} title="Nuevo lote" actions={hasDraft && !busy ? <DiscardDraft onDiscard={clear} /> : null} />

      {draft.frameCount !== undefined && <div className="flex flex-wrap gap-4 text-sm">
        <label><input type="checkbox" disabled={busy || batchId !== null} checked={autoAnalyze} onChange={e => setAutoAnalyze(e.target.checked)} /> Desglosar al subir</label>
        <label>Imágenes por vídeo <select disabled={busy || batchId !== null} value={draft.frameCount} onChange={e => setFrameCount(Number(e.target.value))}>
          {[1,2,3,4].map(n => <option key={n}>{n}</option>)}
        </select></label>
      </div>}
      {groups.map((group) => {
        const product = productOf(group.productId);
        const { loading, avatars } = avatarsOf(group.productId);
        const used = new Set(groups.filter((g) => g.key !== group.key).map((g) => g.productId));
        const variants = variantsOf(group.productId);
        return (
          <section
            key={group.key}
            aria-label={product ? `Vídeos de ${productLabel(product)}` : "Vídeos de un producto"}
            className="panel flex flex-col overflow-hidden"
          >
            <GroupHeader
              group={group}
              product={product}
              products={productList.filter((p) => !used.has(p.id))}
              variants={variants}
              removable={groups.length > 1}
              busy={busy}
              // Otro producto: su avatar habitual, sus variantes y sus propios cuerpos.
              onProduct={(productId) =>
                updateGroup(group.key, (g) => groupWithProduct(g, productId))
              }
              onChange={(change) => updateGroup(group.key, (g) => ({ ...g, ...change }))}
              onRemove={() => removeGroup(group)}
            />
            {group.rows.length > 0 ? (
              <ul className="flex flex-col divide-y border-t">
                {group.rows.map((row, index) => (
                  <RowCard
                    product={productOf(group.productId)}
                    key={row.key}
                    row={row}
                    productId={group.productId}
                    coverPhotoId={product?.coverPhotoId ?? null}
                    index={index}
                    photos={photoQueries[productIds.indexOf(group.productId ?? -1)]?.data?.photos ?? []}
                    avatars={avatars}
                    loadingAvatars={group.productId !== null && loading}
                    avatar={group.productId === null ? null : avatarOf(group, row)}
                    library={library}
                    variants={variants}
                    busy={busy}
                    editReference={editReference}
                    groupEditReference={group.editReference}
                    groupRefs={group.refs ?? []}
                    translationLanguage={product?.language ?? ""}
                    onChange={(changes) => updateRow(group.key, row.key, changes)}
                    onDuplicate={() => duplicate(group.key, row)}
                    onRemove={() => removeRow(group.key, row)}
                    onRedrop={(file) => redrop(group.key, row, file)}
                  />
                ))}
              </ul>
            ) : null}
            <div className={cn("px-5 pb-5", group.rows.length > 0 ? "border-t pt-4" : "pt-0")}>
              <SourceZone
                big={group.rows.length === 0}
                disabled={busy || group.productId === null}
                links={mac.available}
                offline={!mac.links}
                onFiles={(files) => addFiles(group.key, files)}
                onLinks={(links) => addLinks(group.key, links)}
                extra={<><Button type="button" variant="outline" disabled={busy} onClick={() => updateGroup(group.key, (g) => ({ ...g, rows: [...g.rows, { ...newRow({ type: "scratch" }, g), kind: "desde_cero", open: true }] }))}><Plus className="size-4" />Crear desde cero</Button><ConceptPicker productId={group.productId} products={productList.filter((p) => !used.has(p.id))} disabled={busy} onPick={(choice) => addConcept(group.key, choice)} /><RegeneratePicker products={productList.filter((p) => !used.has(p.id))} productId={group.productId} disabled={busy} onPick={(choice) => addRegeneration(group.key, choice)} /><AdaptationPicker productId={group.productId} products={productList.filter((p) => !used.has(p.id))} disabled={busy} onPick={(choice) => addAdaptation(group.key, choice)} /></>}
              />
            </div>
          </section>
        );
      })}

      <Button
        variant="ghost"
        className="h-12 gap-2 self-stretch rounded-xl border border-dashed text-muted-foreground hover:border-foreground/25 hover:text-foreground"
        disabled={busy || productList.length <= groups.length}
        onClick={() => setGroups((all) => [...all, newGroup()])}
      >
        <Plus data-icon="inline-start" />
        Añadir otro producto
      </Button>

      <ActionBar
        aside={
          <>
            <div className="relative w-full max-w-72">
              <Tag className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
              <Input
                aria-label="Nombre del lote"
                value={name}
                maxLength={100}
                placeholder={automaticName}
                disabled={batchId !== null}
                onChange={(event) => setName(event.target.value)}
                className="h-9 pl-8"
              />
            </div>
            <TranslationSwitch
              label="Traducción de todo el lote"
              checked={translatable.length > 0 ? translatable.every((row) => translationOn(ownClipModel(row), row.dubDialogue)) : draft.dubDialogue === true}
              language={lotLanguage}
              country={draft.targetCountry}
              onCountry={setTargetCountry}
              disabled={busy}
              onChange={setDubDialogue}
            />
          </>
        }
      >
        {batchId !== null ? (
          <Link href={`/lotes/${batchId}`} className={cn(buttonVariants({ variant: "ghost" }), "h-10 px-4")}>
            Ir al lote
          </Link>
        ) : null}
        <Button className="h-10 gap-2 px-5" disabled={!canCreate} onClick={() => void create()}>
          {busy ? <Loader2 className="animate-spin" data-icon="inline-start" /> : batchId === null ? <Send data-icon="inline-start" /> : <FileVideo data-icon="inline-start" />}
          {batchId === null ? "Enviar lote" : "Añadir y enviar"}
          <span className="rounded-md bg-primary-foreground/15 px-1.5 text-xs tabular-nums">{rowCount}</span>
        </Button>
      </ActionBar>
    </div>
  );
}
