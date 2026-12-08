"use client";

import { useQuery } from "@tanstack/react-query";
import { Brain, ClipboardCheck, Smartphone, BookOpen, Film, Layers, LogOut, Music, Package, Settings, TrendingUp, UserRound, Users, Wallet, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import type { AuthUser } from "@/server/auth";
import { api } from "@/lib/api";
import { cn, initials } from "@/lib/utils";
import { MacSessionWarning } from "./mac-session-warning";
import { Brand } from "./brand";
import { ThemeToggle } from "./theme-toggle";
import { useNewBatchDraft } from "@/components/batches/draft-provider";
import { ReportButton } from "@/components/mejoras/report-button";

interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  /** Solo el dueño lo ve. */
  ownerOnly?: boolean;
}

const NAV: NavItem[] = [
  { href: "/productos", label: "Productos", icon: Package },
  { href: "/lotes", label: "Lotes", icon: Layers },
  { href: "/biblioteca", label: "Biblioteca", icon: Film },
  { href: "/moviles", label: "Móviles", icon: Smartphone },
  { href: "/canciones", label: "Canciones", icon: Music },
  { href: "/avatares", label: "Avatares", icon: UserRound },
  { href: "/mejoras", label: "Mejoras", icon: TrendingUp },
  { href: "/comprobacion", label: "Comprobación", icon: ClipboardCheck },
  { href: "/cerebro", label: "Cerebro", icon: Brain, ownerOnly: true },
  { href: "/gasto", label: "Gasto", icon: Wallet, ownerOnly: true },
  { href: "/reglas", label: "Reglas", icon: BookOpen, ownerOnly: true },
  { href: "/personas", label: "Personas", icon: Users, ownerOnly: true },
  { href: "/ajustes", label: "Ajustes", icon: Settings },
];

const ROLE_LABELS: Record<AuthUser["role"], string> = { dueno: "Dueño", colaborador: "Colaborador" };

/** Opciones del menú que ve una persona según su papel: todos, Productos, Lotes, Biblioteca, Canciones, Avatares, Mejoras (sus reportes), Comprobación (de sus vídeos) y Ajustes; el dueño, además Cerebro (de cuentas), Gasto, Reglas y Personas. */
export function navFor(role: AuthUser["role"] | undefined): NavItem[] {
  return NAV.filter((item) => !item.ownerOnly || role === "dueno");
}

function useMe() {
  return useQuery({
    queryKey: ["me"],
    queryFn: () => api<{ user: AuthUser | null; authRequired: boolean }>("/api/auth/me"),
    staleTime: 5 * 60_000,
  });
}

function HomeLink() {
  return (
    <Link
      href="/productos"
      aria-label="PRINCIPAL, ir a Productos"
      className="rounded-lg outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      <Brand />
    </Link>
  );
}

async function signOut() {
  await fetch("/api/auth/logout", { method: "POST" });
  // Recarga completa a propósito: así no queda nada de la sesión anterior en pantalla.
  // eslint-disable-next-line @next/next/no-location-assign-relative-destination
  window.location.href = "/login";
}

function SignOutButton({ className, label }: { className?: string; label?: string }) {
  const { data } = useMe();
  // Sin inicio de sesión (uso en el propio ordenador) no hay nada de lo que salir.
  if (!data?.authRequired || !data.user) return null;
  return (
    <button
      type="button"
      onClick={signOut}
      aria-label={label ? undefined : "Salir"}
      className={cn(
        "flex items-center gap-2 rounded-lg text-sm text-muted-foreground transition-colors outline-none hover:bg-foreground/[0.05] hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50",
        className,
      )}
    >
      <LogOut className="size-4 shrink-0" aria-hidden />
      {label}
    </button>
  );
}

function CurrentUser({ user }: { user: AuthUser }) {
  return (
    <div className="flex min-w-0 flex-1 items-center gap-2.5 px-1.5 py-1">
      <span
        aria-hidden
        className="grid size-8 shrink-0 place-items-center rounded-full bg-brand/15 text-xs font-semibold text-brand-ink"
      >
        {initials(user.name)}
      </span>
      <span className="min-w-0 leading-tight">
        <span className="block truncate text-sm font-medium">{user.name}</span>
        {/* El papel solo se repite si dice algo que el nombre no dice. */}
        {user.name !== ROLE_LABELS[user.role] ? (
          <span className="block truncate text-xs text-muted-foreground">{ROLE_LABELS[user.role]}</span>
        ) : null}
      </span>
    </div>
  );
}

const scrollKey = (path: string) => `principal:scroll:${path}`;

function readScroll(path: string): number | null {
  try {
    const value = sessionStorage.getItem(scrollKey(path));
    return value === null ? null : Number(value);
  } catch {
    return null;
  }
}

function saveScroll(path: string, top: number) {
  try {
    sessionStorage.setItem(scrollKey(path), String(Math.round(top)));
  } catch {
    // Sin almacenamiento (ventana privada): simplemente no se recuerda la posición.
  }
}

/**
 * En el ordenador se desplaza la columna del contenido, no la ventana, así que lo que el
 * navegador hace solo con la ventana se hace aquí: el teclado (Espacio, AvPág, Inicio, Fin)
 * desplaza la columna desde que se abre la página, cada pantalla nueva empieza arriba y al
 * volver atrás se recupera la posición en la que se estaba.
 */
function useContentColumn(pathname: string) {
  const column = useRef<HTMLDivElement>(null);
  const cameBack = useRef(false);
  const current = useRef(pathname);

  // Guarda la posición de cada dirección mientras se desplaza.
  useEffect(() => {
    const el = column.current;
    if (!el) return;
    let frame = 0;
    const onScroll = () => {
      cancelAnimationFrame(frame);
      // Al cambiar de pantalla el contenido se acorta y el navegador recorta la posición: ese
      // desplazamiento ya no es de la pantalla anterior (la dirección ha cambiado) y no se guarda.
      frame = requestAnimationFrame(() => {
        if (window.location.pathname === current.current) saveScroll(current.current, el.scrollTop);
      });
    };
    // Justo antes de seguir un enlace se guarda la posición exacta de la pantalla que se deja.
    const onClick = (event: MouseEvent) => {
      if (event.target instanceof Element && event.target.closest("a[href]")) saveScroll(current.current, el.scrollTop);
    };
    const onPop = () => {
      cameBack.current = true;
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    document.addEventListener("click", onClick, true);
    window.addEventListener("popstate", onPop);
    // Al recargar o llegar con «Atrás» desde otra web, también se recupera la posición.
    const nav = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
    cameBack.current = nav?.type === "reload" || nav?.type === "back_forward";
    return () => {
      cancelAnimationFrame(frame);
      el.removeEventListener("scroll", onScroll);
      document.removeEventListener("click", onClick, true);
      window.removeEventListener("popstate", onPop);
    };
  }, []);

  useEffect(() => {
    const el = column.current;
    if (!el) return;
    current.current = pathname;
    const back = cameBack.current;
    cameBack.current = false;

    // El foco pasa a la columna salvo que la pantalla ya lo haya puesto en un campo.
    const active = document.activeElement;
    if (!active || active === document.body || !el.contains(active)) el.focus({ preventScroll: true });

    const target = back ? readScroll(pathname) : null;
    if (!target) {
      el.scrollTop = 0;
      return;
    }
    // El contenido puede tardar un poco en tener su alto (datos, imágenes): se reintenta
    // durante un segundo como mucho hasta poder llegar a la posición guardada.
    let tries = 0;
    let frame = 0;
    const restore = () => {
      el.scrollTop = target;
      if (Math.abs(el.scrollTop - target) > 2 && tries++ < 60) frame = requestAnimationFrame(restore);
    };
    restore();
    return () => cancelAnimationFrame(frame);
  }, [pathname]);

  return column;
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const column = useContentColumn(pathname);
  const { data } = useMe();
  const items = navFor(data?.user?.role);
  const { hasDraft } = useNewBatchDraft();
  /** Punto en «Lotes» mientras hay un borrador de lote sin enviar. */
  const dot = (href: string) =>
    href === "/lotes" && hasDraft ? <span className="size-1.5 shrink-0 rounded-full bg-warning" role="img" aria-label="Borrador sin enviar" /> : null;
  /**
   * «Lotes» lleva siempre a la lista de lotes (terminados, en marcha y el borrador como «Continuar lote»), nunca
   * directamente a un borrador (orden de Emmanuel, 08/12/2026).
   */
  const hrefOf = (href: string) => href;
  const isActive = (href: string) => pathname === href || pathname.startsWith(`${href}/`);

  return (
    <div className="flex min-h-dvh bg-background md:h-dvh md:min-h-0 md:overflow-hidden">
      {/* Ordenador y tableta: menú lateral fijo. */}
      <aside className="hidden w-56 shrink-0 flex-col border-r border-sidebar-border bg-sidebar md:flex lg:w-60">
        <div className="flex h-16 items-center px-4">
          <HomeLink />
        </div>
        <nav aria-label="Principal" className="flex flex-col gap-0.5 px-3 pt-2">
          {items.map(({ href, label, icon: Icon }) => {
            const active = isActive(href);
            return (
              <Link
                key={href}
                href={hrefOf(href)}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "group flex h-9 items-center gap-2.5 rounded-lg px-2.5 text-sm transition-colors duration-150 outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                  active
                    ? "bg-card font-medium text-foreground shadow-card ring-1 ring-border"
                    : "text-muted-foreground hover:bg-sidebar-accent hover:text-foreground",
                )}
              >
                <Icon className={cn("size-4 shrink-0 transition-colors", active ? "text-brand" : "text-muted-foreground group-hover:text-foreground")} aria-hidden />
                {label}
                {dot(href) ? <span className="ml-auto flex">{dot(href)}</span> : null}
              </Link>
            );
          })}
        </nav>
        <div className="mt-auto flex flex-col gap-2 p-3">
          <ReportButton target={{ stage: "pantalla" }} className="justify-start" />
          <ThemeToggle className="w-full" />
          <div className="flex items-center gap-1 rounded-lg">
            {data?.user ? <CurrentUser user={data.user} /> : null}
            <SignOutButton className="ml-auto size-9 justify-center" />
          </div>
        </div>
      </aside>

      <div ref={column} tabIndex={-1} className="flex min-w-0 flex-1 flex-col outline-none md:overflow-y-auto">
        {/* Móvil: cabecera sencilla. */}
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b bg-background/90 px-4 backdrop-blur md:hidden">
          <HomeLink />
          <div className="flex items-center gap-1">
            <ReportButton target={{ stage: "pantalla" }} compact className="size-10 justify-center" />
            <ThemeToggle />
            <SignOutButton className="size-10 justify-center" />
          </div>
        </header>

        <main className="flex flex-1 flex-col px-4 pt-6 pb-28 md:px-10 md:pt-8 md:pb-10">
          <div className="mx-auto flex w-full max-w-[1240px] flex-1 flex-col"><MacSessionWarning owner={data?.user?.role === "dueno"} />{children}</div>
        </main>
      </div>

      {/* Móvil: barra inferior fija. */}
      <nav
        aria-label="Principal"
        className="fixed inset-x-0 bottom-0 z-40 border-t bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden"
      >
        <ul className="mx-auto flex max-w-md">
          {items.map(({ href, label, icon: Icon }) => (
            <li key={href} className="min-w-0 flex-1">
              <Link
                href={hrefOf(href)}
                aria-current={isActive(href) ? "page" : undefined}
                className={cn(
                  // Con las siete opciones del dueño no caben a 12 px: letra algo menor y recorte, sin pisarse.
                  "flex h-16 min-w-0 flex-col items-center justify-center gap-1 transition-colors",
                  items.length > 5 ? "text-[11px] tracking-tight" : "text-xs",
                  isActive(href) ? "font-semibold text-foreground" : "text-muted-foreground",
                )}
              >
                <span className="relative">
                  <Icon className={cn("size-5 shrink-0", isActive(href) && "text-brand")} aria-hidden />
                  {dot(href) ? <span className="absolute -top-0.5 -right-1 flex">{dot(href)}</span> : null}
                </span>
                <span className="max-w-full truncate px-0.5">{label}</span>
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  );
}
