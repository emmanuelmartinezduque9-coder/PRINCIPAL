# Avatar siempre de Pinterest — 03/12/2026

Implementado en la rama `avatar-siempre-de-pinterest`, sin cambiar de rama y sin commit.

- `findRealAvatar` admite cuatro niveles: búsqueda actual; sin estilo/público del producto; sin país y con consultas genéricas en inglés; edad ±4 para menores de 13 y ±8 para el resto, admitiendo horizontales recortables. Cada nivel utiliza consultas propias. Los requisitos duros permanecen tanto en las consultas como en la validación visual. Solo se guardan fotos reales de Pinterest y se muestran todas las caras excluidas al selector visual.
- `assignPeople` recorre los cuatro niveles por persona. Después permite reutilizar una foto de biblioteca del mismo grupo usada en otros vídeos, sin restricciones de edad/país/estilo, manteniendo los requisitos duros y las identidades distintas dentro del vídeo. Solo entonces produce `MissingPersonAvatarError`, que genera la pregunta `persona:*`. Las respuestas del dueño se reservan primero.
- `ensureAutomaticCast` reintenta preguntas abiertas con una reserva atómica en PostgreSQL, como máximo una vez cada diez minutos. Reutiliza el reparto conocido y sus requisitos. Si encuentra las fotos, guarda el reparto y elimina las preguntas `persona:*`; las demás preguntas se conservan. Las respuestas del dueño evitan la espera del reintento.
- El seguimiento de lotes también entra en esa reparación antes de saltarse una fila pendiente: tanto en Preguntas como durante la generación. Esto permite que el vídeo continúe automáticamente.
- Pruebas Vitest añadidas/actualizadas en `tests/avatar-assignment.test.ts`, `tests/avatar-pinterest.test.ts` y `tests/frame-cast.test.ts`: nivel 0 fallido y nivel 1 válido; cuatro niveles fallidos con reutilización; falta total con error tipado/pregunta; recuperación de pregunta abierta y eliminación; plazo de reintento y prioridad del dueño; requisitos duros; horizontales y límite de edad; avatares distintos.

Validación:

- `npx tsc --noEmit`: correcto.
- `npx eslint .`: sin errores; nueve avisos preexistentes.
- `git diff --check`: correcto.
- Vitest no ejecutado: Emmanuel lo ejecuta con PostgreSQL.

No se ha modificado la base de datos del lote 39 ni generado el vídeo 215 desde esta sesión. La reparación se aplicará al ejecutar el código y volver a pasar el seguimiento del lote.
