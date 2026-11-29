# Plan de la tarjeta (29/11/2026)

Las indicaciones del dueño son un contrato del vídeo. `card-plan.ts` extrae órdenes numeradas con sus fases y comprobación mediante la pasarela existente, en un `runStep` cuya clave incluye vídeo, brief completo y cortes. Reescribir el desglose no repite esa llamada. Sin texto no hace falta una llamada. Se conserva en `video_analyses.result.cardPlan`, sin migración; la ficha de montaje lleva la misma instantánea. La adaptación cuenta solo en los tipos que la muestran en la tarjeta (adaptación de concepto y desde cero): una guardada y oculta tras cambiar a «Replicar» o «Solo gancho» no es una orden, como antes. Un desglose ya hecho sin plan (anterior a este cambio) no se da por caducado ni se repite si el texto no cambió: el montaje calcula su plan una vez (`currentCardPlan`, paso con clave) y lo guarda en ese desglose; nunca se rehace el desglose por eso.

El desglose recibe el plan completo. Imagen y clip reciben sus órdenes en los prompts persistidos, también los de cada toma; el camino normal vuelve a añadir sus órdenes al final de los sufijos genéricos. Montaje, audio y textos reciben sus órdenes en el contexto de edición y cambios de montaje. `bodySource` impide sustituir un cuerpo descrito/generado por el banco. Los N primeros/últimos planos se calculan con los cortes reales mediante `body-note-trims`/`bodyRangeFromPlan`, incluyendo las respuestas del dueño.

Después del montaje, voces y mezclas, `card-plan-check.ts` crea una hoja con muestras uniformes y el centro de cada plano detectado y comprueba todas las órdenes con visión y metadatos. Omitir, duplicar o inventar ids invalida el control. Una duda cuenta como incumplimiento. El resultado y su evidencia se conservan en los pasos y en las notas del montaje. No se guarda un montaje incumplidor. `card-plan-recovery.ts` devuelve la fase afectada al flujo existente: los rechazos cuentan como rondas pagadas, no hay excepción manual ni doblaje de Higgsfield. Los cambios de edición tienen como máximo las regeneraciones existentes. Al agotarlas o no poder corregir, una pregunta concreta en `autoStop` y el lote vuelve a Preguntas; la respuesta se incorpora al brief sin reiniciar los topes de generación.

La canción elegida nunca cae a audio original por no encontrarse. El worker vuelve a leerla al empezar y antes de guardar; si cambió, reencola la ficha actual. El montador da prioridad a su pista sobre la referencia en todos los tipos. Las pruebas Python ejercitan esa selección y renders reales.

## Plan bloqueado en el montaje (arreglo del 29/11/2026, lote 17, vídeos 143–145)

Causa: el montaje comparaba el plan de su ficha con el del desglose con `JSON.stringify`. La ficha vuelve de Postgres
(`jsonb` reordena las claves: `orders, version, bodySource`) y el del desglose sale de zod (`version, orders, bodySource`):
siempre «cambió». La reparación rechazaba imagen, clip y Topaz (contando ronda pagada), rehacía el desglose, regeneraba
todo y, en el segundo montaje, paraba con «Se agotaron las rondas de desglose sin cumplir…».

Arreglo:
- `sameCardPlan` compara el contenido, nunca el orden de claves.
- `card-plan-current.ts` (`currentCardPlan`) da el plan vigente, el mismo para la ficha (`buildSpec`) y para el montaje:
  el del desglose; si falta, calculado una vez y guardado; un desglose caducado por avatar, variante o modelo conserva
  su plan si el texto de la tarjeta no cambió. Solo un cambio real del texto (otro plan) o de la referencia repara.
- Las reparaciones por cambio de plan no cuentan como intentos del control final de órdenes.
- `releaseFalsePlanChangeStops` (cada minuto, en `advanceRunningBatches`): un vídeo parado por esa falsa pregunta cuyo
  plan no cambió vuelve solo (sin pregunta, sin desglose, sin gasto), sus rechazos falsos pasan a «Corrección
  automática» (no cuentan como ronda) y, si el lote confirmado no tiene otra pregunta de la tarjeta, vuelve a «Clips»
  para montar. Pruebas: `tests/card-plan.test.ts` y `tests/montaje.test.ts` («plan de la tarjeta en el montaje»).

## Integración y límites que debe revisar el coordinador

- El worktree usa `/private/tmp/wtnota-admin.git` como administración Git auxiliar porque el sandbox prohíbe escribir `.git/worktrees` del repositorio original. No hay commits ni push.
- Cambios mínimos en los archivos compartidos: `frame.ts` (órdenes finales de imagen) y `lote.ts` (pregunta de incumplimiento y respuesta). No se modifica `desde-cero.ts`, `autopilot.ts`, `tramos.ts` ni el formulario de lotes.
- Integrado con 7f49993 (gancho + cuerpo Seedance): las tomas de `generatedBody` llevan las órdenes del clip en su prompt guardado, la ficha de montaje lleva `cardPlan` y `bodySource: generated` solo bloquea la biblioteca cuando el desglose no trajo cuerpo generado. `bodySource: reference/library` nunca bloquea los cuerpos elegidos en la tarjeta.
- La visión sobre fotogramas muestreados no demuestra cada instante ni una acción entre muestras. Si no hay evidencia suficiente, se rechaza. Más de 96 muestras detiene la comprobación en vez de omitir planos.
- Vitest normal está bloqueado en el arranque de PostgreSQL por `listen EPERM 127.0.0.1`. Se ejecutan aparte las pruebas puras del plan y del control final. Las pruebas de base de datos y los mocks antiguos de desglose deben comprobarse con PostgreSQL al integrar (el desglose con notas ahora hace una llamada adicional del plan).

## Verificación de esta entrega

- `npx tsc --noEmit -p .`: correcto.
- `git diff --check`: correcto.
- `tests/card-plan.test.ts` y `tests/card-plan-check.test.ts`: 14/14 correctas con configuración temporal sin `globalSetup` (retirada al acabar).
- Vitest normal con las anteriores, `tests/montaje.test.ts` y `tests/body-note-trims.test.ts`: no arrancó por el bloqueo PostgreSQL indicado.
- `python3 -B -m unittest discover -s montador -p test_montar_auto.py`: 36 pruebas, 35 correctas y una omitida; incluye renders reales. Sin librosa/freetype-py/uharfbuzz usa los respaldos existentes; no se ha validado aquí su ajuste de beat ni ese dibujado nativo.
- La guardia universal de canción protege elección y archivo entregado al renderizador; la comprobación de hash/desfase del audio renderizado se aporta al control final cuando hay órdenes del plan. No se ha escuchado un resultado real del vídeo 125.
