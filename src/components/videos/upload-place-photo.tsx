"use client";

import { useQueryClient } from "@tanstack/react-query";
import { ImagePlus, Loader2 } from "lucide-react";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";

/** «Subir foto» del sitio cuando no se encontró ninguna que valga: se elige o se arrastra aquí y el vídeo sigue solo. */
export function UploadPlacePhoto({ videoId, questionKey }: { videoId: number; questionKey: string }) {
  const client = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send(file: File | undefined) {
    if (!file || busy) return;
    setBusy(true);
    setError(null);
    try {
      const { sha256 } = await api<{ sha256: string }>("/api/referencias", { method: "POST", body: file, headers: { "Content-Type": file.type || "application/octet-stream" } });
      await api(`/api/videos/${videoId}/foto-sitio`, { method: "POST", body: JSON.stringify({ key: questionKey, sha256 }) });
      await Promise.all([["batch-questions"], ["batch"], ["video", videoId]].map((queryKey) => client.invalidateQueries({ queryKey })));
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo subir la foto.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      data-dropzone
      onDragOver={(event) => {
        if (!event.dataTransfer.types.includes("Files")) return;
        event.preventDefault();
        setOver(!busy);
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(false);
      }}
      onDrop={(event) => {
        event.preventDefault();
        setOver(false);
        void send(event.dataTransfer.files[0]);
      }}
      className={cn(
        "flex min-h-32 flex-col items-center justify-center gap-2.5 rounded-xl border-2 border-dashed p-5 text-center transition-colors",
        over ? "border-brand bg-brand/10" : "border-border",
      )}
    >
      <input
        ref={input}
        type="file"
        accept="image/*"
        className="hidden"
        aria-label="Foto del sitio"
        onChange={(event) => {
          void send(event.target.files?.[0]);
          event.target.value = "";
        }}
      />
      <Button type="button" className="h-10 px-4" disabled={busy} onClick={() => input.current?.click()}>
        {busy ? <Loader2 className="animate-spin" data-icon="inline-start" /> : <ImagePlus data-icon="inline-start" />}
        {busy ? "Subiendo…" : "Subir foto"}
      </Button>
      {busy ? null : <p className="text-sm text-muted-foreground">{over ? "Suéltala aquí" : "o arrastra la foto hasta aquí"}</p>}
      {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
    </div>
  );
}
