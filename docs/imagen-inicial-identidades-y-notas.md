# Imagen inicial: identidades reales y requisitos por persona

29/11/2026. Cambio acotado para los fallos descritos en los vídeos 115, 116, 122, 133 y 134. No se han consultado ni modificado los vídeos o la base de datos de producción, ni se han hecho generaciones pagadas.

## Diagnóstico

En `origin/main` (`a55e0d2`), `analysisExtras` **sí llama** a `assignPeople` con `automatico` cuando recibe el contexto del trabajo. El campo introducido por `e34ce37` es `result.autoAvatars`, no `avatarAssignment` (este último no existe en el código). Por tanto, la observación de un solo `autoAvatar` no demuestra que el condicional actual omita automático: es compatible con un desglose anterior al cambio o reutilizado sin reparto. Hace falta contrastar versión y recibo de despliegue para fechar exactamente el caso de producción.

El fallo reproducible al consumir ese estado era que los análisis ya terminados nunca volvían a ejecutar la asignación. El manifiesto aceptaba el avatar principal como sustituto de todo el reparto y `openingPeoplePrompt` usaba «the composition reference» cuando faltaba una persona. Tampoco había comprobación visual de caras tras generar. El prompt de sala podía insistir en replicar exactamente la referencia.

Las notas entraban en `target.style`. `pickAvatar` solo imponía grupo, edad y compatibilidad de mercado; el estilo era una preferencia y solo reconocía «deportista». No había restricciones visuales por persona ni evidencia de cumplimiento en la biblioteca. Un requisito de tres hombres podía además contaminar la selección principal por las palabras «padre»/«hombres» del texto global.

## Cambios

- `frame-cast.ts` repara los análisis terminados antes del presupuesto/envío: inventaría el primer fotograma con visión, conserva ids e intervalos conocidos, incorpora caras omitidas, extrae requisitos y reserva un avatar distinto por persona. Guarda `castVersion: 2`, `people`, `autoAvatars` y el principal compatible. Nunca acepta una reparación incompleta. Los pasos de visión son reanudables.
- `analysis.ts`, `video-people.ts` y `person-requirements.ts` incorporan `hardRequirements` por id. La extracción conserva número, papel y destinatarios. La petición de mujer negra se representa como piel oscura; la representación musulmana se comprueba como vestimenta visible, sin atribuir creencias ni etnia a personas por una foto.
- `avatar-choice.ts`, `avatar-assignment.ts` y `avatars.ts` exigen evidencia positiva de cada requisito. Las fotos sin datos se clasifican por visión y el resultado positivo/negativo se guarda en etiquetas `visible_v1_*`. La ausencia no significa cumplimiento. Las reservas antiguas se revalidan; la relajación por falta de Pinterest solo afecta a uso reciente, nunca a requisitos ni a identidades duplicadas dentro del vídeo. Cada persona de un reparto múltiple conserva su propio grupo/edad.
- `pinterest.ts` incorpora los requisitos a la búsqueda y a la selección visual; exige cumplimiento explícito antes de guardar la foto real y sus etiquetas de evidencia. Conserva filtros de verticalidad, calidad y foto orgánica y exclusión de retratos repetidos.
- `manifest.ts` nombra el número real de imagen de cada persona y exige que cara, pelo e identidad procedan exclusivamente de ese avatar. Las notas originales solo localizan el papel. Prohíbe todas las caras de image 1 y falla si falta una foto de avatar.
- **Retirado (orden de Emmanuel, 29/11/2026):** la comprobación automática de personas (`frame-people-check.ts`) ya no existe. La imagen inicial se genera una vez por intento y se le enseña SIEMPRE al dueño; nada la rechaza ni la regenera sola antes de que la vea (solo se reintentan los fallos técnicos de Higgsfield). Tras rechazarla él, la tarjeta del lote y la revisión de imágenes muestran «Volver a generar» (`RegenerateFrame` → `redoFromCard`, sin límite de rondas, con su motivo). Los rechazos `personas:` antiguos siguen contando como rondas. Lo que sigue en esta lista sobre esa comprobación es historia.
- `frame.ts` respeta `frameCountOf(video)`: una por defecto y más solo si la tarjeta o el lote lo piden. La comprobación de personas se ejecuta automáticamente tras generar en `video-jobs.ts`; la aprobación del dueño no vuelve a comprobarla. `frame-people-check.ts` compara original, resultado, fotos de avatar y notas por la pasarela de visión; rechaza coincidencia con cualquier cara original, identidades incorrectas, reparto incorrecto o nota incumplida. Un fallo de visión propaga el error para reintentar la comprobación, sin generar a ciegas.
- `video-jobs.ts` comprueba antes del paso del efecto y antes de reactivar vídeo/lote. `generations.ts` y `lote.ts` cuentan los rechazos `Corrección automática: personas:` dentro de las rondas existentes, a diferencia de los pasos técnicos del efecto. Se conservan saldo, presupuestos, topes y la aprobación visual del dueño.

## Verificación y límites

`npx tsc --noEmit -p .` pasa. La configuración habitual de Vitest no arranca PostgreSQL: `listen EPERM: operation not permitted 127.0.0.1`. Con configuración temporal sin `globalSetup`, los tests unitarios con dobles y los tests de manifiesto/arquitectura pasan: 81 pruebas en 12 archivos.

Nuevos tests: `automatic-cast`, `frame-cast`, `person-requirements`, `avatar-visual-requirements`, `frame-people-check` y `frame-people-rounds`. Ampliados: `avatar-assignment`, `avatar-pinterest` y `avatares-variados`. Cubren automático con dos identidades, reparación de estado antiguo, adjuntos y prohibición de caras originales, alcance de negra/musulmanes, evidencia persistida, Pinterest estricto, rechazo efectivo y rondas limitadas. La visión está simulada: no es una medición de precisión del proveedor. La suite con PostgreSQL y una prueba real del proveedor quedan para el coordinador.

Worktree detached desde `origin/main` en la ruta solicitada, con `node_modules` enlazado al repositorio. Como el sandbox deniega escribir `.git/worktrees` del original, su directorio común Git es una copia temporal en `/private/tmp/wtimg-git-meta`. No se han hecho commit ni push, ni se han cambiado secretos o Finanzas.

## Ajuste tras las pruebas del coordinador

En `wti2` se restauró el número explícito de candidatas de tarjeta/lote y se retiró la comprobación de `approveFrame`: la aprobación expresa del dueño manda. La reparación omite nuevas llamadas de visión cuando no hay notas ni requisitos y todas las personas ya tienen avatares activos distintos; también contempla el análisis antiguo de una sola `personaRef` con `autoAvatarId`. Los repartos múltiples incompletos siguen reparándose. Se añaden regresiones unitarias de reutilización, nota y avatar retirado sin cambiar las expectativas de las cuatro pruebas de integración.

`npx tsc --noEmit -p .` pasa. Se intentaron `flujo-automatico`, `lote-automatico`, `video-frame` y `avatares-variantes` con la configuración habitual; el sandbox bloquea el arranque de PostgreSQL con `listen EPERM 127.0.0.1` y ninguna llega a ejecutarse aquí.
