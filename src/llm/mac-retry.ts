/** Un corte del Mac puede recuperar la misma llamada dos veces sin fallar el paso. */
export const MAX_MAC_RETRIES = 2;

/** Errores de ejecución interrumpida, no rechazos del modelo ni límites de la suscripción. */
export function isMacInterruption(error: string): boolean {
  return /(?:Mac.*(?:apag|señales|conexión)|reserva.*(?:caduc|perdi)|tarea.*(?:perdi|perdió)|Claude Code terminó sin respuesta|Claude Code tardó.*se cortó|No se pudo lanzar Claude Code|SIG(?:KILL|TERM)|ECONNRESET|socket hang up)/i.test(error);
}
