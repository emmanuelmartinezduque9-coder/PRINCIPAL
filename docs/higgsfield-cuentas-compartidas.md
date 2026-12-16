# Cuentas de Higgsfield del dueño

## Sin tope de cuentas (Emmanuel, 16/12/2026)

Orden: «que se puedan agregar más cuentas de Higgsfield manualmente». Ya no hay dos huecos fijos: donde este documento
diga «hueco 1 o 2», ahora es cualquier número desde 1.

- Ajustes → «Cuentas de Higgsfield» → «Agregar cuenta» (`POST /api/higgsfield/conectar?cuenta=nueva`, solo el dueño).
- `sharedSlotsOf` da las que existen (conectadas o con personas asignadas); `nextSharedSlot` da un número nunca usado,
  contando trabajos ya enviados y conexiones a medias. Migración `0091_higgsfield_mas_cuentas`.
- Personas, la sonda y el cambio solo por saldo recorren todas.
- Higgsfield entra solo con la sesión abierta en el navegador. Si vuelve una cuenta ya agregada, no se guarda dos veces
  y se avisa (`higgsfield=repetida`). No se revoca, para no cortar la que ya estaba.
- Regla fija (16/12/2026): toda cuenta nueva trabaja con los mismos assets de producto, embalajes incluidos. No hay que
  copiarlos a mano: viven en la app y se suben a la cuenta en uso al preparar cada imagen o clip. Subir no gasta créditos.
- Materiales que recibe sola toda cuenta nueva: lista en `CLAUDE.md` («mismos assets en toda cuenta de Higgsfield»). Incluye
  el vídeo de referencia (también en copias), la imagen aprobada, los clips y la referencia de Wan ya limpia de rótulos.
- Un envío rechazado por saldo no para el lote si otra cuenta tiene créditos: el envío queda con un texto neutro, se cambia
  de cuenta y se repite solo. El aviso de saldo sale solo cuando ninguna cuenta tiene créditos.
- Al desconectar una cuenta sin personas asignadas, desaparece de la lista.

## Acceso y conexión

El dueño conserva su conexión personal. En Ajustes tiene además dos huecos fijos:
`higgsfield:compartida:1` y `higgsfield:compartida:2`. Cada hueco guarda una credencial
con el identificador del dueño. El cifrado sigue ligado a `userId:kind`.
No se guardan ni se piden las contraseñas de Higgsfield.

Conectar usa el permiso de Higgsfield que ya existía. El tipo de cuenta viaja dentro
del pendiente cifrado, junto al verificador. El estado solo se consume si vuelve la
misma persona. Para un hueco compartido, además debe seguir siendo dueño.
Los pendientes antiguos sin tipo se consideran conexiones personales.

Los métodos de permisos aceptan `{ userId, kind }`. Se mantiene el identificador
numérico como entrada compatible para las llamadas personales antiguas y sus pruebas.
El estado devuelto a la pantalla solo incluye correo, saldo, plan y errores. Nunca
incluye permisos, datos cifrados ni claves del cliente.

## Asignaciones

La migración `0084_higgsfield_compartidas` añade `higgsfield_assignments`:
`user_id` es la clave, `owner_id` es el titular y `slot` solo admite 1 o 2.
Las dos personas deben existir. Se conserva la fecha del último cambio.

Solo el dueño puede asignar. Personas muestra «Sin cuenta», «Cuenta 1 (correo)» y
«Cuenta 2 (correo)». Un hueco debe estar conectado y no pedir reconexión para poder
asignarlo. El dueño usa siempre su conexión personal.

`higgsfieldAccountFor(userId)` decide qué cuenta usar. Un colaborador asignado usa
el hueco del dueño. Sin asignación usa su conexión personal. La elección se aplica
en el adaptador, saldo, subidas, biblioteca, diagnóstico y sonda.
La sonda agrupa por cuenta y también revisa huecos sin personas asignadas.

Desconectar un hueco conserva sus asignaciones. La persona recibe
«El dueño desconectó tu cuenta de Higgsfield». No usa su cuenta personal como respaldo.
La tarjeta del colaborador muestra la cuenta asignada y su saldo, sin acciones de
conexión. Las rutas también impiden cambiar esa conexión.
Desactivar al colaborador solo borra sus credenciales propias; las del dueño siguen.

## Refresco y trabajos en curso

El cerrojo del proceso y el de PostgreSQL usan el titular y el tipo de cuenta.
Tras tomarlo se releen los permisos. Dos colaboradores de un mismo hueco comparten
el mismo cerrojo. Si uno ya renovó el acceso, el otro reutiliza el resultado.
Los huecos y la conexión personal tienen claves distintas.

Cambiar o quitar una asignación se rechaza con 409 si hay trabajos en `intent`,
`submitting`, `submitted` o `unknown`. También se espera si aún se están revisando
resultados tardíos. El mensaje es «Tiene vídeos generándose; espera a que terminen».
Elegir de nuevo la misma asignación no cambia nada.

El cambio bloquea la fila de la persona y borra sus subidas mediante `forgetUploads`
en la misma transacción. `ensureMedia` toma ese mismo bloqueo para que una subida
simultánea no deje un identificador de la cuenta anterior.
La reserva de generación también bloquea esa fila. Si cambió la cuenta mientras se
preparaba la petición, se rechaza antes de enviar.
Al reconectar un hueco con otro correo, o si no se conoce el correo anterior, se
olvidan las subidas de sus asignados. Al desconectarlo también se olvidan.

## Mac

Un colaborador siempre usa el Mac del dueño que lo invitó. Si no consta invitador,
se usa el único dueño activo. Su propio Mac nunca tiene preferencia. Si falta el
Mac del dueño, no se usa otro como respaldo. El dueño usa su propio Mac.
`macRequesters` aplica la misma resolución para recoger tareas.

## Archivos cambiados

- `drizzle/0084_higgsfield_compartidas.sql`, `drizzle/meta/_journal.json`, `src/db/schema.ts`.
- `src/connectors/higgsfield/account.ts`, `oauth.ts`, `adapter.ts`, `port.ts`.
- `src/server/higgsfield.ts`, `higgsfield-assignments.ts`, `mac-access.ts`, `people.ts`.
- `src/server/videos/generations.ts`, `library.ts`, `upload.ts`.
- `src/app/api/higgsfield/conectar/route.ts`, `desconectar/route.ts`, `compartidas/route.ts`.
- `src/app/api/personas/[id]/higgsfield/route.ts`.
- `src/components/settings/higgsfield-card.tsx`, `settings-view.tsx`.
- `src/components/people/people-view.tsx`.
- `tests/higgsfield-compartidas.test.ts`, `tests/agent.test.ts`.
- Este documento.

## Comprobaciones de esta sesión

`npx tsc --noEmit`: correcto, sin errores.

Se añadieron pruebas de resolución, estado ligado al dueño, aislamiento de huecos,
refresco simultáneo desde dos colaboradores, sonda, acceso solo del dueño, ausencia
de secretos y botones, desconexión sin respaldo, subidas olvidadas, rechazo 409 y
Mac del dueño aunque exista un Mac propio.

`npx vitest run`: bloqueado antes de cargar las pruebas. El entorno rechaza abrir
el puerto de PostgreSQL con `listen EPERM: operation not permitted 127.0.0.1`.
No se ha podido comprobar el resultado de las pruebas ni aplicar la migración en
la base de pruebas. Debe ejecutarse el mismo comando en un entorno que permita
arrancar el PostgreSQL embebido. No se ha conectado ninguna cuenta real ni gastado
créditos. No se ha hecho commit ni push.

## Cambio solo de cuenta al quedarse sin saldo (Emmanuel, 08/12/2026)

Orden: «cuando se acaben los créditos de una cuenta automáticamente use los de la otra».
Cuando Higgsfield rechaza un envío por saldo (`isCreditRejection`), `switchAccountForCredits`
(`src/server/videos/higgsfield-failover.ts`) mira el saldo de las demás cuentas conectadas del dueño
y pasa a quien envió a la que más créditos tenga (mínimo 50). El envío queda `not_sent` y el lote
lo vuelve a pedir con la cuenta nueva, sin pararse. Solo si ninguna tiene saldo sale la pregunta de saldo.

- El dueño puede pasar entre su cuenta personal y los dos huecos. Se guarda como una fila propia en
  `higgsfield_assignments` (él mismo como titular). Sin esa fila usa su cuenta personal.
- Un colaborador asignado a un hueco solo pasa al otro hueco, nunca a la cuenta personal del dueño.
  Un colaborador con su propia conexión no cambia.
- Si hay trabajos aún en Higgsfield, no se cambia todavía: se consultan con la cuenta con la que se
  enviaron. Se vuelve a intentar en el siguiente envío, sin parar el lote.
- Al cambiar se olvidan las subidas (`forgetUploads`): se vuelven a subir a la cuenta nueva.
- Pruebas: `tests/higgsfield-cambio-cuenta.test.ts`.

## Trabajos citados de otra cuenta (08/12/2026)

Un trabajo de Higgsfield solo se puede citar por su `job_id` desde la cuenta donde se generó. Tras pasar a otra
cuenta por saldo, los clips citaban la imagen aprobada de la cuenta anterior: «Medio de entrada no encontrado» (404).
Ahora cada generación guarda su cuenta (`generations.hf_account`, migración `0087_generaciones_cuenta`) y, al preparar
un envío, `portableRequest` (`src/server/videos/medios-cuenta.ts`) descarga lo citado de otra cuenta y lo sube a la
actual. Las generaciones antiguas del dueño sin ese dato cuentan como de su cuenta personal.
Pruebas: `tests/medios-otra-cuenta.test.ts`.
