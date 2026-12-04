/** Solo la creación explícita desde cero prescinde de la referencia; una subida pendiente sigue bloqueando. */
export function withoutReference(video: { kind: string; referenceStatus: string }): boolean {
  return video.kind === "desde_cero" && video.referenceStatus === "not_required";
}
export function referenceReady(video: { kind: string; referenceStatus: string }): boolean {
  return video.referenceStatus === "ready" || withoutReference(video);
}
