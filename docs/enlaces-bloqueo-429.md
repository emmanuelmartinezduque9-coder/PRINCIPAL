# Enlaces: bloqueo 429 de Instagram

**Qué pasó (13/12/2026):** todos los lotes salían con «Enlace no disponible» a partir de las 02:37 (lotes 113, 114
y 115, y el vídeo 377 del lote 96). El Mac no tenía ningún enlace roto: Instagram contestaba a yt-dlp con
`HTTP Error 429: Too Many Requests`. El servidor reintentaba cada 2 minutos hasta 3 veces, todo dentro del mismo
bloqueo, así que en unos 6 minutos el vídeo ya decía «Enlace no disponible». Y cada lote nuevo y cada pasada del
vigilante volvían a pedir enlaces de golpe, alargando el bloqueo.

**Arreglo (`src/server/agent.ts`):**
- `isRateLimited`: un fallo con 429 / «Too Many Requests» / «rate limit» es un bloqueo temporal, no un enlace roto.
- Con un 429, el enlace se reintenta hasta `MAX_RATE_LIMIT_RETRIES` (10) veces, esperando 5, 10, 20, 40 y después
  60 minutos cada vez (`rateLimitDelayMs`), unas 7 horas en total, en vez de 3 intentos en 6 minutos.
- `delayQueuedLinks`: las demás descargas de enlaces en cola esperan a que acabe la pausa y salen de una en una,
  separadas 45 s (`LINK_STAGGER_MS`).
- `linkCooldownSlot`: si ha habido un 429 en la última hora, un enlace nuevo (de un lote nuevo, del vigilante o de
  «Reintentar») se pone detrás de los que esperan, no sale de inmediato.
- Los fallos que no son 429 siguen igual: 3 reintentos cada 2 minutos.

**Pruebas:** `tests/agent.test.ts`, «un 429 de Instagram no es un enlace roto…».

## Enlaces de compartir de Instagram

En las mismas fechas, un enlace `instagram.com/share/_4Psy1AYt` falló 80 veces con «No suitable extractor»: yt-dlp no
abre los enlaces de compartir, y el vigilante lo volvía a pedir cada hora (más peticiones a Instagram). El agente del
Mac 1.13.1 (`resolveShareLink` en `agente-mac/lib.mjs`) pide una sola redirección con el agente de vista previa
(`facebookexternalhit`) y usa el reel directo (`/reel/…`, `/p/…`, `/tv/…`) si Instagram lo da; si manda a iniciar
sesión u otro sitio, el enlace queda como estaba. Pruebas: `tests/agente-mac-compartir.test.ts`.

## Enlaces perdidos al reiniciarse la app (15/12/2026)

El archivo de un enlace espera en una carpeta temporal hasta prepararse. Si la app se reinicia justo entonces (una
publicación), se pierde. Caso real: vídeos 137 y 138 de EisWerk, lote 145. Ahora ese fallo queda como `LINK_LOST` y el
seguimiento de cada minuto vuelve a pedir el enlace solo (`recoverLostLinks`), hasta 3 descargas al día por vídeo. Un
archivo subido a mano no se puede recuperar así: sigue pidiendo que se elija otra vez.
