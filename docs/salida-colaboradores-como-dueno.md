# Colaboradores con el Mac del dueño

Rama `colaboradores-como-dueno`, sin commit ni cambio de rama.

## Cambios

- `src/server/mac-access.ts`: resuelve el Mac ejecutor sin cambiar la autoría. Prioridad al Mac propio con ficha vigente; si no existe, al del dueño que invitó a la persona. Las cuentas antiguas sin invitador usan el único dueño activo de esta instalación. Si hay varios y no se puede deducir, no se elige uno arbitrariamente. Una cuenta desactivada no recibe ejecución.
- `src/server/agent.ts` y `src/app/api/ajustes/agente/route.ts`: disponibilidad compartida, reclamación de las tareas de esos solicitantes y caducidad que reconoce los latidos del Mac compartido. Autenticación de fichas vigentes de usuarios activos, también para un Mac propio de colaborador ya provisionado. La gestión de fichas sigue en Ajustes del dueño.
- `src/server/claude-mac.ts`: misma resolución para Claude/Codex, espera y detección de Mac ocupado. Se conserva `agent_tasks.createdBy`; la pasarela existente registra el gasto del solicitante con `detail.via = mac`, coste 0 $. Modos, motores y límite del plan siguen siendo los existentes.
- `src/server/link-profiles.ts`, `link-media.ts`, `url-download.ts` y `videos/estilo-competencia.ts`: las peticiones con solicitante usan su Mac disponible y conservan su autoría; se reutilizan las tareas y cachés públicas existentes. Sin cola, tabla ni ejecutor nuevos.
- UI: `use-mac.ts`, `new-batch.tsx`, `step-reference.tsx`, `batch-board.tsx` y etiqueta del alta en `intake-panel.tsx`. Los textos de investigación (`product-research.ts`, `focus-panel.tsx` y su prueba) también dejan de atribuir el Mac compartido a quien mira. Pegar enlaces también aparece para colaboradores cuando el Mac compartido está conectado; mensajes neutros.
- `src/db/schema.ts`, `drizzle/0077_youtube_profiles.sql` y metadatos: amplían las restricciones de redes del índice social existente para permitir competencia YouTube, sin nuevas tablas. Se aplica por el migrador habitual.
- Alta rápida, recursos y tiempos: `src/server/product-intake.ts`; detalle en `salida-alta-producto.md`.
- Perfiles YouTube y lectura rápida de Instagram: `agente-mac/lib.mjs`, `agente-mac/perfil.mjs`, protocolo de perfil existente; detalle en `salida-youtube.md`.

## Aislamiento y compatibilidad

El Mac recibe tareas para ejecutar, no una sesión web de los demás. No se modifican permisos de productos, asignaciones ni lotes. Las pruebas verifican que la colaboradora no ve los productos/vídeos del dueño, aunque el Mac de este ejecute su enlace. Las entregas siguen exigiendo agente reservado y uploadId. Los perfiles y medios públicos conservan sus cachés existentes por URL; no se han convertido en datos privados de cada usuario.

La aplicación no tiene tabla de organizaciones: se aprovechan las invitaciones usadas (`invites.invitedBy`) y el caso de instalación con dueño único. No se añade multitenencia nueva. Un Mac propio desconectado mantiene su preferencia hasta revocar su ficha; la sustitución por el del dueño aplica cuando no hay Mac propio vigente.

## Validación

- `npx tsc --noEmit`: correcto, incluido el conjunto final con YouTube.
- `npx eslint`: correcto, 0 errores; 9 advertencias preexistentes en archivos ajenos al cambio.
- Pruebas Vitest preparadas: `tests/agent.test.ts`, `tests/claude-mac.test.ts`, `tests/mac-links-ui.test.ts`, `tests/product-intake.test.ts`, `tests/agente-mac.test.ts`, `tests/cerebro.test.ts`; ajuste de texto en `tests/product-research.test.ts`. No se ejecuta Vitest: Emmanuel lo ejecutará con PostgreSQL, según pidió.

## Límites y despliegue

No se ha desplegado ni probado con cuentas/recursos reales en producción. Los tiempos reales indicados (4 min, 34 min, 1 h, 6 h 43 min) proceden del encargo: no se atribuyen a fases concretas sin registros. Hay instrumentación nueva para medirlas; no se promete un tiempo fijo de Higgsfield o Claude.

Los cambios de enrutado y UI llegan con la aplicación; para YouTube y omitir el enriquecimiento lento de Instagram hay que actualizar los archivos del agente del Mac. Un agente anterior puede seguir leyendo perfiles con su comportamiento anterior. No se ha reinstalado ni tocado el Mac durante este trabajo.


## Corrección del 03/12/2026: exclusivamente local

Orden expresa del dueño aplicada: la automatización de Claude/Codex se ejecuta exclusivamente en el Mac. No se ha cambiado de rama ni creado un commit; se conserva y completa el cambio previo de Emmanuel en `claude-mac.ts`.

- `MacMode` y `MacRoute.mode` quedan restringidos a `solo_mac`. Los valores antiguos guardados no alteran el modo y Ajustes rechaza seleccionar API o Mac primero. La tarjeta muestra «Solo Mac» informativo y conserva los motores locales por paso.
- `getGateway()` construye siempre el puente Mac. La pasarela no crea ningún cliente Anthropic ni lee su clave para ejecutar en producción. Con puente Mac, una ruta nula también equivale a apagado: nunca abre una vía alternativa a la API. Solo las pruebas sin Mac pueden inyectar un cliente de API.
- `apagado` y `limite` producen `LlmCapReachedError`, que la cola existente convierte en pausa reanudable sin consumir intentos. `fallo`, `grande` y salida inválida tras probar los motores locales producen error de paso reintentable. No se añade otra cola.
- Los mensajes de espera y el aviso de sesión hablan del Mac del dueño, sin saldo de API ni llamadas futuras por API.
- Se centralizan en `products.ts` los dos accesos restantes a productos encontrados en `videos/estilo-competencia.ts` y `videos/cerebro/ingesta.ts`. `mac-access.ts` ya no tenía accesos directos en este árbol. Se mantiene la resolución compartida y la autoría existente.
- El textarea habilitado ya no incluye una clase CSS con `disabled` en su HTML. Conserva el atributo real únicamente cuando corresponde por desconexión o bloqueo; `tests/mac-links-ui.test.ts` se conserva intacta.
- Pruebas actualizadas: límites, fallo/tamaño, apagado durante la ejecución y salida inválida ya no esperan respaldo por API. Se añaden casos donde dueño y colaboradora quedan en pausa con Mac apagado o sin registrar y el cliente de API recibe cero llamadas. Las pruebas del transporte Anthropic lo inyectan sin Mac, incluido el servidor HTTP local de `llm-gateway-wire.test.ts`.

Validación de esta corrección: `npx tsc --noEmit` y eslint de los archivos modificados correctos. `git diff --check` correcto. Se intentó Vitest dirigido a límites, UI, Mac, pasarela y transporte; el entorno impide abrir el puerto local (`listen EPERM: operation not permitted 127.0.0.1`) antes de ejecutar las pruebas. No se atribuye un resultado aprobado a Vitest; queda pendiente ejecutarlo en el entorno de Emmanuel junto con la batería completa.
