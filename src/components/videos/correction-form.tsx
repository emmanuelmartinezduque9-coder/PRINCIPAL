"use client";

import { useId, useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

/** Un envío explícito pide exactamente un intento con esta corrección. */
export function CorrectionForm({ pending, onSend }: { pending: boolean; onSend: (reason: string) => Promise<unknown> }) {
  const id = useId();
  const [reason, setReason] = useState("");
  const [sending, setSending] = useState(false);
  const busy = pending || sending;
  return (
    <form className="flex w-full min-w-0 flex-col gap-2" onClick={(event) => event.stopPropagation()} onSubmit={async (event) => {
      event.preventDefault();
      if (busy || !reason.trim()) return;
      setSending(true);
      try { await onSend(reason.trim()); setReason(""); } catch { /* El llamador muestra el error; se conserva el texto. */ }
      finally { setSending(false); }
    }}>
      <label htmlFor={id} className="text-sm font-medium">¿Qué corrijo?</label>
      <Textarea
        id={id}
        data-correction
        required
        rows={4}
        placeholder="Explica todo lo que no te gustó: puedes escribir varias líneas."
        className="max-h-80 min-h-24 resize-y [field-sizing:content]"
        value={reason}
        disabled={busy}
        onChange={(event) => setReason(event.target.value)}
        onKeyDown={(event) => {
          // Cmd/Ctrl + Enter envía; Enter solo hace un salto de línea.
          if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) event.currentTarget.form?.requestSubmit();
        }}
      />
      <Button type="submit" className="h-auto min-h-9 whitespace-normal px-3 py-2" disabled={busy || !reason.trim()}>
        {busy ? <Loader2 className="animate-spin" aria-hidden /> : null}
        Corregir y volver a generar
      </Button>
    </form>
  );
}
