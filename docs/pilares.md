# Pilares

Aplicar la migración 0107. GET y POST en `/api/pilares` comparten el filtro de descargas y exigen la versión vigente al crear y al ejecutar. Una clave única por usuario y cambio evita duplicados activos. El bucle de montajes recupera reservas sin actividad tras cinco minutos. Tras tres interrupciones permite reintentar manualmente.

Texto y audio usan el montador con la ficha de la edición terminada y los clips del almacén. El identificador original permite recuperar el audio anterior a Topaz. Si falta un archivo se detienen sin acudir a Higgsfield. Los nuevos montajes guardan recortes y rótulos de salida. En montajes anteriores se usan los datos disponibles de la ficha y del mapa. Texto conserva la pista final. Los enlaces usan la lectura literal y solo se traduce el gancho. En chat solo se sustituye el audio con ffmpeg.

La copia se publica en una transacción, sin lote, piloto automático ni revisión pendiente. Sitio sí puede gastar créditos. Duplica la tarjeta en un lote propio, guarda el vínculo antes de enviarlo y sigue el flujo normal de imágenes y clips. Un reintento recupera ese lote.
