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
- `npx vitest run tests/lote-automatico.test.ts`: intentado, pero el entorno bloquea el puerto local requerido por PostgreSQL (`listen EPERM: operation not permitted 127.0.0.1`). No se ejecutaron las pruebas; queda pendiente su validación en un entorno con PostgreSQL disponible.

No se ha modificado la base de datos del lote 39 ni generado el vídeo 215 desde esta sesión. La reparación se aplicará al ejecutar el código y volver a pasar el seguimiento del lote.

## Actualización de las pruebas del lote

- La prueba de la hija ahora cubre dos escenarios: Pinterest falla en el nivel inicial y encuentra una cara real en el siguiente (sin pregunta y con ambos vídeos avanzando); o fallan los cuatro niveles y no hay ninguna niña disponible en biblioteca (sale la pregunta, el otro vídeo avanza y elegir una foto fija la persona al rehacer el desglose).
- El caso del lote 39 comprueba que, agotados los cuatro niveles de Pinterest, se reutiliza otra cara real del mismo grupo de biblioteca, aunque tenga otra edad y esté usada en otro vídeo del lote. La foto elegida por el dueño para la niña pequeña se reserva primero y las dos personas terminan con caras distintas.
- Se comprueba la secuencia exacta de niveles y que las sucesivas llamadas al seguimiento del lote no vuelven a consultar Pinterest en bucle. Se mantienen las comprobaciones de generación de las demás imágenes y de permanencia de los vídeos en el lote.
- `SALIDA.md` se ha trasladado a `docs/avatar-siempre-de-pinterest.md`. Solo se han cambiado las pruebas y esta documentación; se conserva la rama `avatar-siempre-de-pinterest`.
- Validación de esta actualización: TypeScript correcto; ESLint sin errores (nueve avisos en archivos no modificados); `git diff --check` correcto. Vitest pendiente por el bloqueo del puerto descrito arriba.
