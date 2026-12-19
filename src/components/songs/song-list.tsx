"use client";

import { useQuery } from "@tanstack/react-query";
import { AudioLines, Check, Pause, Play, Search, Sparkles, VolumeX } from "lucide-react";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/lib/api";
import { NO_SONG } from "@/lib/sin-cancion";
import { cn } from "@/lib/utils";
import { formatTime, groupSongs, searchSongs, SONGS_KEY, type SongJson } from "./labels";
import { MiniTimeline } from "./song-timeline";
import { useSongPlayer } from "./use-song-player";

/** Lo que se puede elegir sin ser una canción de la biblioteca. */
export const ORIGINAL_AUDIO_CHOICE = { value: "original", label: "Audio original", icon: AudioLines };
export const NO_SONG_CHOICE = { value: NO_SONG, label: "Sin canción", icon: VolumeX };
export const BEST_FIT_CHOICE = { value: "decide_chat", label: "La que encaje mejor", icon: Sparkles };
export type ExtraChoice = { value: string; label: string; icon: typeof AudioLines };

/**
 * Elegir canción escuchándola, como en la biblioteca (Emmanuel, 19/12/2026: «yo escuchando la música», no un listado de
 * nombres): por secciones, con su botón de escuchar, la línea con el drop y la duración. Una sola suena a la vez. Se usa en
 * todos los sitios donde se elige canción.
 */
export function SongList({
  extras,
  selected,
  onPick,
  disabled = false,
  autoFocus = true,
  className,
}: {
  extras: ExtraChoice[];
  /** El id de la canción elegida, el valor de una opción extra o `null`. */
  selected: number | string | null;
  onPick: (choice: SongJson | string) => void;
  disabled?: boolean;
  autoFocus?: boolean;
  /** El alto de la lista. */
  className?: string;
}) {
  const songs = useQuery({ queryKey: SONGS_KEY, queryFn: () => api<{ songs: SongJson[] }>("/api/canciones"), staleTime: 60_000 });
  const player = useSongPlayer();
  const [query, setQuery] = useState("");
  const [section, setSection] = useState<string | null>(null);
  const all = useMemo(() => songs.data?.songs ?? [], [songs.data]);
  const sections = useMemo(() => groupSongs(all).map((group) => group.section), [all]);
  const found = useMemo(() => searchSongs(all, query), [all, query]);
  const shown = useMemo(() => groupSongs(found).filter((group) => section === null || group.section === section), [found, section]);

  const row =
    "flex min-h-10 min-w-0 flex-1 items-center gap-2.5 rounded-lg px-2 text-left text-sm outline-none hover:bg-muted focus-visible:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50";
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
        <Input
          autoFocus={autoFocus}
          type="search"
          aria-label="Buscar por número o título"
          placeholder="Número o título"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            // Dentro de un formulario, Enter no lo envía.
            if (event.key === "Enter") event.preventDefault();
          }}
          className="h-9 border-0 bg-muted/60 pl-8 shadow-none focus-visible:ring-2"
        />
      </div>
      {sections.length > 1 ? (
        <div role="group" aria-label="Secciones" className="flex gap-1.5 overflow-x-auto [scrollbar-width:none]">
          {[null, ...sections].map((name) => (
            <button
              key={name ?? "todas"}
              type="button"
              aria-pressed={section === name}
              onClick={() => setSection(name)}
              className={cn(
                "h-7 shrink-0 rounded-full px-2.5 text-xs font-medium whitespace-nowrap outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                section === name ? "bg-foreground text-background" : "bg-muted text-muted-foreground hover:text-foreground",
              )}
            >
              {name ?? "Todas"}
            </button>
          ))}
        </div>
      ) : null}
      <div className={cn("max-h-80 min-h-0 overflow-y-auto", className)}>
        {!query
          ? extras.map(({ value, label, icon: Icon }) => (
              <button key={value} type="button" disabled={disabled} className={cn(row, "w-full")} onClick={() => onPick(value)}>
                <span className="grid size-8 shrink-0 place-items-center">
                  <Icon className="size-4 text-muted-foreground" aria-hidden />
                </span>
                <span className="flex-1">{label}</span>
                {selected === value ? <Check className="size-4" aria-label="Elegida" /> : null}
              </button>
            ))
          : null}
        {songs.isLoading ? (
          <div className="flex flex-col gap-1.5 pt-1">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-10 rounded-lg" />
            ))}
          </div>
        ) : songs.isError ? (
          <p role="alert" className="py-8 text-center text-sm text-destructive">No se pudieron cargar las canciones.</p>
        ) : shown.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">{all.length ? `Nada con «${query}».` : "Sin canciones"}</p>
        ) : (
          shown.map((group) => (
            <section key={group.section} aria-label={group.section}>
              <h3 className="sticky top-0 z-10 bg-popover px-2 py-1.5 text-xs font-semibold text-muted-foreground">{group.section}</h3>
              <ul className="flex flex-col gap-1">
                {group.songs.map((song) => {
                  const playing = player.playing && player.songId === song.id;
                  return (
                    <li key={song.id} className={cn("flex items-center gap-1 rounded-lg", playing && "bg-muted/60")}>
                      {/* Tocar la fila la reproduce; solo «Elegir» la escoge. */}
                      <button
                        type="button"
                        className={cn(row, "gap-2 px-1")}
                        aria-label={playing ? `Pausar ${song.title}` : `Escuchar ${song.title}`}
                        onClick={() => player.toggle(song.id, song.dropMs ?? song.startMs)}
                      >
                        <span className={cn("grid size-8 shrink-0 place-items-center rounded-full bg-muted", playing && "bg-primary text-primary-foreground")}>
                          {playing ? <Pause className="size-4" aria-hidden /> : <Play className="size-4" aria-hidden />}
                        </span>
                        <span className="line-clamp-2 min-w-0 flex-1 [overflow-wrap:anywhere]">
                          {song.number !== null ? <span className="mr-1.5 font-semibold tabular-nums">{song.number}</span> : null}
                          {song.title}
                        </span>
                        <MiniTimeline durationMs={song.durationMs} dropMs={song.dropMs} startMs={song.startMs} className="w-16 shrink-0 max-sm:hidden" />
                        <span className="w-9 shrink-0 text-right text-xs text-muted-foreground tabular-nums max-sm:hidden">{formatTime(song.durationMs, false)}</span>
                      </button>
                      <Button
                        type="button"
                        variant={selected === song.id ? "default" : "outline"}
                        size="sm"
                        className="shrink-0"
                        disabled={disabled}
                        aria-label={`Elegir ${song.title}`}
                        onClick={() => onPick(song)}
                      >
                        {selected === song.id ? "Elegida" : "Elegir"}
                      </Button>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))
        )}
      </div>
    </div>
  );
}
