# Muse Video 2.0 por defecto

Desde el 19/12/2026 las tarjetas nuevas, las copias sin elección válida, el conector y los cuerpos generados usan Muse Video 2.0. Se respetan las elecciones compatibles de Genjutsu, Wan y Happy Wan. Para montar un trabajo generado se consulta su petición guardada, también si pasó por Topaz.

## Seedance 2.6

Desde el 21/12/2026 se puede elegir Seedance 2.6 (`seedance_2_6`) en la tarjeta o el lote, también desde cero, sin confirmación. Usa la imagen aprobada, las instrucciones de Seedance y el audio de la escena. Genera de 4 a 30 segundos sin borrador y usa 720p si la tarjeta indica 480p. Muse sigue siendo el modelo por defecto.

## Seedance 2.5 solo para emergencias

El selector pide confirmación antes de cambiar. Si la petición llega por texto, conector, tramo o tarjeta antigua, el lote pregunta «¿Uso Seedance 2.5 en este vídeo o lo hago con Muse Video 2.0?». La primera opción es Muse. La automatización no responde por el dueño.

La migración `0100_muse_por_defecto` cambia el valor inicial y añade `videos.seedance_confirmed`. El valor nulo indica que no hay respuesta, falso que se eligió Muse y verdadero que se confirmó Seedance. Las copias no heredan el permiso. Antes del envío, `submitForVideo` vuelve a leer el vídeo y exige selección y confirmación para Seedance, incluso en `video_edit`. La limpieza sigue apagada.

## Duración y sonido

Muse genera de 4 a 30 segundos, a 720p en 9:16, con audio nativo y la imagen aprobada en `image_references`. En referencias inferiores a 4 segundos, `spliceVideoRanges` congela el último fotograma hasta 4,2 segundos. Se solicitan 4 segundos y el montaje conserva el corte real. La duración original de la tarjeta no cambia.
