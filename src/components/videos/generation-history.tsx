"use client";

import { thumbUrl, type GenerationJson } from "./labels";

export function CorrectionSpliceLabel({ splice }: { splice?: { startMs: number; endMs: number; sourceGenerationId: number } }) {
  if (!splice) return null;
  return <p className="text-sm text-muted-foreground">Tramo {splice.startMs / 1000}–{splice.endMs / 1000} s · empalmado con versión {splice.sourceGenerationId}</p>;
}

/** Cada resultado sigue disponible aunque una reparación automática haya pedido otra versión. */
export function GenerationHistory({ generation, image = false }: { generation: GenerationJson; image?: boolean }) {
  const history = generation.history ?? [];
  if (!history.length) return null;
  return (
    <details className="mt-4 rounded-lg border p-3">
      <summary className="cursor-pointer text-sm font-medium">Versiones anteriores y correcciones ({history.length})</summary>
      <div className="mt-3 flex flex-col gap-4">
        {history.map(version => (
          <section key={version.id} className="flex flex-col gap-2">
            <p className="text-sm font-medium">{version.kind === "frame:99" ? "Imagen de la corrección" : `Versión ${version.round}`}</p>
            <CorrectionSpliceLabel splice={version.correctionSplice} />
            <p className="text-sm text-muted-foreground">{version.rejectReason ?? "Conservada en el historial del vídeo."}</p>
            <div className="flex flex-wrap gap-3">
              {version.results.filter(result => result.ok && result.url).map(result => image ? (
                <a key={result.id} href={result.url!} target="_blank" rel="noreferrer" className="block w-36">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={result.url!} alt={`Imagen de la versión ${version.round}`} loading="lazy" className="max-h-64 rounded-md object-contain" />
                </a>
              ) : (
                <video key={result.id} src={result.url!} poster={result.hasThumb ? thumbUrl(result.id) : undefined} controls playsInline preload="none" className="max-h-72 w-40 rounded-md bg-neutral-950 object-contain" aria-label={`Clip de la versión ${version.round}`} />
              ))}
            </div>
          </section>
        ))}
      </div>
    </details>
  );
}
