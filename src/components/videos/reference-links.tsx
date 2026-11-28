import { ExternalLink, Film } from "lucide-react";

/** La referencia exacta del vídeo, independiente de la referencia de edición del lote. */
export function ReferenceLinks({ video, compact = false }: {
  video: { id: number; referenceUrl: string | null; referenceStorageKey: string | null };
  compact?: boolean;
}) {
  const external = video.referenceUrl && /^https?:\/\//i.test(video.referenceUrl) ? video.referenceUrl : null;
  if (!external && !video.referenceStorageKey) return null;
  const style = "inline-flex items-center gap-1.5 rounded-md p-2 text-xs text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-2";
  return (
    <span className="inline-flex items-center gap-0.5">
      {external ? (
        <a href={external} target="_blank" rel="noopener noreferrer" className={style}
          title="Abrir el enlace original del vídeo de referencia en otra pestaña" aria-label="Abrir enlace original de referencia">
          <ExternalLink className="size-4" aria-hidden />
          {!compact ? "Enlace original" : null}
        </a>
      ) : null}
      {video.referenceStorageKey ? (
        <a href={`/api/videos/${video.id}/referencia`} target="_blank" rel="noopener noreferrer" className={style}
          title="Ver el vídeo de referencia guardado en otra pestaña" aria-label="Ver referencia">
          <Film className="size-4" aria-hidden />
          <span className={compact ? "sr-only" : undefined}>Ver referencia</span>
        </a>
      ) : null}
    </span>
  );
}
