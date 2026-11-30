# Persona obligatoria sin avatar — 30/11/2026

Encargo de Emmanuel: al agotarse biblioteca y Pinterest, la falta de una foto real no debe fallar ni reintentar el desglose. `MissingPersonAvatarError` conserva persona y objetivo. Las dos rutas de reparto de `analysisExtras` lo convierten en una única pregunta `persona:<id>`; el guardado habitual termina en `done`, sin reparto inventado. Los demás errores se propagan como antes.

El lote presenta `kind: persona`, biblioteca ordenada por grupo y cercanía de edad, y enlace a `/avatares`, la subida existente. Nunca usa `autoAnswer` ni preferencias para responderla. La biblioteca se vuelve a leer, por lo que una foto recién subida aparece entre las opciones.

Al responder se guarda `ownerAnswers` con clave estable `persona:<id>` y valor `bib:<avatarId>`, sin convertirlo en una indicación textual de Claude. `assignPeople` lee esa decisión en cada selección, incluida la comprobación bajo cerrojo, y la respeta para esa persona. Se pide inmediatamente otro desglose.

En lotes automáticos, si solo quedan estas preguntas, los vídeos listos pasan a imágenes. La pregunta sigue disponible durante la generación y bloquea la imagen del vídeo pendiente. La fila que se incorpora después de la respuesta se presupuesta con el mismo margen existente; cada petición sigue comprobando saldo y presupuesto. Las demás preguntas conservan su comportamiento.

`personQueries` dispone de 1500 tokens y registra `[avatares]`, clave y motivo si falla; conserva la consulta de respaldo.

Verificación: pruebas aisladas con dobles en `automatic-cast`, `avatar-assignment`, `avatar-pinterest` y `persona-question`. El caso integrado de `lote-automatico` comprueba estado `done`, ausencia de reintentos y `autoSkipped`, avance del otro vídeo, subida, respuesta y reparto del siguiente desglose. Este último requiere PostgreSQL y queda para ejecución del dueño (sandbox con EPERM). No se ejecutan generaciones de pago ni se verifica un vídeo real en esta sesión.

Para repetir las pruebas aisladas: `npx vitest run --config vitest.persona.config.mts --configLoader native` (26 pruebas). El cargador nativo evita que Vite intente escribir en el `node_modules` compartido fuera del sandbox. Para el caso con PostgreSQL: `npx vitest run tests/lote-automatico.test.ts`.
