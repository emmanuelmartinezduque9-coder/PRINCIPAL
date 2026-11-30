"use client";

import { useQueryClient } from "@tanstack/react-query";
import { ImagePlus, Loader2 } from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { AVATARS_KEY, GROUP_LABELS, type AvatarJson } from "./labels";

type Group = keyof typeof GROUP_LABELS;
const GROUPS = Object.keys(GROUP_LABELS) as Group[];
const ACCEPT = "image/jpeg,image/png,image/webp";

/** El siguiente número libre de un grupo («niña 3» → 4), para nombrar las fotos nuevas sin chocar. */
export function nextNumber(avatars: Pick<AvatarJson, "name" | "group" | "number">[], group: Group): number {
  const label = GROUP_LABELS[group].toLowerCase();
  const used = avatars.flatMap((a) => {
    if (a.group === group && a.number) return [a.number];
    const m = a.name.toLowerCase().match(new RegExp(`^${label} (\\d+)$`));
    return m ? [Number(m[1])] : [];
  });
  return (used.length ? Math.max(...used) : 0) + 1;
}

/**
 * «Subir fotos» (orden de Emmanuel, 30/11/2026: «no me da la opción de subir imágenes, solo carpetas»): una o varias
 * fotos reales sueltas, con su grupo (mujer, hombre, niña, niño) y, si quiere, la edad. Cada una entra como avatar con
 * el siguiente nombre libre («niña 1», «niña 2»…). La misma foto dos veces no se duplica.
 */
export function UploadPhotos() {
  const client = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [group, setGroup] = useState<Group>("mujer");
  const [age, setAge] = useState("");
  const [busy, setBusy] = useState(false);

  async function upload() {
    const ageYears = age.trim() === "" ? null : Number(age);
    if (ageYears !== null && !(Number.isInteger(ageYears) && ageYears >= 0 && ageYears <= 120)) {
      toast.error("La edad tiene que ser un número entre 0 y 120.");
      return;
    }
    setBusy(true);
    let created = 0;
    let repeated = 0;
    const failed: string[] = [];
    const list = (client.getQueryData<{ avatars: AvatarJson[] }>(AVATARS_KEY)?.avatars ?? []).slice();
    let number = nextNumber(list, group);
    for (const file of files) {
      let done = false;
      for (let attempt = 0; attempt < 5 && !done; attempt++, number++) {
        const form = new FormData();
        form.append("archivo", file);
        form.append("nombre", `${GROUP_LABELS[group].toLowerCase()} ${number}`);
        form.append("grupo", group);
        form.append("numero", String(number));
        if (ageYears !== null) form.append("edad", String(ageYears));
        const response = await fetch("/api/avatares", { method: "POST", body: form });
        const body = await response.json().catch(() => null);
        if (response.status === 409) continue; // Ese nombre ya existe: prueba el siguiente número.
        if (!response.ok) {
          failed.push(`${file.name}: ${body?.error ?? "No se pudo subir."}`);
          done = true;
          break;
        }
        if (body?.created) created += 1;
        else repeated += 1;
        done = true;
      }
    }
    setBusy(false);
    await client.invalidateQueries({ queryKey: AVATARS_KEY });
    if (failed.length) toast.error(`No se pudieron subir: ${failed.join(" · ")}`);
    toast.success(`${created} ${created === 1 ? "foto subida" : "fotos subidas"}${repeated ? ` · ${repeated} ya estaban` : ""}.`);
    setFiles([]);
    setAge("");
  }

  return (
    <>
      <input
        ref={input}
        type="file"
        accept={ACCEPT}
        multiple
        className="sr-only"
        tabIndex={-1}
        aria-hidden
        onChange={(event) => {
          const chosen = [...(event.target.files ?? [])];
          event.target.value = "";
          if (chosen.length) setFiles(chosen);
        }}
      />
      <Button variant="outline" className="h-9 gap-1.5 px-3" disabled={busy} onClick={() => input.current?.click()}>
        <ImagePlus data-icon="inline-start" />
        Subir fotos
      </Button>
      <Dialog open={files.length > 0} onOpenChange={(open) => !open && !busy && setFiles([])}>
        <DialogContent className="sm:max-w-md" showCloseButton={!busy}>
          <DialogHeader>
            <DialogTitle>Subir {files.length === 1 ? "1 foto" : `${files.length} fotos`}</DialogTitle>
          </DialogHeader>
          <div className="flex flex-col gap-4">
            <div className="flex flex-wrap gap-2">
              {files.slice(0, 12).map((file) => (
                // eslint-disable-next-line @next/next/no-img-element
                <img key={file.name + file.size} src={URL.createObjectURL(file)} alt={file.name} className="size-16 rounded-md object-cover" />
              ))}
            </div>
            <fieldset className="flex flex-col gap-2">
              <legend className="mb-1 text-sm font-medium">¿Quién es?</legend>
              <div className="flex flex-wrap gap-2">
                {GROUPS.map((g) => (
                  <Button key={g} type="button" variant={g === group ? "default" : "outline"} className="h-8 px-3" aria-pressed={g === group} onClick={() => setGroup(g)}>
                    {GROUP_LABELS[g]}
                  </Button>
                ))}
              </div>
            </fieldset>
            <label className="flex flex-col gap-1.5 text-sm font-medium">
              Edad aproximada (opcional)
              <Input inputMode="numeric" placeholder="p. ej. 3" value={age} onChange={(event) => setAge(event.target.value.replace(/\D/g, "").slice(0, 3))} className="h-9 w-32" />
            </label>
          </div>
          <DialogFooter>
            <Button disabled={busy} onClick={() => void upload()}>
              {busy ? <Loader2 className="animate-spin" data-icon="inline-start" /> : null}
              Subir
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
