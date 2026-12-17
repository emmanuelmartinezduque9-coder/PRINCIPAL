# Descargas con ScrapeCreators

Configura `SCRAPECREATORS_API_KEY` en la web y en el proceso de trabajos. Solo el dueño ve el saldo en Ajustes. Se guarda diez minutos en el servidor. Sin clave se conserva el recorrido anterior. YouTube sigue por su vía habitual.

La tarea `enlaces.descargas` revisa las referencias cada minuto, hasta dos a la vez. Instagram, TikTok y Facebook esperan diez minutos antes de permitir que el Mac las tome. TikTok también puede probar yt-dlp en la nube. Se descartan los parámetros de seguimiento antes de consultar al proveedor.

Un cerrojo de PostgreSQL por vídeo protege la consulta y la descarga. Entre ambas fases se conserva la dirección temporal en `settings` para reanudar la transferencia. El archivo se comparte entre filas de `link_media`. La preparación y el cierre de la tarea se confirman juntos. Los fallos temporales permiten tres intentos separados por un minuto. Un enlace no disponible queda cerrado.

Cerebro consulta una página por cuenta cada 24 h para propias y 84 h para competidores. Cada fallo duplica el intervalo hasta 14 días. Solo el alta consulta la cabecera de Instagram y puede recurrir al Mac si falla la lectura. El Mac trabaja sin sesión y solo lee la cuadrícula. Un 429 de Instagram espacia las tres clases de tareas de esa red.
