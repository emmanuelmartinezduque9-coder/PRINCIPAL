# Vigilante de lotes (04/12/2026)

`lote.vigilante`, registrado en `boss.ts`, pasa cada cinco minutos sobre lotes en
preguntas, imágenes, revisión de imágenes y clips. Solo considera vídeos incluidos
sin montaje terminado y con más de veinte minutos sin avance. No crea generaciones:
reutiliza las peticiones y el avance ordinario del flujo.

El avance es el máximo de la actualización del vídeo y del último desglose, todas
las fechas de intención/envío/finalización de generaciones y las señales del último
montaje. `edit_runs` no tiene `updated_at`: se usa el máximo de `created_at`,
`started_at`, `heartbeat_at` y `finished_at`.

Se respetan imágenes pendientes de aprobación, rechazos de imagen o clip pendientes
de corrección (con `stageOf`) y preguntas abiertas obligatorias de canción/variante.
Las personas se responden con la primera opción `bib:` validada por el flujo existente.
Cada pase aplica como máximo un remedio por vídeo y después despierta el lote,
incluso si falla el remedio. Un error en un vídeo no cancela los demás.

Un cerrojo PostgreSQL de sesión impide pases simultáneos. Los intentos se reservan
antes de llamar a servicios externos en `settings`, clave `vigilante.video.<id>`:
un desglose cada treinta minutos, descarga cada hora y dos montajes por día UTC.
Esto también limita intentos que fallen y sobrevive a reinicios del worker.
El avance habitual del lote conserva sus propias reglas y reintentos.

`getVigilanteSummary()` devuelve el último pase persistido en
`settings['vigilante.ultimo-pase']`: lotes, vídeos atascados, minutos sin avance,
remedio y error si lo hubo. Cada intervención también escribe `[vigilante]` en consola.
No se añaden pantallas, botones ni preguntas. No cambia el doblaje ni las reglas
de generación, corrección, imagen única o clip único.

Las pruebas de integración usan PostgreSQL embebido y simulan las llamadas externas.
No equivalen a una validación audiovisual de un vídeo real.
