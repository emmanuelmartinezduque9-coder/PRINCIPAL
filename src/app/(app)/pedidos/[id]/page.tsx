"use client";
import { useRef, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { useParams } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { SaveToPhotos } from "@/components/videos/save-to-photos";
import { Adjuntos } from "@/components/pedidos/adjuntos";
import { estados, tipos, type Pedido } from "@/components/pedidos/use-pedidos";
import { api } from "@/lib/api";
import { isClipModel, CLIP_MODEL_LABEL } from "@/lib/clip-models";
import type { ChatFile } from "@/db/schema";

function Media({ file, direct }: { file: NonNullable<Pedido["referenceFile"]>; direct?: string }) {
  // Al renovar los enlaces, conserva el vídeo que se está viendo hasta que termine.
  const [playing, setPlaying] = useState<string | null>(null);
  return (
    <div className="mt-3 space-y-2">
      {file.mime.startsWith("image/") ? (
        <Image
          width={720}
          height={720}
          unoptimized
          className="max-h-[60vh] w-full rounded-xl object-contain"
          src={file.url}
          alt={file.name}
        />
      ) : (
        <video
          className="max-h-[60vh] w-full rounded-xl"
          controls
          playsInline
          preload="metadata"
          src={playing ?? file.url}
          onPlay={() => setPlaying(playing ?? file.url)}
          onEnded={() => setPlaying(null)}
        />
      )}
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" asChild>
          <a href={file.download} download={file.name}>
            Descargar
          </a>
        </Button>
        {direct && file.mime === "video/mp4" && (
          <SaveToPhotos videos={[{ url: direct, fileName: file.name }]} />
        )}
      </div>
    </div>
  );
}
const closed = (status?: string) => status === "entregado" || status === "cancelado";
export default function Page() {
  const { id } = useParams<{ id: string }>();
  const url = "/api/pedidos/" + id;
  const client = useQueryClient();
  const [text, setText] = useState("");
  const [files, setFiles] = useState<ChatFile[]>([]);
  const [uploading, setUploading] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);
  const { data: p, error } = useQuery({
    queryKey: ["pedido", id],
    staleTime: 0,
    queryFn: async () => {
      const result = await api<Pedido>(url);
      if (result.status === "entregado") void client.invalidateQueries({ queryKey: ["pedidos"] });
      return result;
    },
    refetchInterval: (q) => (closed(q.state.data?.status) ? 30000 : 5000),
  });
  const change = useMutation({
    mutationFn: (action: "reply" | "approve" | "cancel") =>
      api(url + (action === "cancel" ? "/cancelar" : "/mensajes"), {
        method: "POST",
        body: JSON.stringify(
          action === "approve"
            ? { text: "Apruebo la imagen. Haz el vídeo." }
            : action === "reply"
              ? { text, files }
              : {},
        ),
      }),
    onSuccess: async (_, action) => {
      if (action === "reply") {
        setText("");
        setFiles([]);
      }
      await Promise.all([
        client.invalidateQueries({ queryKey: ["pedido", id] }),
        client.invalidateQueries({ queryKey: ["pedidos"] }),
      ]);
    },
  });
  if (!p) return <p>{error?.message ?? "Cargando conversación…"}</p>;
  const last = p.messages.findLast((m) => m.author === "chat");
  const approve = p.status === "espera_respuesta" && last?.files.some((f) => f.mime.startsWith("image/"));
  const busy = uploading || change.isPending;
  return (
    <>
      <Button asChild variant="ghost">
        <Link href="/pedidos">← Peticiones</Link>
      </Button>
      <header className="space-y-2 rounded-xl border bg-card p-4">
        <p className="text-sm font-medium text-muted-foreground">
          {estados[p.status]} · {p.requester.name}
        </p>
        <h1 className="text-2xl font-semibold">
          {p.product.name}
          {p.variant && " · " + p.variant.name}
        </h1>
        <p className="text-sm">
          {tipos[p.kind]} · {isClipModel(p.model) ? CLIP_MODEL_LABEL[p.model] : "Modelo a elección del chat"} ·{" "}
          {p.song?.title ?? (p.audioMode === "original" ? "Audio de la referencia" : "Música a elección del chat")}
        </p>
        {p.referenceUrl && (
          <Button asChild variant="link">
            <a href={p.referenceUrl} target="_blank" rel="noreferrer">
              Ver referencia
            </a>
          </Button>
        )}
        {p.referenceFile && (
          <details>
            <summary className="min-h-11 cursor-pointer py-3 text-sm">Archivo de referencia</summary>
            <Media file={p.referenceFile} />
          </details>
        )}
      </header>
      <ol className="space-y-4" aria-label="Conversación">
        {p.messages.map((m) => (
          <li
            key={m.id}
            className={
              "w-fit max-w-[94%] rounded-2xl p-4 " +
              (m.author === "chat" ? "rounded-bl-sm border bg-card" : "ml-auto rounded-br-sm bg-muted")
            }
          >
            <p className="mb-1 text-xs text-muted-foreground">
              {m.author === "chat" ? "Chat" : m.fromRequester ? p.requester.name : "Dueño"} ·{" "}
              {new Date(m.createdAt).toLocaleString("es-ES", { dateStyle: "short", timeStyle: "short" })}
            </p>
            <p className="whitespace-pre-wrap">{m.text}</p>
            {m.files.map((file, i) => (
              <Media key={i} file={file} direct={`${url}/archivo/${m.id}/${i}`} />
            ))}
          </li>
        ))}
      </ol>
      {(change.error || error) && (
        <p role="alert" className="text-destructive">
          {(change.error || error)?.message}
        </p>
      )}
      {p.status !== "cancelado" && (
        <>
          {approve && (
            <div className="flex flex-wrap gap-2">
              <Button disabled={busy} onClick={() => change.mutate("approve")}>
                Aprobar imagen
              </Button>
              <Button variant="outline" onClick={() => box.current?.focus()}>
                Corregir
              </Button>
            </div>
          )}
          <div className="space-y-3 rounded-xl border bg-card p-3">
            <Textarea
              ref={box}
              value={text}
              disabled={change.isPending}
              onChange={(e) => setText(e.target.value)}
              aria-label="Respuesta"
              placeholder="Escribe tu respuesta…"
            />
            <Adjuntos files={files} onChange={setFiles} busy={busy} onBusy={setUploading} />
            <div className="flex flex-wrap justify-between gap-2">
              <Button
                variant="ghost"
                disabled={busy}
                onClick={() => {
                  if (window.confirm("¿Quieres cancelar esta petición? Ya no podrás responder."))
                    change.mutate("cancel");
                }}
              >
                Cancelar petición
              </Button>
              <Button disabled={busy || (!text.trim() && !files.length)} onClick={() => change.mutate("reply")}>
                Responder
              </Button>
            </div>
          </div>
        </>
      )}
    </>
  );
}
