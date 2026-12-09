import type { VideoReview } from "@/server/videos/revisor";
export function reviewLabel(review?: VideoReview | null): string | null {
  if (!review) return null;
  if (review.status === "ok") return "Revisado ✓";
  if (review.status === "no_cumple") return `No cumple: ${review.issues[0]?.detalle.slice(0, 140) ?? "revisión sin conformidad"}`;
  return review.status === "reparando" ? "Revisando y corrigiendo" : "Revisando…";
}
