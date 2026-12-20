"use client";

import { Images, Loader2, Share } from "lucide-react";
import { useState, useSyncExternalStore } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/**
 * «Guardar en Fotos» en el iPhone (orden de Emmanuel, 08/12/2026: los vídeos terminados a la galería, no a una
 * carpeta, y de ahí por AirDrop). Safari no guarda en Fotos con una descarga normal: se bajan los vídeos y se abre la
 * hoja de compartir del iPhone con ellos, donde están «Guardar N vídeos» y AirDrop. En el ordenador no sale.
 */
export interface PhoneVideo {
  /** La ruta de descarga del vídeo montado (`/api/videos/…/montaje/video?…&descargar=1`). */
  url: string;
  fileName: string;
}

/** De cuántos en cuántos se pasan a la hoja de compartir (más vídeos a la vez agotan la memoria del iPhone). */
const GROUP = 8;

let cached: boolean | undefined;

export function canSaveToPhotos(): boolean {
  cached ??= checkShareFiles();
  return cached;
}

/**
 * Solo móviles y tabletas (iPhone, iPad, Android). Chrome y Brave en el Mac también dicen que comparten archivos, pero
 * allí la hoja de compartir falla y se escondía la descarga normal (lote 163, 17/12/2026: «no me deja descargar»).
 */
export function isMobileDevice(userAgent: string, maxTouchPoints: number): boolean {
  if (/iPhone|iPad|iPod|Android/i.test(userAgent)) return true;
  // El iPad con iPadOS se presenta como un Mac, pero tiene pantalla táctil; el Mac no.
  return /Macintosh/i.test(userAgent) && maxTouchPoints > 1;
}

function checkShareFiles(): boolean {
  if (typeof navigator === "undefined" || typeof navigator.canShare !== "function" || typeof File === "undefined") return false;
  if (!isMobileDevice(navigator.userAgent ?? "", navigator.maxTouchPoints ?? 0)) return false;
  try {
    return navigator.canShare({ files: [new File([new Uint8Array(1)], "prueba.mp4", { type: "video/mp4" })] });
  } catch {
    return false;
  }
}

const noSubscribe = () => () => {};

const direct = (url: string) => `${url}${url.includes("?") ? "&" : "?"}directo=1`;

async function fetchVideo(video: PhoneVideo): Promise<File> {
  const response = await fetch(direct(video.url), { credentials: "same-origin" });
  if (!response.ok) throw new Error(`No se pudo bajar «${video.fileName}».`);
  const blob = await response.blob();
  return new File([blob], video.fileName.endsWith(".mp4") ? video.fileName : `${video.fileName}.mp4`, { type: "video/mp4" });
}

/** Abre la hoja de compartir con los archivos; `false` si Safari pide otro toque (se perdió el gesto al bajarlos). */
async function share(files: File[]): Promise<boolean> {
  try {
    await navigator.share({ files });
    return true;
  } catch (error) {
    if (error instanceof DOMException && error.name === "NotAllowedError") return false;
    if (error instanceof DOMException && error.name === "AbortError") return true;
    throw error;
  }
}

export function SaveToPhotos({ videos, onFinish, label, className, size = "default", variant = "default", iconOnly = false }: { videos: PhoneVideo[]; onFinish?: () => void; label?: string; className?: string; size?: "default" | "sm" | "lg" | "icon"; variant?: "default" | "secondary" | "outline" | "ghost"; iconOnly?: boolean }) {
  const supported = useSavesToPhotos();
  const [state, setState] = useState<{ kind: "idle" } | { kind: "loading"; done: number; total: number } | { kind: "ready"; files: File[]; next: number }>({ kind: "idle" });
  if (!supported || videos.length === 0) return null;

  function advance(next: number) {
    setState(next < videos.length ? { kind: "ready", files: [], next } : { kind: "idle" });
    if (next >= videos.length) onFinish?.();
  }

  async function prepare(from: number) {
    const group = videos.slice(from, from + GROUP);
    const files: File[] = [];
    try {
      for (const [i, video] of group.entries()) {
        setState({ kind: "loading", done: i, total: group.length });
        files.push(await fetchVideo(video));
      }
    } catch (error) {
      setState({ kind: "idle" });
      onFinish?.();
      toast.error(error instanceof Error ? error.message : "No se pudieron bajar los vídeos.");
      return;
    }
    const next = from + group.length;
    if (await share(files)) advance(next);
    else setState({ kind: "ready", files, next });
  }

  async function onClick() {
    if (state.kind === "loading") return;
    if (state.kind === "ready" && state.files.length) {
      const { files, next } = state;
      if (await share(files)) advance(next);
      return;
    }
    await prepare(state.kind === "ready" ? state.next : 0);
  }

  const text =
    state.kind === "loading"
      ? `Preparando ${state.done + 1}/${state.total}…`
      : state.kind === "ready" && state.files.length
        ? `Abrir para guardar (${state.files.length})`
        : state.kind === "ready"
          ? `Guardar los siguientes (${Math.min(GROUP, videos.length - state.next)})`
          : (label ?? (videos.length === 1 ? "Guardar en Fotos" : `Guardar ${videos.length} en Fotos`));
  return (
    <Button size={size} variant={variant} className={cn("gap-2", className)} disabled={state.kind === "loading"} onClick={() => void onClick()} aria-label={iconOnly ? text : undefined} title={iconOnly ? text : undefined}>
      {state.kind === "loading" ? <Loader2 className="animate-spin" data-icon="inline-start" /> : state.kind === "ready" && state.files.length ? <Share data-icon="inline-start" /> : <Images data-icon="inline-start" />}
      {iconOnly ? null : text}
    </Button>
  );
}

/** ¿Este navegador guarda en Fotos? Para esconder lo que solo sirve en el ordenador (el ZIP). */
export function useSavesToPhotos(): boolean {
  return useSyncExternalStore(noSubscribe, canSaveToPhotos, () => false);
}
