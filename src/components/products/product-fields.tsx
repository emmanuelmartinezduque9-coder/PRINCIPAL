"use client";

import type { ProductPhysicalFacts } from "@/lib/product-physical-facts";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { COUNTRY_LABELS, LANGUAGE_LABELS } from "./labels";

export interface ProductValues {
  kind: "fisico" | "cancion";
  name: string;
  summary: string;
  bodyRecipe?: string | null;
  language: string;
  countries: string[];
  physicalFacts?: ProductPhysicalFacts | null;
}

/** Campos de un producto (nombre, qué hace, idioma y países), para crearlo y para editarlo. */
export function ProductFields({
  values,
  onChange,
  autoFocus,
}: {
  values: ProductValues;
  onChange: (values: ProductValues) => void;
  autoFocus?: boolean;
}) {
  const set = (patch: Partial<ProductValues>) => onChange({ ...values, ...patch });

  const physical = values.physicalFacts ?? { lengthCm: null, widthCm: null, heightCm: null, comparisonObject: null, mountingPoint: null, source: null };
  const setPhysical = (patch: Partial<ProductPhysicalFacts>) => set({ physicalFacts: { ...physical, ...patch } });
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-2">
        <Label htmlFor="product-kind">Tipo de producto</Label>
        <Select value={values.kind} onValueChange={(kind) => set({ kind: kind as ProductValues["kind"] })}>
          <SelectTrigger id="product-kind" className="w-full data-[size=default]:h-10"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="fisico">Producto físico</SelectItem>
            <SelectItem value="cancion">Canciones personalizadas</SelectItem>
          </SelectContent>
        </Select>
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="name">Nombre</Label>
        <Input
          id="name"
          className="h-10"
          value={values.name}
          onChange={(e) => set({ name: e.target.value })}
          maxLength={200}
          required
          autoComplete="off"
          autoFocus={autoFocus}
        />
      </div>

      <div className="flex flex-col gap-2">
        <Label htmlFor="summary">Qué hace</Label>
        <Textarea
          id="summary"
          rows={3}
          value={values.summary}
          onChange={(e) => set({ summary: e.target.value })}
          maxLength={1000}
          required
          placeholder="Hace helado en 2 minutos sin hielo"
        />
      </div>

      {values.kind === "fisico" && <div className="flex flex-col gap-2">
        <Label htmlFor="bodyRecipe">Cuerpo de siempre</Label>
        <Textarea id="bodyRecipe" rows={4} value={values.bodyRecipe ?? ""} onChange={(e) => set({ bodyRecipe: e.target.value })} placeholder="Acciones del producto después del gancho, en orden" />
      </div>}

      {values.kind === "fisico" ? (
        <fieldset className="flex flex-col gap-3">
          <legend className="mb-2 text-sm font-medium">Tamaño real e instalación</legend>
          <p className="text-sm text-muted-foreground">Medidas del artículo en cm. Deja vacío lo que no se conozca.</p>
          <div className="grid grid-cols-3 gap-3">
            {([['lengthCm', 'Largo'], ['widthCm', 'Ancho'], ['heightCm', 'Alto']] as const).map(([key, label]) => (
              <div key={key} className="flex flex-col gap-2">
                <Label htmlFor={`physical-${key}`}>{label} (cm)</Label>
                <Input id={`physical-${key}`} type="number" min="0.001" step="any" value={physical[key] ?? ""} onChange={(e) => setPhysical({ [key]: e.target.value === "" ? null : Number(e.target.value) })} />
              </div>
            ))}
          </div>
          {([['comparisonObject', 'Objeto de comparación'], ['mountingPoint', 'Punto real de montaje'], ['source', 'Fuente de los datos']] as const).map(([key, label]) => (
            <div key={key} className="flex flex-col gap-2">
              <Label htmlFor={`physical-${key}`}>{label}</Label>
              <Input id={`physical-${key}`} maxLength={1000} value={physical[key] ?? ""} onChange={(e) => setPhysical({ [key]: e.target.value || null })} />
            </div>
          ))}
        </fieldset>
      ) : null}

      <div className="flex flex-col gap-2">
        <Label htmlFor="language">Idioma</Label>
        <Select value={values.language} onValueChange={(language) => set({ language })}>
          <SelectTrigger id="language" className="w-full data-[size=default]:h-10">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {Object.entries(LANGUAGE_LABELS).map(([code, label]) => (
              <SelectItem key={code} value={code}>
                {label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-sm font-medium">Países</legend>
        <div className="grid grid-cols-2 gap-2">
          {Object.entries(COUNTRY_LABELS).map(([code, label]) => {
            const on = values.countries.includes(code);
            return (
              <label
                key={code}
                className={cn(
                  "flex h-10 cursor-pointer items-center gap-2.5 rounded-lg border px-3 text-sm transition-colors has-[:focus-visible]:ring-3 has-[:focus-visible]:ring-ring/50",
                  on
                    ? "border-foreground bg-foreground/[0.07] font-medium text-foreground ring-1 ring-foreground"
                    : "text-muted-foreground hover:border-foreground/30 hover:bg-muted/50",
                )}
              >
                <input
                  type="checkbox"
                  className="size-4 accent-foreground"
                  checked={on}
                  onChange={(e) =>
                    set({ countries: e.target.checked ? [...values.countries, code] : values.countries.filter((c) => c !== code) })
                  }
                />
                {label}
              </label>
            );
          })}
        </div>
      </fieldset>
    </div>
  );
}
