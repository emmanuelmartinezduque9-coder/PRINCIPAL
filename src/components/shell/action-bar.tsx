import { cn } from "@/lib/utils";

/**
 * Barra de acciones pegada abajo de la columna del contenido: a la izquierda el resumen (o una
 * acción secundaria), a la derecha la acción principal. Siempre a la vista al desplazarse.
 */
export function ActionBar({ children, aside, className }: { children: React.ReactNode; aside?: React.ReactNode; className?: string }) {
  return (
    <div className={cn("sticky bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-20 mt-auto pt-6 md:bottom-4", className)}>
      <div className="flex flex-wrap items-center gap-3 rounded-2xl border bg-card/95 px-3 py-2.5 shadow-raised backdrop-blur-md sm:px-4">
        <div className={cn("flex min-w-0 flex-1 flex-wrap items-center gap-2", !aside && "max-sm:hidden")}>{aside}</div>
        <div className="flex min-w-0 flex-wrap items-center gap-2 max-sm:w-full max-sm:*:flex-1 sm:shrink-0">{children}</div>
      </div>
    </div>
  );
}
