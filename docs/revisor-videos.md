# Revisor de vídeos terminados (04/12/2026)

Encargo del dueño: revisar cada montaje contra su tarjeta y reparar defectos concretos sin otra ronda de preguntas. Implementación en `src/server/videos/revisor.ts`; cola `video.revisar`, registrada al importar `video-jobs.ts`.

## Entrada y estados

La transacción que guarda un montaje exitoso (`saveEdit`, llamada desde `runEdit`) deja `videos.review.status = pendiente`, ligado a ese `edit_run`. Después se encola la revisión. Si se cae el proceso entre ambas operaciones, el vigilante recupera la fila. Aplica a vídeos sueltos y de lote, sin migrar retrospectivamente todos los montajes antiguos.

La migración **0081_video_review** añade `videos.review` y `video_review_findings`. El JSON guarda `status`, `checkedEditRunId`, `issues`, `repairs`, `at`, contadores por ruta (`attempts`), una acción de reparación reservada y notas. Los contadores sobreviven a los siguientes montajes del vídeo. La aprobación humana para publicaciones (`editReview`) sigue siendo otro dato.

El tablero y la ficha muestran «Revisando…», «Revisado ✓» o «No cumple: motivo». La ficha y el tablero se actualizan mientras dura la revisión. El MP4 se puede ver y descargar incluso si no cumple. El lote no cierra su montaje mientras hay revisiones o reparaciones pendientes; un veredicto negativo es terminal y no oculta el vídeo. Los contadores de montajes conformes cuentan únicamente revisados positivos; los históricos sin revisión conservan su comportamiento.

## Evidencia

Se descarga **el MP4 del edit_run exacto**, desde el almacén o en flujo desde Postgres, a una carpeta temporal que se elimina al acabar:

- Duración medida con `probeVideo`/ffprobe, comparada con suma de segmentos/tomas del plan para desde cero y adaptación; en réplica, `segment_duration_ms` limitado por `replicarHastaS`. Umbral estricto: diferencia superior a `max(0,6 s, 6 %)`. Si falta duración verificable, hay un fallo explícito.
- `detectCuts` sobre ese mismo MP4; en desde cero faltan tomas cuando cortes + 1 es menor que tomas previstas − 1.
- `montador/revisar.py` reutiliza `tiene_audio`, `leer`, `rms_db`, `whisper` y `frases` de `doblar.py`. Pista ausente o RMS inferior a −55 dBFS falla. Whisper se ejecuta sobre la mezcla final y entrega texto, tiempos, idioma por frase, probabilidad y `no_habla`.
- Si hay doblaje o diálogo obligatorio, se exige habla (`no_habla ≤ 0,4`) en el idioma del producto; habla extranjera de confianza ≥ 0,7 falla. Los intervalos obligatorios delimitan la comprobación positiva. La letra conocida de la canción elegida se excluye de la evidencia hablada. Se aprovecha la clasificación habla/canto guardada por el doblaje y la nota explícita del montador para documentar «no aplica» si la referencia carece de diálogo. Una referencia sin clasificación no se supone silenciosa.
- Frases iguales de tres o más palabras, normalizadas, solapadas o con inicios separados hasta 1,5 s: posible voz duplicada/eco. No se comparan copias de pistas separadas, que darían falsos duplicados.

Una única llamada visual por montaje, `tier: medium`, pasa por **el gateway del Mac** dentro de `runStep`. Lleva hojas de 24 fotogramas (uno por segundo, tiempo rotulado), transcripción, tarjeta y adaptación, respuestas, indicaciones del producto en el lote, plan, resultados de las medidas y fotos reales de artículo/caja. Las fotos de la variante elegida tienen prioridad. No se consulta directamente ninguna API de Claude.

La respuesta se valida con Zod: `cumple` y `fallos[{tipo, detalle, segundo, repararEn, correccion}]`. El prompt exige hechos verificables contra el encargo, sin gustos ni requisitos inventados. Las medidas fallidas no se pueden convertir en conformidad mediante la visión; esta puede señalar que la causa requiere reparar el clip o el desglose. Un veredicto negativo vacío se convierte en un fallo explícito sin generación automática.

## Reparaciones y recuperación

Un cerrojo PostgreSQL por vídeo evita revisiones simultáneas. El veredicto, sus hallazgos y la reserva del siguiente intento se guardan antes de actuar. Una acción reservada se recupera sin volver a llamar a visión ni incrementar el contador. Trabajos de montajes sustituidos no cambian el vídeo actual.

| Ruta | Tope por vídeo | Acción |
| --- | ---: | --- |
| montaje | 2 | Guarda la corrección en `editOverride.pendiente` y encola otro montaje. No genera en Higgsfield. |
| clip | 1 | Rechaza el clip con motivo del sistema y reserva una generación nueva. En desde cero se localiza la toma por el segundo del fallo; nunca se genera otra imagen. Al guardarse el clip nuevo, se intenta su Topaz una vez y se remonta (si la subida falla, se usa el nuevo clip original). |
| desglose | 1 | Añade una respuesta `sys:revisor:<run>` con `inBrief: true`, rehace el desglose y remonta conservando la imagen aprobada. |
| imagen | 0 | `no_cumple`; nunca se altera una imagen aprobada. |

La generación del clip verifica de nuevo la reserva bajo el cerrojo habitual de generaciones; una repetición encuentra el mismo intento. El montaje también comprueba el run de origen bajo su cerrojo. Un rechazo del dueño, una petición manual en curso o una ruta agotada impiden una reparación a escondidas. El flujo ordinario no compite con las reparaciones reservadas ni añade intentos a vídeos con veredicto negativo. El doblaje sigue en ElevenLabs; el revisor nunca llama al doblaje de Higgsfield.

El vigilante considera la fecha de revisión como avance, deja trabajar al revisor y recupera pendientes de más de veinte minutos, también en vídeos sueltos y lotes cerrados. Reconcilia clips/desgloses acabados cuyo aviso se perdió y montajes de reparación fallidos. Tras agotar tres intentos técnicos de un paso de revisión/reparación, deja `no_cumple` con motivo; no certifica un vídeo sin evidencia.

Cada fallo queda en `video_review_findings`, ligado al vídeo y montaje. Solo un montaje posterior conforme marca como reparados los hallazgos previos. `reviewSummaryForBatch(batchId)` devuelve hallazgos, total, reparados y recuento por tipo.

## Verificación y límites

`tests/revisor.test.ts` incluye funciones puras de medidas, letra de canción, idioma, eco y topes; y pruebas con PostgreSQL para la transición done → pendiente → ok, reparación → nuevo montaje → ok, límites agotados, imagen no regenerable, montaje sustituido y recuperación tras veinte minutos. Las integraciones simulan ffmpeg/Whisper, visión y el servicio de reparación; no equivalen a un render real ni a gasto real en Higgsfield.

En este entorno PostgreSQL embebido no puede abrir su puerto (`listen EPERM 127.0.0.1`). Las pruebas puras se ejecutan con una configuración temporal sin el arranque global de PostgreSQL. Se verifica también la generación real de una hoja rotulada con ffmpeg sobre vídeo sintético. No se ha ejecutado un vídeo real por Whisper, el gateway del Mac y la reparación de extremo a extremo: esa validación audiovisual sigue pendiente, al igual que aplicar la migración en una base de pruebas accesible.

Whisper no es una prueba perfecta de voces simultáneas: puede fusionarlas en una sola frase. Las repeticiones muy próximas pueden ser intencionales y la letra desconocida puede confundirse con habla. Los cortes tampoco identifican por sí solos todas las tomas semánticas. El informe conserva medidas y transcripción para que estas limitaciones sean auditables; no se afirma que sustituyan una escucha o validación audiovisual real.

## Réplicas con gancho y cierre Seedance (caso 329, 09/12/2026)

Un fallo localizado en la imagen aprobada no bloquea las reparaciones de clip ejecutables:
la imagen permanece intacta y sus hallazgos siguen pendientes. La réplica dirige los fallos
por segundo a `clip:2` (gancho independiente), `clip` (cuerpo) o `clip:1` (cierre), y envía únicamente
las correcciones del clip escogido. `review.clipAttempts` reserva una ronda por generación;
el contador histórico `attempts.clip` se respeta cuando no existe ese mapa. Así reparar el
gancho no consume la ronda del cierre ni mezcla sus instrucciones.

El stepper de la ficha usa el veredicto para su etiqueta y marca de completado: `no_cumple`
muestra el motivo, `reparando` muestra «Revisando y corrigiendo» y ninguno lleva el indicador
verde de «Vídeo listo». No añade avisos ni confirmaciones al flujo.

## La música que eligió el dueño no la toca el revisor (16/12/2026, vídeo 517)

- Caso: el revisor tomó la letra del audio original por habla en inglés y la reparación automática puso «Can Can».
- Una corrección automática (`automaticReview`) nunca cambia la canción ni el audio elegido (`applyEditChange`, `automatic`),
  ni cuenta como que el dueño pidió dónde va el CTA.
- Con el audio original tal cual (sin canción, traducción ni diálogo pedido), los fallos de audio o idioma que ve la visión se
  descartan (`mergeVerdict`, `originalAudio`); el silencio lo sigue comprobando la medida.
- Con otro montaje en marcha se enseña «Montando un vídeo nuevo…», no el «No cumple» del anterior (`src/lib/video-review.ts`).
