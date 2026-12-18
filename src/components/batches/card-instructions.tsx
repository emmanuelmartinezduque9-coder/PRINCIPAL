"use client";

import { porTomas } from "@/lib/video-por-tomas";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import type { BatchRowJson } from "./labels";

/**
 * Lo que escribió en la tarjeta al enviar el vídeo (orden de Emmanuel, 30/11/2026: «poder ver las instrucciones que
 * había dado en la tarjeta después de enviar el lote»): un adelanto de dos líneas y, al pulsar, el texto entero.
 */
export function CardInstructions({ row }: { row: BatchRowJson }) {
  const parts = [
    row.adaptation?.trim() ? { label: porTomas(row.kind) ? "Idea del vídeo" : "Adaptación del concepto", text: row.adaptation.trim() } : null,
    row.note?.trim() ? { label: "Indicaciones", text: row.note.trim() } : null,
  ].filter((part): part is { label: string; text: string } => part !== null);
  if (parts.length === 0) return null;
  return (
    <Dialog>
      <DialogTrigger asChild>
        <button type="button" className="mt-0.5 block w-full min-w-0 text-left text-xs text-muted-foreground hover:text-foreground">
          <span className="line-clamp-2 whitespace-pre-line">{parts.map((part) => part.text).join("\n")}</span>
          <span className="underline decoration-dotted underline-offset-2">Ver indicaciones</span>
        </button>
      </DialogTrigger>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Lo que pediste en la tarjeta · {row.title}</DialogTitle>
        </DialogHeader>
        <div className="flex flex-col gap-4">
          {parts.map((part) => (
            <section key={part.label} className="flex flex-col gap-1">
              <h3 className="text-sm font-medium">{part.label}</h3>
              <p className="text-sm whitespace-pre-line text-muted-foreground select-text">{part.text}</p>
            </section>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
