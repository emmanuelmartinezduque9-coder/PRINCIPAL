"use client";
import { MusicPicker } from "@/components/songs/music-picker";
import { BEST_FIT_CHOICE, ORIGINAL_AUDIO_CHOICE } from "@/components/songs/song-list";
import type { SongJson } from "@/components/songs/labels";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { DictateButton } from "@/components/videos/dictate-button";
import { Adjuntos } from "@/components/pedidos/adjuntos";
import { tipos } from "@/components/pedidos/use-pedidos";
import { api } from "@/lib/api";
import { CLIP_MODEL_OPTIONS, CLIP_MODEL_LABEL } from "@/lib/clip-models";
import type { ChatFile } from "@/db/schema";

type Choice = { id: number; name: string };
const select = "block min-h-11 w-full min-w-0 max-w-full rounded-lg border bg-background px-3 font-normal";
export default function Page() {
  const router = useRouter();
  const client = useQueryClient();
  const [product, setProduct] = useState("");
  const [instructions, setInstructions] = useState("");
  const [files, setFiles] = useState<ChatFile[]>([]);
  const [uploading, setUploading] = useState(false);
  const products = useQuery({
    queryKey: ["pedidos-productos"],
    queryFn: () => api<{ products: Choice[] }>("/api/productos"),
  });
  const variants = useQuery({
    queryKey: ["pedidos-variantes", product],
    enabled: !!product,
    queryFn: () => api<{ variants: Choice[] }>("/api/productos/" + product + "/variantes"),
  });
  const [song, setSong] = useState<SongJson | null>(null);
  const [music, setMusic] = useState(BEST_FIT_CHOICE.value);
  const send = useMutation({
    mutationFn: (form: FormData) => {
      return api<{ id: number }>("/api/pedidos", {
        method: "POST",
        body: JSON.stringify({
          productId: Number(product),
          variantId: Number(form.get("variant")) || null,
          instructions,
          referenceUrl: String(form.get("url") ?? "").trim() || null,
          referenceFile: files[0],
          kind: form.get("kind"),
          model: form.get("model"),
          audioMode: song ? "cancion" : music,
          songId: song?.id ?? null,
        }),
      });
    },
    onSuccess: ({ id }) => {
      void client.invalidateQueries({ queryKey: ["pedidos"] });
      router.push("/pedidos/" + id);
    },
  });
  const busy = uploading || send.isPending || send.isSuccess;
  const error = send.error || products.error || variants.error;
  return (
    <>
      <Button asChild variant="ghost">
        <Link href="/pedidos">← Peticiones</Link>
      </Button>
      <h1 className="text-2xl font-semibold">Pedir un vídeo</h1>
      <form
        className="space-y-5 rounded-xl border bg-card p-4 sm:p-6 [&>label]:block [&>label]:space-y-2 [&>label]:font-medium"
        onSubmit={(e) => {
          e.preventDefault();
          if (!busy) send.mutate(new FormData(e.currentTarget));
        }}
      >
        <label>
          <span>Producto</span>
          <select required className={select} value={product} onChange={(e) => setProduct(e.target.value)}>
            <option value="">Elige un producto</option>
            {products.data?.products.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        {!!variants.data?.variants.length && (
          <label>
            <span>Variante</span>
            <select key={product} className={select} name="variant">
              <option value="">La principal</option>
              {variants.data.variants.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <fieldset className="min-w-0 space-y-2">
          <legend className="font-medium">Vídeo de referencia</legend>
          <Input
            aria-label="Enlace de referencia"
            type="url"
            name="url"
            placeholder="Pega un enlace o sube un archivo"
            required={!files.length}
            className="min-h-11"
          />
          <Adjuntos single files={files} onChange={setFiles} busy={busy} onBusy={setUploading} />
          <p className="text-xs text-muted-foreground">Vídeo de hasta 300 MB o imagen de hasta 20 MB.</p>
        </fieldset>
        <div className="space-y-2">
          <label htmlFor="idea">¿Cómo quieres que sea el vídeo?</label>
          <Textarea
            id="idea"
            required
            maxLength={5000}
            className="min-h-40"
            value={instructions}
            onChange={(e) => setInstructions(e.target.value)}
          />
          <DictateButton onText={(text) => setInstructions((v) => [v, text].filter(Boolean).join(" "))} />
        </div>
        <label>
          <span>Tipo</span>
          <select className={select} name="kind" defaultValue="adaptar">
            {Object.entries(tipos).map(([id, title]) => (
              <option key={id} value={id}>
                {title}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span>Modelo</span>
          <select className={select} name="model">
            <option value="decide_chat">Que lo elija el chat</option>
            {CLIP_MODEL_OPTIONS.map((id) => (
              <option key={id} value={id}>
                {CLIP_MODEL_LABEL[id]}
              </option>
            ))}
          </select>
        </label>
        <div className="space-y-2">
          <span className="block font-medium">Canción</span>
          <MusicPicker
            value={song}
            other={music}
            extras={[BEST_FIT_CHOICE, { ...ORIGINAL_AUDIO_CHOICE, label: "La misma de la referencia" }]}
            onChange={(choice) => {
              setSong(typeof choice === "string" ? null : choice);
              if (typeof choice === "string") setMusic(choice);
            }}
            className="min-h-11 w-full"
          />
        </div>
        {error && (
          <p role="alert" className="text-destructive">
            {error.message}
          </p>
        )}
        <Button className="w-full" disabled={busy || variants.isFetching || !!variants.error}>
          {send.isPending ? "Enviando…" : "Enviar"}
        </Button>
      </form>
    </>
  );
}
