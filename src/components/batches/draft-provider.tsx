"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { DRAFT_STORAGE_KEY, emptyDraft, hasContent, parseDraft, serializeDraft, type Draft, type Group, type Row } from "./draft";

/**
 * El borrador de «Nuevo lote» vive en el diseño de la aplicación (como las subidas de vídeo): ir
 * a Biblioteca, Gasto… y volver no pierde nada, tampoco los archivos soltados. Sin los archivos se
 * guarda además en `localStorage`, así que recargar o cerrar la pestaña conserva enlaces, textos
 * y opciones.
 */

interface DraftContext {
  draft: Draft;
  /** Hay un borrador sin enviar (para el punto de «Lotes» en el menú). */
  hasDraft: boolean;
  setFrameCount(value: number): void;
  setName(name: string): void;
  setAutoAnalyze(value: boolean): void;
  setBatchId(id: number | null): void;
  /** «Traducción» de todo el lote: se pone igual en todas las tarjetas. */
  setDubDialogue(value: boolean): void;
  /** País de la «Traducción» de todo el lote (`undefined`: el de cada producto). */
  setTargetCountry(country: string | undefined): void;
  /** País de la «Traducción» de todo el lote (`undefined`: el de cada producto). */
  setTargetCountry: (country: string | undefined) => void;
  setGroups(change: (groups: Group[]) => Group[]): void;
  /** Vista previa de un archivo soltado; se suelta al quitar la tarjeta o al vaciar el borrador. */
  preview(file: File): string;
  release(row: Row): void;
  /** Vacía el borrador (tras crear el lote o con «Descartar borrador»). */
  clear(): void;
}

const Context = createContext<DraftContext | null>(null);

function readStored(key: string): Draft | null {
  try {
    return parseDraft(JSON.parse(localStorage.getItem(key) ?? "null"));
  } catch {
    return null;
  }
}

function writeStored(key: string, draft: Draft) {
  try {
    if (hasContent(draft)) localStorage.setItem(key, JSON.stringify(serializeDraft(draft)));
    else localStorage.removeItem(key);
  } catch {
    // Sin almacenamiento (ventana privada): el borrador sigue en memoria mientras la pestaña esté abierta.
  }
}

/**
 * `storageKey`: la copia de un lote («Duplicar lote») se guarda aparte, con su propia clave, para que
 * recargar no pierda lo que el dueño ya cambió en ella (14/12/2026) ni pise el borrador normal.
 */
export function NewBatchDraftProvider({ children, initial, storageKey = DRAFT_STORAGE_KEY }: { children: React.ReactNode; initial?: Draft; storageKey?: string }) {
  const [draft, setDraft] = useState<Draft>(initial ?? emptyDraft);
  const [loaded, setLoaded] = useState(false);
  const previews = useRef(new Set<string>());

  // Lo guardado se lee después de montar: el servidor no tiene `localStorage`.
  useEffect(() => {
    const stored = readStored(storageKey);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- una sola vez, al montar
    if (stored) setDraft(stored);
    setLoaded(true);
  }, [storageKey]);

  useEffect(() => {
    if (loaded) writeStored(storageKey, draft);
  }, [draft, loaded, storageKey]);

  useEffect(() => {
    const all = previews.current;
    return () => all.forEach((url) => URL.revokeObjectURL(url));
  }, []);

  const preview = useCallback((file: File) => {
    const url = URL.createObjectURL(file);
    previews.current.add(url);
    return url;
  }, []);

  const release = useCallback((row: Row) => {
    for (const source of [row.source, row.referenceSource]) {
      if (source?.type !== "file") continue;
      URL.revokeObjectURL(source.preview);
      previews.current.delete(source.preview);
    }
  }, []);

  const clear = useCallback(() => {
    previews.current.forEach((url) => URL.revokeObjectURL(url));
    previews.current.clear();
    setDraft(emptyDraft());
  }, []);

  const value = useMemo<DraftContext>(
    () => ({
      draft,
      hasDraft: hasContent(draft),
      setFrameCount: (frameCount) => setDraft((d) => ({ ...d, frameCount })),
      setName: (name) => setDraft((d) => ({ ...d, name })),
      setAutoAnalyze: (autoAnalyze) => setDraft((d) => ({ ...d, autoAnalyze })),
      setBatchId: (batchId) => setDraft((d) => ({ ...d, batchId })),
      setDubDialogue: (dubDialogue) =>
        setDraft((d) => ({ ...d, dubDialogue, groups: d.groups.map((g) => ({ ...g, rows: g.rows.map((row) => ({ ...row, dubDialogue })) })) })),
      setTargetCountry: (targetCountry) =>
        setDraft((d) => ({ ...d, targetCountry, groups: d.groups.map((g) => ({ ...g, rows: g.rows.map((row) => ({ ...row, targetCountry })) })) })),
      setGroups: (change) => setDraft((d) => ({ ...d, groups: change(d.groups) })),
      preview,
      release,
      clear,
    }),
    [draft, preview, release, clear],
  );

  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function useNewBatchDraft(): DraftContext {
  const context = useContext(Context);
  if (!context) throw new Error("useNewBatchDraft necesita NewBatchDraftProvider");
  return context;
}
