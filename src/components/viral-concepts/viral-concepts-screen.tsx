"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { toast } from "sonner";
import { PageHeader } from "@/components/shell/page-header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { api, type Serialized } from "@/lib/api";
import type { ViralConcept } from "@/server/viral-concepts";

type Concept = Serialized<ViralConcept>;
type Choice = { id: number; name: string };
type TestResult = { batchId: number; created: { conceptId: number; videoId: number }[]; failed: { conceptId: number; name: string; error: string }[] };
const KEY = ["conceptos-virales"];
const message = (error: unknown) => error instanceof Error ? error.message : "No se pudo completar la operación.";

export function ViralConceptsScreen() {
  const client = useQueryClient();
  const router = useRouter();
  const concepts = useQuery({ queryKey: KEY, queryFn: () => api<{ concepts: Concept[] }>("/api/conceptos-virales") });
  const products = useQuery({ queryKey: ["productos", "conceptos-virales"], queryFn: () => api<{ products: Choice[] }>("/api/productos") });
  const [productId, setProductId] = useState("");
  const [variantId, setVariantId] = useState("");
  const variants = useQuery({ queryKey: ["variantes", productId], queryFn: () => api<{ variants: Choice[] }>(`/api/productos/${productId}/variantes`), enabled: !!productId });
  const [excluded, setExcluded] = useState<number[]>([]);
  const [editing, setEditing] = useState<Concept | "nuevo" | null>(null);
  const [name, setName] = useState("");
  const [urls, setUrls] = useState("");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<TestResult | null>(null);
  const active = (concepts.data?.concepts ?? []).filter(concept => concept.active);
  const selected = active.filter(concept => !excluded.includes(concept.id));

  function open(concept: Concept | "nuevo") {
    setEditing(concept);
    setName(concept === "nuevo" ? "" : concept.name);
    setUrls(concept === "nuevo" ? "" : concept.referenceUrls.join("\n"));
    setNotes(concept === "nuevo" ? "" : concept.notes ?? "");
    setError(null);
  }
  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (!editing || busy) return;
    setBusy(true);
    setError(null);
    try {
      await api(editing === "nuevo" ? "/api/conceptos-virales" : `/api/conceptos-virales/${editing.id}`, { method: editing === "nuevo" ? "POST" : "PATCH", body: JSON.stringify({ name, notes, referenceUrls: urls.split(/\r?\n/) }) });
      await client.invalidateQueries({ queryKey: KEY });
      setEditing(null);
    } catch (error) { setError(message(error)); } finally { setBusy(false); }
  }
  async function toggle(concept: Concept) {
    setBusy(true);
    try {
      await api(`/api/conceptos-virales/${concept.id}`, { method: "PATCH", body: JSON.stringify({ active: !concept.active }) });
      await client.invalidateQueries({ queryKey: KEY });
    } catch (error) { toast.error(message(error)); } finally { setBusy(false); }
  }
  async function test(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const response = await api<TestResult>("/api/conceptos-virales/testear", { method: "POST", body: JSON.stringify({ productId: Number(productId), variantId: variantId ? Number(variantId) : null, conceptIds: selected.map(concept => concept.id) }) });
      if (response.failed.length) setResult(response);
      else router.push(`/lotes/${response.batchId}`);
    } catch (error) { setError(message(error)); } finally { setBusy(false); }
  }
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-8 pb-12">
      <PageHeader title="Conceptos virales" actions={<Button onClick={() => open("nuevo")} disabled={busy}>Añadir concepto</Button>}>
        <p className="text-sm text-muted-foreground">Guarda tus vídeos validados y adapta su mecánica a cada producto.</p>
      </PageHeader>
      <section aria-label="Biblioteca de conceptos" className="space-y-3">
        {concepts.isPending && <p role="status">Cargando conceptos…</p>}
        {concepts.error && <p role="alert" className="text-destructive">{message(concepts.error)}</p>}
        {concepts.data?.concepts.length === 0 && <div className="rounded-xl border border-dashed p-8 text-center text-muted-foreground">Añade tu primer concepto con uno o varios enlaces de referencia.</div>}
        {concepts.data?.concepts.map(concept => <article key={concept.id} className="rounded-xl border bg-card p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0"><h2 className="font-semibold break-words">{concept.name}</h2><p className="text-sm text-muted-foreground">{concept.referenceUrls.length} {concept.referenceUrls.length === 1 ? "enlace" : "enlaces"}{!concept.active && " · Desactivado"}</p></div>
            <div className="flex gap-2"><Button variant="outline" size="sm" disabled={busy} onClick={() => open(concept)}>Editar</Button><Button variant="ghost" size="sm" disabled={busy} onClick={() => toggle(concept)}>{concept.active ? "Desactivar" : "Activar"}</Button></div>
          </div>
          {concept.notes && <p className="mt-3 whitespace-pre-wrap text-sm break-words">{concept.notes}</p>}
          <ul className="mt-3 space-y-1 text-sm">{concept.referenceUrls.map(url => <li key={url}><a href={url} target="_blank" rel="noopener noreferrer" className="break-all text-primary underline underline-offset-4">{url}</a></li>)}</ul>
        </article>)}
      </section>
      <section className="rounded-xl border bg-card p-5 sm:p-6" aria-labelledby="test-title">
        <h2 id="test-title" className="text-xl font-semibold">Testear un producto</h2>
        <p className="mt-1 text-sm text-muted-foreground">Un vídeo por concepto, usando su primer enlace como referencia.</p>
        <form onSubmit={test} className="mt-5 space-y-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="space-y-2 text-sm font-medium"><span>Producto</span><select required className="h-10 w-full rounded-md border bg-background px-3" value={productId} disabled={busy || products.isPending} onChange={event => { setProductId(event.target.value); setVariantId(""); setResult(null); }}><option value="">Elige un producto</option>{products.data?.products.map(product => <option key={product.id} value={product.id}>{product.name}</option>)}</select></label>
            {!!variants.data?.variants.length && <label className="space-y-2 text-sm font-medium"><span>Variante</span><select className="h-10 w-full rounded-md border bg-background px-3" value={variantId} disabled={busy} onChange={event => setVariantId(event.target.value)}><option value="">Las fotos de siempre</option>{variants.data.variants.map(variant => <option key={variant.id} value={variant.id}>{variant.name}</option>)}</select></label>}
          </div>
          {(products.error || variants.error) && <p role="alert" className="text-destructive">{message(products.error ?? variants.error)}</p>}
          <fieldset disabled={busy} className="space-y-3"><legend className="mb-3 text-sm font-medium">Conceptos del test ({selected.length})</legend>{active.map(concept => <label key={concept.id} className="flex items-center gap-3 text-sm"><input type="checkbox" checked={!excluded.includes(concept.id)} onChange={event => setExcluded(ids => event.target.checked ? ids.filter(id => id !== concept.id) : [...ids, concept.id])} className="size-4 accent-primary" />{concept.name}</label>)}{!active.length && <p className="text-sm text-muted-foreground">Añade o activa un concepto para empezar.</p>}</fieldset>
          {error && !editing && <p role="alert" className="text-sm text-destructive">{error}</p>}
          {result && <div role="status" className="space-y-2 rounded-md border p-4 text-sm"><p>Se crearon {result.created.length} vídeos. Estos conceptos no se pudieron añadir:</p><ul>{result.failed.map(failure => <li key={failure.conceptId}><strong>{failure.name}:</strong> {failure.error}</li>)}</ul><Button asChild variant="outline"><Link href={`/lotes/${result.batchId}`}>Abrir lote de test</Link></Button></div>}
          <Button type="submit" disabled={busy || !productId || !selected.length || variants.isFetching || !!variants.error || !!products.error}>{busy ? "Preparando…" : "Crear lote de test"}</Button>
        </form>
      </section>
      <Dialog open={editing !== null} onOpenChange={open => { if (!open && !busy) setEditing(null); }}>
        <DialogContent><DialogHeader><DialogTitle>{editing === "nuevo" ? "Añadir concepto" : "Editar concepto"}</DialogTitle><DialogDescription>Guarda entre 1 y 10 enlaces de vídeos de referencia.</DialogDescription></DialogHeader>
          <form onSubmit={save} className="space-y-4">
            <label className="block space-y-2 text-sm font-medium"><span>Nombre</span><Input required maxLength={200} value={name} onChange={event => setName(event.target.value)} /></label>
            <label className="block space-y-2 text-sm font-medium"><span>Enlaces de referencia, uno por línea</span><Textarea required rows={5} value={urls} onChange={event => setUrls(event.target.value)} placeholder="https://www.instagram.com/reel/…" /></label>
            <label className="block space-y-2 text-sm font-medium"><span>Cómo adaptarlo (opcional)</span><Textarea rows={4} maxLength={10000} value={notes} onChange={event => setNotes(event.target.value)} /></label>
            {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
            <div className="flex justify-end gap-2"><Button type="button" variant="outline" disabled={busy} onClick={() => setEditing(null)}>Cancelar</Button><Button type="submit" disabled={busy}>{busy ? "Guardando…" : "Guardar concepto"}</Button></div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
