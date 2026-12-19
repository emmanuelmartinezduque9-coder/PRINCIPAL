"use client";

import { Music } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import type { SongJson, SongSummaryJson } from "./labels";
import { NO_SONG_CHOICE, ORIGINAL_AUDIO_CHOICE, SongList, type ExtraChoice } from "./song-list";

/**
 * «Música» de un vídeo: una canción de la biblioteca (escuchándola, `SongList`) o una de las opciones que no son canción:
 * «Audio original» o, en un vídeo por tomas (`fromScratch`), «Sin canción». `onChange` recibe la canción o el valor de esa
 * opción. En solo lectura, se ve lo elegido.
 */
export function MusicPicker({
  value,
  other = null,
  fromScratch = false,
  extras = fromScratch ? [NO_SONG_CHOICE] : [ORIGINAL_AUDIO_CHOICE],
  onChange,
  readOnly = false,
  compact = false,
  className,
}: {
  value: SongSummaryJson | null;
  /** Sin canción de la biblioteca: la opción elegida (su valor), o `null` si aún no se ha elegido. */
  other?: string | null;
  fromScratch?: boolean;
  extras?: ExtraChoice[];
  onChange: (choice: SongJson | string) => void;
  readOnly?: boolean;
  /** En el tablero: solo el número (o el icono). */
  compact?: boolean;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const extra = value ? null : (extras.find((choice) => choice.value === other) ?? null);
  const title = value ? value.title : (extra?.label ?? "Elegir canción");
  const label = value ? `Música: ${value.number ?? ""} ${value.title}`.replace("  ", " ") : `Música: ${title.toLowerCase()}`;
  const Icon = extra?.icon ?? Music;

  const face = compact ? (
    value ? (
      <>
        <Music className="size-3.5 text-music" aria-hidden />
        {value.number !== null ? <span className="font-semibold tabular-nums">{value.number}</span> : null}
      </>
    ) : (
      <Icon className="size-4 text-muted-foreground" aria-hidden />
    )
  ) : value ? (
    <>
      <span className="grid size-5 shrink-0 place-items-center rounded bg-music/15 text-music"><Music className="size-3" aria-hidden /></span>
      {value.number !== null ? <span className="font-semibold tabular-nums">{value.number}</span> : null}
      <span className="truncate">{value.title}</span>
    </>
  ) : (
    <>
      <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      <span className="truncate text-muted-foreground">{title}</span>
    </>
  );

  if (readOnly) {
    return (
      <span title={title} aria-label={label} className={cn("inline-flex h-8 min-w-0 items-center gap-1.5 text-sm", className)}>
        {face}
      </span>
    );
  }
  const selected = value?.id ?? extra?.value ?? null;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          className={cn("h-8 min-w-0 justify-start gap-1.5 px-2.5 font-normal", compact && "px-2", className)}
          aria-label={label}
          title={title}
        >
          {face}
        </Button>
      </PopoverTrigger>
      <PopoverContent className="flex w-[26rem] max-w-[calc(100vw-2rem)] flex-col gap-2 p-2" align="start">
        {open ? (
          <SongList
            extras={extras}
            selected={selected}
            onPick={(choice) => {
              setOpen(false);
              if ((typeof choice === "string" ? choice : choice.id) !== selected) onChange(choice);
            }}
          />
        ) : null}
      </PopoverContent>
    </Popover>
  );
}
