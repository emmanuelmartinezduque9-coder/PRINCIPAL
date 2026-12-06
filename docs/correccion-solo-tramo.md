# Correcciones de clips por toma

Orden del encargo de Emmanuel de 06/12/2026: la generación inicial sigue siendo un clip completo. Una corrección localizada es una excepción: se regenera únicamente el rango pedido y se conserva el resto del resultado anterior.

`correccion-tramo.ts` resuelve primero reglas deterministas sobre cortes y duración: gancho, toma numerada, segundos y final. Un texto ambiguo o una petición de todo el vídeo mantiene la corrección completa. Los segundos se amplían a los límites de las tomas que contienen el intervalo. El rechazo más reciente delimita el rango; las correcciones anteriores se conservan en el prompt sin ampliar ese rango.

En réplicas Genjutsu/Wan, `clip.ts` recorta referencia y audio antes de subirlos. La petición guarda `correctionSplice` con rango absoluto, duración total y generación/resultado/trabajo anteriores. `correction-splice.ts` termina el trabajo recibido con partes del original anterior, el reemplazo y el resto, usando `startMs` y `durationMs`. Guarda el empalme en el archivo propio y lo sube como medio para Topaz; la identidad del trabajo pagado sigue en `generations.jobIds`. El montaje, su canción, rótulos y doblaje siguen usando el flujo existente.

Si la toma no llega al mínimo del modelo (Motion Transfer 3 s; Object Swap/Wan 4 s), se congela el final del recorte hasta ese mínimo. No se toman imágenes de otras tomas. El empalme elimina esa cola y conserva la duración solicitada. El coste mínimo del proveedor sigue siendo inevitable. FFmpeg trabaja con fotogramas: los cortes visuales tienen la precisión de su frecuencia de salida, aunque el plan conserve milisegundos exactos; el empalme limita expresamente su duración total para evitar sumar redondeos de cada parte.

`correction-opening.ts` reutiliza la apertura para correcciones de acción en cero, extrae el fotograma del resultado anterior para inicios posteriores y genera una sola imagen auxiliar si detecta cambios de aspecto. Esta imagen usa la construcción habitual con Pinterest y queda persistida como `frame:99`, con su corrección y origen. No sustituye la aprobación original. Una espera no dispara otro intento; un fallo se conserva y detiene esa corrección. Los prompts de imagen y clip anteponen la corrección y subordinan a ella las frases de conservación.

La vista de generaciones devuelve también los resultados anteriores y las imágenes auxiliares, con el motivo de sustitución. Antes solo consultaba los resultados de la última generación: esa era la causa en código que ocultaba una versión sustituida por el revisor. No se consultó producción para verificar específicamente la fila 1694.

El revisor conserva el segundo de cada fallo de clip en su corrección. En réplicas se aplica el mismo recorte/empalme. La corrección pendiente se retoma después de la imagen auxiliar mediante el barrido existente.

Las correcciones de «desde cero» seleccionan las tomas de su cronología real y persisten sus fuentes en `ownerRedo.clipIndices`; cada clip conserva su Topaz y se monta una sola vez tras completarlos. Las imágenes y clips de escenas mantienen la corrección al principio del prompt.

Las parejas de Seedance que compartían un clip ahora admiten fuentes aisladas `clip:80+índice` y su Topaz. Se conserva la fuente compartida para la toma vecina; `splicePlan` elige la corrección aislada más reciente. La reserva inicial no rechaza esa fuente compartida. El revisor utiliza la misma selección. Para cambios de aspecto en Seedance, la imagen auxiliar usa la construcción de imagen de su escena; los inicios posteriores extraen su fotograma del clip anterior. Los índices reservados caben en la restricción de tipos existente y no requieren migración física.
