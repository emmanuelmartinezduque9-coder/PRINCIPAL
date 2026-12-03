# Salida: lote sin precios previos — 03/12/2026

Rama `lote-sin-precios`. Sin cambiar de rama, sin commit y sin publicar.
Implementación de la orden expresa del dueño: ninguna cotización ni estimación de créditos debe retrasar imágenes, clips o Topaz.

## Resultado y archivos

- `src/server/videos/generations.ts`: `requestGeneration` guarda y encola directamente; no consulta saldo, no cotiza y no compara `expectedCredits`. El envío conserva permisos, instantánea, cerrojos, límites de rondas, reservas y reconciliación de resultados inciertos. Se elimina «El precio ha cambiado» y el cálculo de Topaz.
- `src/server/videos/lote.ts`: confirmación automática sin `quoteRows`, presupuesto ni estimaciones; las filas tardías y reincluidas siguen sin ampliar reservas. No hay pausas por superar lo autorizado. Las pausas antiguas de precio, presupuesto y saldo calculado se liberan en el seguimiento. «Continuar» no pide créditos adicionales.
- `src/server/videos/autopilot.ts`, `owner-redo.ts`, `desde-cero.ts`, `clip.ts`: petición directa para vídeo suelto, correcciones del dueño y tomas generadas. Se quita `estimateSeconds` de Topaz y el estimador del clip.
- `src/server/videos/batch-pause.ts`: el rehacer manual también respeta una pausa por saldo; no vuelve a intentar Topaz automáticamente mientras falta saldo.
- `src/app/api/videos/[videoId]/{imagen,clip}/generar/route.ts` y `src/app/api/lotes/[id]/confirmar/route.ts`: aceptan la petición sin precio que confirmar ni cuerpo obligatorio.
- `src/components/batches/{batch-board,batch-questions,auto-send}.tsx`: desaparecen el panel de presupuesto, la consulta de cotización, la confirmación de generación y el importe adicional de «Continuar». El tablero conserva únicamente créditos realmente gastados.
- `src/server/videos/plan-produccion.ts` y `src/components/comprobacion/comprobacion-view.tsx`: el plan conserva tramos, modelos y tomas; no cotiza ni pinta precios previstos.
- `src/connectors/higgsfield/{port,adapter,fake}.ts`: el contrato admite el cargo real posterior al envío, en trabajos e historial. El adaptador lee cargos comunicados por Higgsfield; el simulado cobra al enviar y puede rechazar por falta de créditos.
- `src/db/schema.ts`: solo se amplía el tipo del JSON de candidatos con un cargo real opcional. Sin cambio físico ni migración de base de datos.
- `CLAUDE.md` y `docs/lote-pausas-y-preguntas.md`: documentada la orden nueva que sustituye el presupuesto previo.

## Saldo y gasto real

Si Higgsfield rechaza el envío por falta de créditos, la generación queda `not_sent` y el lote queda pausado, o el vídeo suelto guarda su pregunta. El texto único es «No tienes créditos suficientes en Higgsfield. ¿Puedes recargar y pulsar “Seguir”?». No se cotiza, consulta saldo ni reintenta por ese motivo. Al continuar se permite un nuevo envío.

`credits_spent` recibe el cargo real comunicado tras el envío o al consultar trabajos/historial, también en la reconciliación y adopción manual. Se mantienen los reembolsos de bloqueos y las sumas existentes por usuario/producto basadas en `credits_spent`. No se convierte la antigua cotización en supuesto gasto real.

## Pruebas cambiadas y motivo

- `tests/lote-automatico.test.ts`: confirma y pide imágenes con cotizaciones y saldo sustituidos por funciones que fallarían si se llamaran; presupuesto histórico cero no frena; rechazo real de saldo produce una pregunta, un intento y ninguna insistencia hasta recargar. Ajustadas las expectativas de presupuestos, previsiones y reinclusiones.
- `tests/flujo-automatico.test.ts`: vídeo suelto se detiene solo tras el rechazo del envío y continúa tras recargar; el lote no reserva saldo para todos los pasos futuros. Imágenes, clips y Topaz conservan el flujo y se comprueba ausencia de cotizaciones.
- `tests/generations.test.ts`: sustituida la autorización de precios por envío directo y cargo posterior; `expectedCredits` antiguo se ignora. Las pruebas de concurrencia alteran el vídeo durante la construcción de la petición, sin usar una cotización como punto de sincronización. Ajustadas conexión, saldo lento, saldo insuficiente y rehacer manual. Los datos de historial y respuestas tardías aportan cargos reales simulados; una prueba adicional asegura que la ausencia de cargo no usa una cotización histórica como gasto.
- `tests/video-frame.test.ts`, `tests/video-clip.test.ts`: rutas sin precio obligatorio, validación antigua sin precio y saldo rechazado por el proveedor al enviar. Se conserva la prueba de instantánea trasladando la carrera al constructor.
- `tests/higgsfield-adapter.test.ts`: lectura de cargo real en respuesta, trabajo e historial; importe ausente o inválido no se inventa.

## Comprobaciones ejecutadas

- `npx tsc --noEmit`: correcto, salida 0.
- `npx eslint`: salida 0, sin errores. Nueve avisos en archivos ajenos al cambio: `src/lib/api.ts`, `body-classifier.ts`, `canciones.ts`, `frame-cast.ts`, y pruebas de avatares, clasificador, canciones y plan de tarjeta.
- `git diff --check`: correcto.
- Vitest con PostgreSQL: no ejecutado, según la instrucción del dueño; pendiente de su ejecución. Tampoco se ejecutaron los casos aprobados ni una generación real.

## Compatibilidad y límites

- Las funciones/rutas antiguas de presupuesto se conservan como compatibilidad: no llaman a cotizaciones ni consultan saldo; devuelven ceros neutros. El flujo automático y la UI ya no las usan. `expectedCredits` puede seguir llegando de clientes antiguos, pero no decide nada.
- Las columnas históricas `quoted_credits`, `budget_credits` y `estimates` se conservan para no migrar ni borrar históricos. Las nuevas generaciones guardan `quoted_credits = 0`; la confirmación nueva limpia presupuesto y estimaciones.
- Si Higgsfield no comunica el cargo real en ninguna respuesta disponible, `credits_spent` queda desconocido (`null`), sin estimarlo. Las sumas existentes solo pueden incluir los cargos conocidos; esto no demuestra gasto cero. No se han contrastado los campos de cargo con un envío real en esta sesión.
- Una pausa evita nuevos envíos al observarla. Las llamadas que ya estaban en vuelo cuando llega el rechazo no se pueden cancelar; sus trabajos y cargos se siguen registrando.
- No se han modificado las reglas de rondas, la aprobación visual, las referencias obligatorias ni el número de imágenes por intento.

## Corrección de los fallos de la batería del dueño

Leídos completos `../fails-wt-precios.txt` y `../vitest-wt-precios.log`: cuatro fallos en tres archivos; 145 archivos pasaron. Sin cambiar de rama ni crear commits.

- **Reparto duplicado (lote 39): regresión corregida en código.** Al quitar la cotización se había eliminado también la reparación del reparto que ejecutaba el constructor de imagen antes de pasar a imágenes. `autoConfirmBatch` vuelve a ejecutar `ensureAutomaticCast`, sin precios, saldo ni subidas. Mantiene el tratamiento existente de errores: la persona pendiente queda como pregunta y los otros vídeos pueden seguir. La prueba original de `tests/lote-automatico.test.ts` queda intacta, con todas sus comprobaciones de Pinterest, continuidad y ausencia de generación del vídeo pendiente.
- **Trabajos de otra generación: expectativa anterior actualizada.** Se conserva exactamente la exclusión de `j2` y el estado enviado con solo `j1`. El puerto simulado de respuesta tardía comunica un cargo real total de 4. La orden nueva exige guardar ese cargo comunicado, sin sustituirlo por una estimación proporcional de 2 basada en los trabajos adoptados. Solo se cambia el importe esperado de ese caso; la prueba de reconciliación parcial sigue esperando 2 cuando solo existe ese cargo en el historial.
- **Saldo insuficiente del clip: expectativa anterior actualizada.** Ahora se comprueba un único intento de `submitVideo` y ninguna consulta de saldo/cotización. Es el proveedor quien rechaza el envío. Se conservan las comprobaciones originales de `not_sent`, texto `NO_CREDITS`, una sola generación e imagen aprobada intacta.
- **Ruta del clip: expectativa anterior actualizada.** El cuerpo vacío debe devolver 202 según la orden expresa de quitar la confirmación de precio. Se mantienen permisos, presupuesto neutro de compatibilidad, petición construida, aprobación inexistente y rechazo sin resultado.

### Verificación de esta corrección

- `npx tsc --noEmit`: salida 0.
- `npx eslint`: salida 0; cero errores y los nueve avisos previos en archivos ajenos a esta corrección.
- `git diff --check`: correcto.
- Intentado `npx vitest run tests/generations.test.ts tests/lote-automatico.test.ts tests/video-clip.test.ts tests/migration-avatar-mode.test.ts`. El setup global no puede abrir el puerto de PostgreSQL en este sandbox: `listen EPERM: operation not permitted 127.0.0.1`. No se ejecutó ningún caso; queda pendiente verificar los cambios con PostgreSQL fuera de esta restricción. Log del intento: `/tmp/precios-fix-tests.log`.
- `tests/migration-avatar-mode.test.ts`: no figura entre los fallos del log completo entregado (solo fallan los cuatro casos enumerados). No hay timeout de hook en ese log. Revisado el archivo y la configuración de 60 s; esta rama no modifica la prueba, las migraciones ni su setup. El intento de repetirla queda bloqueado por el mismo EPERM. Se deja intacta; no se amplía el timeout ni se atribuye un fallo intermitente sin evidencia.
