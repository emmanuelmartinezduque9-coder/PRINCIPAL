/** ¿Higgsfield rechazó el envío por falta de créditos? */
export const isCreditRejection = (reason: string) => /insufficient (credits|balance)|not enough credits|out of credits|no tienes créditos suficientes|saldo insuficiente|sin (saldo|créditos)|request failed \(402\)/i.test(reason);

/**
 * Rechazo por saldo mientras se busca otra cuenta con créditos. No es una pregunta ni para nada: el lote (o el vídeo
 * suelto) lo vuelve a pedir solo. Caso real: lote 149 (16/12/2026), que pasó a la cuenta nueva con 3318 créditos y aun
 * así se paró, porque el envío rechazado se quedaba con el texto de `NO_CREDITS`.
 */
export const LOOKING_FOR_CREDITS = "Esta cuenta de Higgsfield se ha quedado sin créditos; se sigue con otra que tenga.";
export const ACCOUNT_SWITCHED = "Se pasó a otra cuenta de Higgsfield con saldo; se vuelve a pedir con ella.";

/** Un envío que no salió solo por saldo: se repite con otra cuenta y no cuenta como intento fallido. */
export const waitedForCredits = (g: { status: string; error: string | null }) =>
  g.status === "not_sent" && (g.error === LOOKING_FOR_CREDITS || g.error === ACCOUNT_SWITCHED);
