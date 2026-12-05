# Paradas del flujo de vídeos — orden del dueño, 05/12/2026

Implementación de CLAUDE.md, reglas 1, 2, 5 y 6. No añade motivos ni cambia las rondas,
la aprobación de imágenes, las correcciones del dueño o las referencias obligatorias.
Sustituye las descripciones históricas de exclusiones automáticas en
`lote-pausas-y-preguntas.md` y de preguntas por comprobaciones internas en
`comprobaciones-internas-sin-saltar.md`.

`src/server/videos/paradas.ts` es la puerta de escritura: `stopPatch` exige un tipo cerrado y
texto; `releaseStopPatch` limpia una parada; `completedRedoPatch` solo permite cerrar una petición
con una generación posterior terminada y fuera de la espera de resultados tardíos. El cierre usa
además comparación con la petición pendiente leída para no borrar otra petición concurrente.
La columna existente `auto_stop` contiene `parada:` y JSON `{type,text}`; no necesita migración.

## Lista cerrada

| Tipo | Motivo permitido |
| --- | --- |
| `avatar` | Avatar obligatorio sin elegir. |
| `variante` | Variante que debe elegir el dueño. |
| `cancion` | Canción que debe elegir el dueño. |
| `articulo` | Falta la foto del artículo. |
| `saldo` | El proveedor rechaza el envío por falta de saldo; nunca un cálculo previo. |
| `conexion` | Higgsfield sin conectar o autenticación caducada. Un 503 de transporte se reintenta. |
| `fallo_con_coste` | Falló una generación y repetirla requiere otro intento de pago; incluye el error y la pregunta. |
| `salto_dueno` | «Saltar este vídeo» pulsado expresamente por el dueño. Único tipo que escribe `autoSkipped: true`. |

Las paradas persistidas se convierten mediante `stopQuestion` en `cumplimiento`, que pasa tanto
`isOwnerQuestion` como `pendsOnOwner`/`shownQuestion`. Se consultan y cuentan también con el lote
pausado; responder «Continuar» libera la parada y reanuda la pausa de saldo/conexión si existe.
En un fallo con coste, esa respuesta expresa pide el siguiente intento con los permisos del dueño.
«Volver a incluir» también libera la parada tipada del salto manual.
El salto manual sigue apareciendo como vídeo apartado en el tablero; no es una pregunta pendiente.
Las elecciones obligatorias que ya construye `askRow` conservan sus opciones y su funcionamiento.

## Decisiones de los sitios originales

Numeración y líneas del árbol anterior al cambio. El comando del encargo encuentra **28 coincidencias**
en ese árbol: una es la declaración `schema.ts:744`. La tabla recoge los otros **27 sitios**;
uno es una lectura (`select`), no una escritura. «Liberar» no es un motivo nuevo de parada.

| N.º | Sitio original | Clasificación y decisión |
| --- | --- | --- |
| 1 | `analysis.ts:1348` | B: conflicto de modelo/audio. Sin parada; desglose fallido y reparación con el error como corrección. Desde cero siempre Seedance; modelo literal de la tarjeta sobre selector guardado. |
| 2 | `analysis.ts:1537` | Liberar al guardar cambios: `releaseStopPatch`. |
| 3 | `autopilot.ts:97` | A solo para fallo de generación con coste o saldo real. Errores previos al envío pasan a recuperación/espera; conexión lleva tipo propio. |
| 4 | `autopilot.ts:314` | Liberar al continuar: `releaseStopPatch`. |
| 5 | `autopilot.ts:329` | Liberar al responder mediante cambios: `releaseStopPatch`. |
| 6 | `card-plan-recovery.ts:28` | B para errores del plan/espera: rehacer desglose y liberar montaje. A únicamente al agotar rondas pagadas: `fallo_con_coste` con texto. |
| 7 | `card-plan-recovery.ts:63` | Liberar al devolver la fase al flujo automático. |
| 8 | `card-plan-recovery.ts:102` | Liberar una falsa detección de cambio de plan. |
| 9 | `generations.ts:558` | A: saldo rechazado al enviar, `saldo`; también se escribe el motivo tipado cuando pertenece a lote. |
| 10 | `importar-imagen.ts:182` | B: reincorporación de imagen bloqueada; liberar, sin nueva exclusión. |
| 11 | `lote.ts:742` | A: botón explícito «Saltar este vídeo», `salto_dueno`. |
| 12 | `lote.ts:753` | Liberar al contestar. |
| 13 | `lote.ts:946` | A: salto explícito al responder una pausa, `salto_dueno`. |
| 14 | `lote.ts:1183` | B: liberar comprobación interna antigua y rehacer desglose. |
| 15 | `lote.ts:1187` | B: eliminada la parada de comprobación interna. `redoPrompt` conserva corrección y espera entre intentos. |
| 16 | `lote.ts:1282` | Eliminada la exclusión automática. B para fallos de desglose/prompt/transporte; A solo si se agotaron los intentos pagados de generación, con pregunta visible. |
| 17 | `lote.ts:1467` | B: liberar cualquier motivo antiguo sin tipo permitido y solicitar reparación del desglose. |
| 18 | `lote.ts:1685` | Lectura para recuperar exclusiones antiguas; no puede parar ni borrar correcciones. |
| 19 | `lote.ts:1694` | B: reincorporar exclusiones automáticas antiguas. Conservar salto manual antiguo sin motivo y salto nuevo tipado. |
| 20 | `owner-redo.ts:36` | Inicio de corrección de escena: liberar parada, conservar intención y texto. |
| 21 | `owner-redo.ts:69` | Inicio de corrección de imagen/clip: liberar parada, conservar intención y texto. |
| 22 | `owner-redo.ts:99` | Cierre únicamente tras generación fallida terminal. Bloqueo: reescribir; no enviada: reintentar tras espera; saldo/resultados tardíos: esperar. Fallo pagado: pregunta visible. |
| 23 | `owner-redo.ts:104` | Cierre tras imagen nueva terminada: `completedRedoPatch` y comparación de petición pendiente. |
| 24 | `owner-redo.ts:121` | Cierre tras clip terminado y montaje terminal, conservando intentos de Topaz. |
| 25 | `owner-redo.ts:137` | B: eliminado cierre por excepción. Desglose faltante/desfasado o plan inválido se rehacen; transporte espera; conexión pregunta sin borrar `ownerRedo`. |
| 26 | `videos.ts:455` | Liberar al cambiar la tarjeta; no cierra la corrección pendiente. |
| 27 | `vigilante.ts:103` | B: cualquier `autoStop` no tipado permitido se libera y vuelve al remedio automático; el motivo interno se incorpora al desglose cuando corresponde. |

También las pausas del lote de `pauseBatch` y `stopForCredits` pasan por `batchStopPatch`.
Un bloqueo de Higgsfield no consume el límite de rondas: se sanea ese intento sin marcas ni
personajes. Se conserva la recuperación existente que puede rehacer la imagen si el bloqueo viene
de ella; si vuelve a bloquearse, se vuelve a reescribir sin apartar el vídeo. No se aplica esta
reescritura a intentos que Higgsfield no haya bloqueado.

## Verificación

`tests/paradas.test.ts` recorre `src` con `fs` y analiza las propiedades escritas: prohíbe
`autoSkipped: true`, escrituras de `autoStop` y `ownerRedo: null` fuera de la puerta. Distingue la
declaración del esquema y las lecturas. Los botones también usan la puerta, sin excepciones de archivo.
Comprueba la lista, el tipo visible de pregunta, las decisiones de recuperación, los modelos y el
cierre exclusivamente terminal. `tests/paradas-recuperacion.test.ts` ejecuta `advanceOwnerRedo`
con dobles: desglose faltante/desfasado/en marcha, transporte, bloqueo, conexión y finalización.

La ejecución normal de las suites solicitadas queda bloqueada por PostgreSQL embebido:
`listen EPERM: operation not permitted 127.0.0.1`. Las pruebas sin base de datos se ejecutan con
una configuración temporal fuera del repositorio, eliminada al terminar. No se llama a proveedores
pagados. Queda pendiente la integración con PostgreSQL y pasar un vídeo real por la aplicación y
revisarlo fotograma a fotograma, como exige CLAUDE.md.

Resultado de esta revisión: `npx tsc --noEmit -p .` limpio y `git diff --check` limpio.
Sin PostgreSQL: **109 pruebas pasadas en 8 archivos** (`paradas`, `paradas-recuperacion`,
`boundaries`, `cero-siempre-seedance`, `comprobaciones-internas`, `desde-cero`,
`desde-cero-escenas`, `desde-cero-ventanas`). La ejecución normal que incluía
`flujo-automatico`, `lote-automatico` y `generations` no llegó a ejecutar pruebas por el EPERM
indicado; no se consideran verificadas esas suites de integración.

## Montaje con un cambio en parte no aplicable (05/12/2026)

Lote 45 vídeo 26 y HaarZauber 48: el cambio pedido en «Edición» tenía una parte que el montaje no sabe aplicar (estilo
de los rótulos, texto de una frase doblada) y el montaje entero fallaba. Ahora se monta con lo aplicable y lo que no se
pudo queda en las notas del montaje (`montaje-nube.ts`).

## Cambio que pide mover cortes (05/12/2026, HaarZauber 48)

Pedir en «Edición» mover o quitar un corte hacía fallar el montaje entero («requiere modificar los cortes»). Ahora se
monta con el resto del cambio y lo de los cortes queda anotado como no aplicado (`applyEditChange`). Al pedirlo desde la
web se sigue avisando en el momento.

## Palabras vetadas: se cambian solas (05/12/2026, ReifenGlanz 22 y PlusterMaler 12)

Las plantillas de la biblioteca de conceptos traen literalmente «golden hour» o «shallow depth of field». El texto del
clip no pasaba la comprobación, el desglose se rehacía con la corrección y la plantilla las volvía a traer: 40 desgloses
en un día sin generar nada. Ahora `withoutBlacklist` (`prompt-check.ts`) cambia cada palabra vetada por un equivalente
permitido antes de comprobar y enviar, en la imagen y en el clip.
