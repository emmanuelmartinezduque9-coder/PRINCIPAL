"use client";
import Link from "next/link";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { estados, tipos, usePedidos } from "@/components/pedidos/use-pedidos";
export default function Page() {
  const { data, error } = usePedidos();
  return (
    <>
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">Peticiones de vídeo</h1>
        <Button asChild>
          <Link href="/pedidos/nuevo">
            <Plus />
            Pedir un vídeo
          </Link>
        </Button>
      </header>
      {error ? (
        <p role="alert">{error.message}</p>
      ) : !data ? (
        <p>Cargando peticiones…</p>
      ) : !data.pedidos.length ? (
        <div className="rounded-xl border border-dashed p-8 text-center">
          <h2 className="font-medium">Aún no hay peticiones</h2>
          <p className="mt-2 text-sm text-muted-foreground">
            Envía una referencia y explica tu idea. Aquí podrás aprobar la imagen y descargar el vídeo.
          </p>
        </div>
      ) : (
        <ul className="divide-y rounded-xl border bg-card">
          {data.pedidos.map((p) => (
            <li key={p.id}>
              <Link
                className="flex flex-wrap items-center justify-between gap-3 p-4 hover:bg-muted"
                href={"/pedidos/" + p.id}
              >
                <div className="min-w-0">
                  <h2 className="font-semibold">{p.product.name}</h2>
                  <p className="text-sm">{tipos[p.kind]}</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {new Date(p.createdAt).toLocaleDateString("es-ES", { dateStyle: "medium" })}
                    {data.owner ? " · " + p.requester.name : ""}
                  </p>
                </div>
                <span className="rounded-full bg-muted px-3 py-1 text-sm">
                  {estados[p.status]}
                  {p.unread && p.status === "entregado" ? " · Nuevo" : ""}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
