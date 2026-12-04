"use client";

import { useQuery } from "@tanstack/react-query";
import { BookOpen, Loader2 } from "lucide-react";
import { useState } from "react";
import { countryLabels, languageLabel, type ProductView } from "@/components/products/labels";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { api } from "@/lib/api";
import { fold } from "@/lib/avatar-groups";
import type { ConceptVersion } from "@/server/concept-library/catalog";
import { ProductPicker, VariantPicker, type VariantJson } from "./batch-fields";

export type ConceptScope = "solo_gancho" | "completo";
export interface ConceptChoice { productId: number; variantId: number | null; snapshot: ConceptVersion; scope: ConceptScope }
interface Family { family: string; versions: ConceptVersion[] }
const FIRST_FAMILIES = ["1,2,3", "SACAR PRODUCTO DE LA CAJA", "ABRIR LA CAJA Y VER EL PRODUCTO DENTRO", "COGER LA CAJA DEL ESTANTE", "LEVANTAR LA CAJA Y MOSTRARLA", "COLOCAR LA CAJA EN EL CARRITO POV", "ARRASAR CON LAS CAJAS DEL ESTANTE", "DEJAR CAER CAFE", "DEJAR CAER EL CAFE ANTE EL ESCAPARATE", "ESCUPIR EL CAFE Y GIRO AL ESTANTE", "BOTELLA CAE Y GIRO AL MURO DE CAJAS", "NO WAY REGALO (aleman)", "REGALO DESENVOLVER MMS", "TIENDA SENALA Y GIRO A LOS BUZOS", "SORPRESA Y BARRIDO A LOS BUZOS", "COLA EN LA TIENDA CON LOS PERROS", "POV ACERCARSE A LA TIENDA", "ESCANEAR LA CAJA EN LA CAJA REGISTRADORA"];
const order = (family: string) => { const i = FIRST_FAMILIES.indexOf(family); return i < 0 ? FIRST_FAMILIES.length : i; };
export const validationLabel = (version: ConceptVersion) => version.validation.state === "documented_template" ? "Plantilla validada · evidencia documental" : version.validation.state === "rejected" ? "Resultado rechazado" : "Pendiente de aprobación";

/** Una única biblioteca para conceptos y ganchos; elegir no genera ni gasta. */
export function ConceptPicker({ productId, products, disabled, onPick, hookOnly = false, initialVariant = null, label }: {
  productId: number | null; products: ProductView[]; disabled: boolean; onPick: (choice: ConceptChoice) => void;
  hookOnly?: boolean; initialVariant?: number | null; label?: string;
}) {
  const [open, setOpen] = useState(false);
  const [chosenProductId, setChosenProductId] = useState<number | null>(null);
  const [variantId, setVariantId] = useState<number | null>(initialVariant);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<Record<string, string>>({});
  const [scope, setScope] = useState<ConceptScope>(hookOnly ? "solo_gancho" : "completo");
  const destination = productId ?? chosenProductId;
  const product = products.find((p) => p.id === destination);
  const variants = useQuery({ queryKey: ["variants", destination], queryFn: () => api<{ variants: VariantJson[] }>(`/api/productos/${destination}/variantes`), enabled: open && destination !== null });
  const library = useQuery({ queryKey: ["concept-library", destination], queryFn: () => api<{ families: Family[] }>(`/api/conceptos?productId=${destination}`), enabled: open && destination !== null });
  const families = (library.data?.families ?? []).map((family) => ({ ...family, versions: family.versions.filter((v) => hookOnly ? v.type === "gancho" : scope !== "solo_gancho" || v.type !== "cuerpo") })).filter((family) => family.versions.length && (!query.trim() || fold(family.family).includes(fold(query)) || family.versions.some((v) => fold(v.name).includes(fold(query))))).sort((a, b) => order(a.family) - order(b.family) || a.family.localeCompare(b.family, "es"));
  return <>
    <Button type="button" variant="ghost" className="h-9 gap-2 px-3 text-muted-foreground" disabled={disabled} onClick={() => { setChosenProductId(null); setVariantId(initialVariant); setQuery(""); setScope(hookOnly ? "solo_gancho" : "completo"); setOpen(true); }}><BookOpen aria-hidden />{label ?? (hookOnly ? "Desde biblioteca de ganchos validados" : "Usar concepto validado")}</Button>
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="flex max-h-[90dvh] flex-col overflow-hidden sm:max-w-3xl">
        <DialogHeader><DialogTitle>{hookOnly ? "Biblioteca de ganchos" : "Usar concepto validado"}</DialogTitle><DialogDescription>Conserva la mecánica y adapta la escena a tu producto. Cada resultado nuevo queda pendiente de aprobación.</DialogDescription></DialogHeader>
        <div className="flex flex-wrap items-center gap-3">
          {productId === null ? <ProductPicker products={products} value={chosenProductId} onChange={(id) => { setChosenProductId(id); setVariantId(null); }} /> : product ? <span className="text-sm font-medium">{product.instagramAccount || product.name} · {product.name}</span> : null}
          {destination !== null ? <VariantPicker field variants={variants.data?.variants ?? []} coverPhotoId={product?.coverPhotoId} value={variantId} onChange={setVariantId} /> : null}
          {!hookOnly ? <label className="flex items-center gap-2 text-sm">Alcance<select aria-label="Alcance del concepto" className="h-9 rounded-md border bg-background px-2" value={scope} onChange={(e) => setScope(e.target.value as ConceptScope)}><option value="completo">Concepto completo</option><option value="solo_gancho">Solo gancho</option></select></label> : null}
        </div>
        {product ? <p className="text-sm text-muted-foreground">Destino: {countryLabels(product.countries).join(", ")} · {languageLabel(product.language)}. Se recuperan la ficha del producto, su funcionamiento y las fotos de la variante y su caja. Después puedes ajustar avatar, instrucciones, referencias, modelo y canción en la tarjeta.</p> : null}
        {destination === null ? <p className="py-6 text-sm text-muted-foreground">Elige la cuenta y el producto para ver su biblioteca.</p> : <>
          <Input type="search" aria-label="Buscar concepto por nombre" placeholder="Buscar concepto por nombre" value={query} onChange={(e) => setQuery(e.target.value)} />
          {library.isLoading || variants.isLoading ? <p role="status" className="flex items-center gap-2 py-6 text-sm"><Loader2 className="size-4 animate-spin" aria-hidden />Cargando biblioteca…</p> : library.error || variants.error ? <p role="alert" className="text-sm text-destructive">{(library.error ?? variants.error)?.message}</p> : !families.length ? <p className="py-6 text-sm text-muted-foreground">No hay conceptos con ese nombre para esta cuenta.</p> : <ul className="flex min-h-0 flex-col gap-3 overflow-y-auto pr-1" aria-label="Familias de conceptos">
            {families.map((family) => { const version = family.versions.find((v) => v.version === selected[family.family]) ?? family.versions[0]; return <li key={family.family} className="flex flex-col gap-3 rounded-lg border p-4">
              <div><h3 className="text-sm font-semibold">{family.family}</h3><p className="mt-1 text-sm text-muted-foreground">{version.fixedMechanic.description}</p></div>
              <select aria-label={`Versión de ${family.family}`} className="h-10 w-full min-w-0 rounded-md border bg-background px-2 text-sm" value={version.version} onChange={(e) => setSelected((all) => ({ ...all, [family.family]: e.target.value }))}>{family.versions.map((v) => <option key={v.version} value={v.version}>{v.name} · {v.version.slice(0, 8)} · {validationLabel(v)}</option>)}</select>
              <div className="flex flex-wrap items-center gap-2"><Badge variant="outline">{validationLabel(version)}</Badge>{version.compatibility.mode === "specialized" ? <span className="text-xs text-muted-foreground">Especializado: {version.compatibility.products.join(", ")}</span> : null}</div>
              <p className="text-xs text-muted-foreground">{version.validation.note}</p>
              <details className="text-xs"><summary className="cursor-pointer text-muted-foreground">Ver prompt original de esta versión</summary><pre className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap font-sans">{version.originalPrompt}</pre></details>
              <div className="flex flex-wrap items-center justify-between gap-3"><span className="text-xs text-muted-foreground">Ejemplo histórico sin archivo reproducible disponible.</span><Button type="button" disabled={disabled || version.validation.state === "rejected" || version.compatibility.mode === "unreviewed" || (version.compatibility.mode === "specialized" && product !== undefined && !version.compatibility.products.some((name) => fold(product.name).includes(fold(name)))) || (scope === "solo_gancho" && version.type === "cuerpo") || variants.isFetching} onClick={() => { onPick({ productId: destination, variantId, snapshot: structuredClone(version), scope }); setOpen(false); }}>Añadir al lote</Button></div>
            </li>; })}
          </ul>}
        </>}
      </DialogContent>
    </Dialog>
  </>;
}
