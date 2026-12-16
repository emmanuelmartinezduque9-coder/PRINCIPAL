"use client";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import type { ChatFile } from "@/db/schema";

function upload(file: File, progress: (n: number) => void) {
  return new Promise<ChatFile>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", "/api/pedidos/archivo?nombre=" + encodeURIComponent(file.name));
    xhr.responseType = "json";
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) progress(Math.round((100 * e.loaded) / e.total));
    };
    xhr.onerror = xhr.onabort = () => reject(new Error("No se pudo subir el archivo."));
    xhr.onload = () =>
      xhr.status === 200
        ? resolve(xhr.response)
        : reject(new Error(xhr.response?.error ?? "No se pudo subir el archivo."));
    xhr.send(file);
  });
}
export function Adjuntos({
  files,
  onChange,
  busy,
  onBusy,
  single = false,
}: {
  files: ChatFile[];
  onChange: (files: ChatFile[]) => void;
  busy: boolean;
  onBusy: (v: boolean) => void;
  single?: boolean;
}) {
  const [progress, setProgress] = useState("");
  const [error, setError] = useState("");
  async function add(selected: File[]) {
    onBusy(true);
    setError("");
    let next = files;
    try {
      for (const file of selected) {
        setProgress("Subiendo " + file.name);
        const result = await upload(file, (n) => setProgress(file.name + " · " + n + " %"));
        next = [...next, result];
        onChange(next);
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      onBusy(false);
      setProgress("");
    }
  }
  return (
    <div className="space-y-2 text-sm">
      {(!single || !files.length) && (
        <label className="relative inline-flex min-h-11 items-center rounded-lg border px-3 font-medium focus-within:ring-2">
          {single ? "Subir archivo" : "Adjuntar archivos"}
          <input
            type="file"
            multiple={!single}
            disabled={busy}
            accept=".jpg,.jpeg,.png,.webp,.mp4,.mov,.webm"
            className="absolute inset-0 w-full cursor-pointer opacity-0"
            onChange={(e) => {
              void add(Array.from(e.target.files ?? []));
              e.target.value = "";
            }}
          />
        </label>
      )}
      {files.map((f) => (
        <div key={f.key} className="flex items-center justify-between gap-2 rounded-lg bg-muted px-3">
          <span className="min-w-0">{f.name}</span>
          <Button
            type="button"
            variant="ghost"
            disabled={busy}
            onClick={() => onChange(files.filter((v) => v !== f))}
          >
            Quitar
          </Button>
        </div>
      ))}
      {progress && <p role="status">{progress}</p>}
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
