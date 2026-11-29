# Banco de casos aprobados

Para que ningún cambio estropee lo que Emmanuel ya aprobó. Cada vídeo que aprueba («PERFECTO», «exactamente eso», «está
muy bien este resultado») se guarda como un caso en `casos-aprobados/` y `tests/casos-aprobados.test.ts` comprueba en
cada PR, sin gastar nada (funciones puras y dobles de Claude, de la web musical y de Higgsfield), que el código actual
sigue produciendo lo mismo.

## Qué hay en un caso

Un archivo JSON por caso (`<producto>-<n.º de vídeo>.json`), con los **datos reales** sacados de producción:

| Campo | Qué es |
|---|---|
| `caso` | Identificador único (el nombre del archivo sin `.json`). |
| `titulo` | Qué se aprobó, en una línea. |
| `aprobado` | `fecha`, `palabras` (lo que dijo Emmanuel, tal cual), `resultado` (ruta del vídeo en `docs/…`) y `montaje` (id de `edit_runs`). |
| `video` | Lo de la tarjeta, tal cual: id, título, producto, lote, tipo, nota, adaptación, respuestas, canción, variante, modelo, duración y cortes de la referencia (`cortesMs`), cuerpos con sus cortes… `null` si el caso junta varias notas. |
| `resultadoAprobado` | Lo medido en el resultado aprobado (segundos, tramos, notas del montaje). Documentación: la prueba no lo lee. |
| `comprobaciones` | Lo que el resultado cumple, medible. Cada una tiene `tipo`, `que` (frase en español), `estado` y sus datos. |
| `sinAutomatizar` | Pasos que se hicieron a mano y no tienen código que probar. Salen como `it.todo` en la prueba. |

`estado`:

- `protegido`: el código de hoy lo cumple; si un cambio lo rompe, la prueba falla y el PR no pasa.
- `pendiente` (con `motivo` obligatorio): el código de hoy **no** lo reproduce (se arregló a mano). Corre con `it.fails`:
  el día que alguien lo arregle, la prueba falla para que se pase a `protegido`.

## Tipos de comprobación

| `tipo` | Datos | Qué código comprueba |
|---|---|---|
| `tramo-cuerpo` | `nota`, `cuerpo` (id en `video.cuerpos`), `esperado {fromS,toS}` | `lastOrFirstShots`, `bodyTrimFromNote` (sin Claude) y `bodyRangeFromPlan` |
| `limite-replica` | `texto` o `textoDeLaTarjeta: true`, `limiteVisualS` (lo que vería el desglose, o `null`), `esperadoS` | `normalizeReplicaLimit` con los cortes del vídeo |
| `cancion-sincronia` | `transcripcion` (Whisper de la referencia), `timingModelo`, `duracionMs`, `nombreReferenciaS`, `toleranciaS`, `introMinS`, `segundaSeccionS` | `referenceAnchors` + `anchorTiming` + `normalizeTiming` y lo que `composeSong` envía a la web musical |
| `doblaje-solo-dialogo` | `frases` (las del doblaje real), `esperado` (`habla`/`canto` por frase) | `lyricFragments` + `musicPhraseIsSpeech` |
| `sin-higgsfield-doblaje` | — | `submitDubbing` de Higgsfield falla siempre |
| `personas` | `notas`, `personas` (reparto del desglose sin requisitos), `respuestaModelo` (doble de Claude), `esperado {id: {requisitos, ropa}}` | `personRequirements` (instrucciones y reparto), `pickAvatar` (los requisitos filtran, la ropa no) y `openingPeoplePrompt` |
| `personas-sin-notas` | `personas` | sin notas no se llama a Claude ni hay requisitos ni ropa |
| `plan-tarjeta` | `planModelo` (doble de Claude), `colores` | `ensureCardPlan` (recibe la nota entera), `allowsLibraryBody`, `phaseOrders`, `cardPlanOf` |
| `cuerpo-generado` | `segmentoMs`, `tomas`, `duracionesS` | `bodyShotsOf` / `multiShotsOf` |

Si un caso nuevo necesita comprobar otra cosa, se añade un tipo nuevo en `TIPOS` y en `verificar` de la prueba, con
funciones puras o dobles: **nunca** llamadas de pago ni a producción.

## Cómo se añade un caso cuando Emmanuel aprueba un vídeo

1. Guarda el resultado aprobado en `docs/<producto>-<lote>/` (como `docs/kreuzkapuze-lote14/KreuzKapuze-video-16.mp4`).
2. Saca los datos reales del vídeo de producción, solo lectura (`SET default_transaction_read_only = on`): por `ssh
   railway-principal`, un script `.cjs` en `/app` con `pg` y `DATABASE_URL` que se borra al terminar. Tablas útiles:
   `videos` (tarjeta, cortes, `edit_override`, `body_clip_trims`), `video_analyses` (último `done`: `people`,
   `replicarHastaS`, `cardPlan`, `generatedBody`), `edit_runs` (la ficha `spec` y las `notes` del montaje aprobado),
   `job_steps` (`video.cancion:*`: transcripción, letra y lo que devolvió la web musical) y `dubs` (`raw.frases`).
   Ojo: «vídeo N» en el chat es el `title` del vídeo dentro del producto (KreuzKapuze «Vídeo 16» es el id 104), salvo
   cuando se dice el id («vídeo 96»).
3. Crea `casos-aprobados/<producto>-<n>.json` con esos datos tal cual y las comprobaciones de lo que el resultado cumple,
   medible (segundos, planos, qué se dobla, qué persona lleva qué). Lo que decide Claude va como `respuestaModelo` o
   `planModelo`: la respuesta correcta según las reglas actuales (si la guardada en producción era mala, se dice en
   `notaRespuesta`).
4. `npx vitest run tests/casos-aprobados.test.ts`. Si algo que el vídeo aprobado cumple no sale con el código de hoy
   (porque se arregló a mano), márcalo `pendiente` con su `motivo` y avísalo en el PR; no se cambia el código para que
   pase sin que lo pida él.
5. Commit en una rama y PR (main está protegida).

Un caso no se borra ni se relaja para que pase un cambio: si un cambio rompe un caso protegido, el que está mal es el
cambio, salvo que Emmanuel cambie la orden (entonces se actualiza el caso y se apunta en el PR).

## Casos de hoy (29/11/2026)

| Caso | Qué protege | Pendiente |
|---|---|---|
| `kreuzkapuze-16` | Los dos últimos planos del cuerpo 90 (8,042–13,042 s), sin Claude | Cortar la réplica en el reveal (7,583 s): hoy no sale (la adaptación real no dice «hasta» y 7,583 s no es un corte detectado; el límite se lleva a 9,133 s). Se puso a mano. |
| `reifenglanz-5` | El primer plano es 0–4,7 s (primer corte real) | Regenerar solo ese plano y empalmarlo: se hizo a mano, no hay paso en la web. |
| `haarzauber-23-doblaje-96` | Se doblan las tres frases de la voz; las tres de la canción no; Higgsfield nunca dobla | — |
| `klangvondir-88` | Nombre a ±0,6 s de 3,54 s con intro de 3 s; segunda sección en 19,42 s | — |
| `personas-notas` | «avatar negra» → piel oscura (filtra); «3 hombres… musulmanes» → ropa solo en esos tres; «policías», «ciclista» → ropa (no filtra); sin notas, nada | — |
| `reifenglanz-125` | Plan con cuerpo generado (bloquea la biblioteca), colores amarillo → azul → rojo en clip y montaje; tomas del cuerpo tras el gancho de 4 s | El montaje 312 no se ha revisado contra las órdenes. |
