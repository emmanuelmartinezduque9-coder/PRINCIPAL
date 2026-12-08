"use client";

import { useSyncExternalStore } from "react";

/** Por debajo de `md` (768 px): el iPhone. Igual que los `max-md:` de Tailwind. */
const QUERY = "(max-width: 767.98px)";

function subscribe(onChange: () => void) {
  const media = window.matchMedia(QUERY);
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
}

/**
 * ¿Pantalla de móvil? Para lo que no basta con CSS: pintar una tabla ancha como tarjetas sin
 * repetir en la página los mismos campos (con su estado y su `id`). En el servidor, escritorio.
 */
export function useIsMobile(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(QUERY).matches,
    () => false,
  );
}
