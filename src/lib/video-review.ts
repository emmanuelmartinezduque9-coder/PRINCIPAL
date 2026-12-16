import type { VideoReview } from "@/server/videos/revisor";

/**
 * Lo que se enseña de la revisión según el montaje: solo con el montaje hecho. Mientras se monta otro (o si ese falla),
 * manda el montaje y no el «No cumple» del anterior (vídeo 517: pidió otra canción, la app ya estaba montando y seguía
 * en rojo, sin avisar).
 */
export function currentReviewLabel(edit: { status?: string; review?: VideoReview | null }): string | null {
  return edit.status === "en_cola" || edit.status === "montando" || edit.status === "fallido" ? null : reviewLabel(edit.review);
}

/** El aviso de que ya se está montando otro vídeo, o `null` si no hay ninguno en marcha. */
export function remountLabel(edit: { status?: string; latest?: unknown }): string | null {
  if (edit.status !== "en_cola" && edit.status !== "montando") return null;
  return edit.latest ? "Montando un vídeo nuevo…" : "Montando el vídeo…";
}

export function reviewLabel(review?: VideoReview | null): string | null {
  if (!review) return null;
  if (review.status === "ok") return "Revisado ✓";
  if (review.status === "no_cumple") return `No cumple: ${review.issues[0]?.detalle.slice(0, 140) ?? "revisión sin conformidad"}`;
  return review.status === "reparando" ? "Revisando y corrigiendo" : "Revisando…";
}
