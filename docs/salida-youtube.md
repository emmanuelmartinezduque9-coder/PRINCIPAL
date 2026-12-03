# Perfiles YouTube en el Mac

- `agente-mac/perfil.mjs`: reconoce canales `@handle`, `/channel/`, `/c/`, `/user/` y sus pestañas de vídeos/shorts. Usa el yt-dlp existente con listado plano, máximo 30 entradas, sin descargar vídeos; comparte el contrato de perfil con Instagram/TikTok.
- `agente-mac/lib.mjs`: ejecuta YouTube dentro de la tarea `perfil` y entrega el mismo JSON por el protocolo existente.
- `src/server/link-profiles.ts`: acepta y limpia `red: youtube`.
- `tests/agente-mac.test.ts`: cubre reconocimiento, separación canal/vídeo, argumentos acotados y miniaturas/metadatos.

Requiere actualizar los archivos del agente del Mac para ejecutar la nueva lectura. Los canales privados, bloqueados o sin entradas pueden fallar con el motivo de yt-dlp. La lectura plana trae lo publicado por YouTube; no garantiza todos los enlaces externos del canal ni vistas de todas las entradas. No se ha consultado ningún canal real ni ejecutado vitest con PostgreSQL en este trabajo.

También se separa la lectura rápida del alta del enriquecimiento de Instagram: `requestProfileFromMac(..., {quick:true})` transporta esa opción en el payload y la tarea reclamada, y el agente devuelve cabecera/cuadrícula sin las 12 consultas seriales a yt-dlp de hasta 45 s cada una (hasta unos 9 minutos añadidos). Las lecturas normales de competencia conservan ese enriquecimiento. La prueba del agente comprueba ambos modos. Una tarea completa que ya estuviera reservada antes del cambio no se interrumpe.


La migración `0077_youtube_profiles.sql` amplía únicamente las comprobaciones de redes de las tablas existentes `social_accounts` y `social_posts`; no añade tablas ni colas. Aplicar con el migrador habitual de despliegue antes de usar competencia YouTube. El esquema, journal y snapshot están actualizados. `cerebro/ingesta.ts` registra identidades y códigos de vídeos YouTube, incorpora sus métricas y programa su lectura periódica; `estilo-competencia.ts` también usa sus perfiles como respaldo. `tests/cerebro.test.ts` cubre una ingesta real de perfil YouTube en esas tablas y sus métricas (pendiente ejecución con PostgreSQL).
