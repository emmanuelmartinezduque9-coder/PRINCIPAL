import { CircleAlert, Loader2 } from "lucide-react";
import { redoText, type RedoProgress } from "@/lib/redo-progress";
import { cn } from "@/lib/utils";

/**
 * Aviso de una corrección en marcha: qué se rehace, en qué paso va y una barra por pasos. Sustituye al «Rechazado» y
 * al vídeo viejo mientras sale el nuevo (Vídeo 75 del lote 62, 08/12/2026).
 */
export function RedoBanner({ progress, compact = false, className }: { progress: RedoProgress; compact?: boolean; className?: string }) {
  const Icon = progress.stalled ? CircleAlert : Loader2;
  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        "flex flex-col gap-1.5 rounded-lg ring-1",
        progress.stalled ? "bg-warning/10 ring-warning/25" : "bg-info/10 ring-info/20",
        compact ? "mt-1.5 px-2.5 py-1.5 text-xs" : "px-4 py-3 text-sm",
        className,
      )}
    >
      <p className="flex items-center gap-2">
        <Icon className={cn("shrink-0", compact ? "size-3.5" : "size-4", !progress.stalled && "animate-spin")} aria-hidden />
        <span className="text-pretty font-medium">{redoText(progress)}</span>
      </p>
      <div className="flex gap-1" aria-hidden>
        {Array.from({ length: progress.steps }, (_, i) => (
          <span key={i} className="relative h-1.5 flex-1 overflow-hidden rounded-full bg-foreground/10">
            {i + 1 < progress.step ? <span className="absolute inset-0 bg-info" /> : null}
            {i + 1 === progress.step ? (
              <span className={cn("absolute inset-y-0 left-0 w-1/2 rounded-full", progress.stalled ? "bg-warning" : "animate-[redo-slide_1.4s_ease-in-out_infinite] bg-info")} />
            ) : null}
          </span>
        ))}
      </div>
      {!compact ? (
        <p className="text-xs text-muted-foreground">
          {progress.stalled ? "Este paso se ha parado; mira el aviso de abajo." : "Lo de abajo es la versión anterior hasta que llegue la nueva. Puedes salir y volver."}
        </p>
      ) : null}
    </div>
  );
}
