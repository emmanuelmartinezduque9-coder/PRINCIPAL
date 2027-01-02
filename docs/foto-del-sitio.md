# Cuando no hay foto real del sitio

Orden de Emmanuel (02/01/2027, lote 224): si Pinterest no da ninguna foto que valga, la app se para y le pide que suba una. No usa un sitio parecido ni se queda cargando.

- Tras los tres intentos de búsqueda, `failRun(..., true)` marca `scene.needsOwnerPhoto`. Un fallo de la red o de Claude no se marca: se reintenta cada 30 minutos como antes.
- `foto-sitio.ts`: `placePhotoQuestions` saca la pregunta (en el lote, tipo `sitio`; en un vídeo suelto, en su aviso) y `savePlacePhoto` guarda la foto y pone el vídeo en marcha. Los demás vídeos del lote no esperan.
- La huella va en `videos.owner_answers` (`sys:entorno:0` para la apertura; `sys:entorno:<desglose>:<tramo>` para los demás sitios), así que se conserva al corregir la imagen. El pilar de sitio no la copia.
- Pantalla: `upload-place-photo.tsx`. Pruebas: `pinterest.test.ts` y `lote-automatico.test.ts`.
