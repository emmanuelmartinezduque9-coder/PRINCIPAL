/** Una idea desde cero o una plantilla congelada prescinden de vídeo fuente; una subida pendiente sigue bloqueando. */
export function withoutReference(video: { kind: string; referenceStatus: string; conceptSnapshot?: unknown }): boolean {
  return (video.kind === "desde_cero" || Boolean(video.conceptSnapshot)) && video.referenceStatus === "not_required";
}
export function referenceReady(video: { kind: string; referenceStatus: string; conceptSnapshot?: unknown }): boolean {
  return video.referenceStatus === "ready" || withoutReference(video);
}
