# Clip: un solo manifiesto y validador antes de gastar (29/11/2026)

Lo mismo que `docs/imagen-manifiesto-unico.md`, para el clip de Genjutsu y Wan. Seedance (`@ImageN`) sigue como antes.

## Lo que se vio en producción (solo lectura)

Peticiones `generations` kind `clip` reales (`request->medias`, `request->prompt`). De los vídeos pedidos, solo el 111
tiene clip (115, 133 y 134 aún no tienen imagen aprobada); se miraron además los clips recientes de 116, 131 y 132.

- **Los números sí coincidían** con los `image_references` enviados (562: 10 imágenes y cita hasta image [10]; 553, 520
  y 521: 6 y hasta image [6]).
- **Los papeles se contradecían**, porque el prompt se montaba por capas (texto del desglose + una frase de Codex por
  cada adjunto «sin citar», y `remapPeopleReferences` aparte):
  - 562 (vídeo 111): «Images [4], [5], [6] and [8] are other variants and must not appear» y, pegado detrás, «Replace
    every visible instance of the unboxed physical product with image [4]» (y con [5] y con [6]) y «… closed retail
    packaging with image [8]». La forma plural «Images [4], [5]» no contaba como cita ni se renumeraba.
  - 553 (vídeo 116): «use the pink one of image [3] in every appearance» y debajo «todo el producto es image [4]» y
    «… es image [5]».
  - 520 y 521 (vídeos 131 y 132): «the woman … is a different adult woman …, not the avatar» / «she has no avatar» y
    debajo «Use image [3] only as the identity of person mujer/frau». El desglose escribe contra un manifiesto con UN
    hueco de avatar; el reparto da un avatar a cada persona. Con el código de antes, 115, 133 y 134 saldrían igual
    («a different adult man», «the teenage boy is a different adolescent», «keeps her own consistent identity»).

Datos en `tests/fixtures/clips-reales-20261129.json`; pruebas en `tests/clip-manifiesto.test.ts`.

## Diseño

- `src/server/videos/clip-manifest.ts` (puro): `clipSlots` da a cada adjunto UN papel (apertura, avatar de la persona
  X, producto, caja, funcionamiento, entorno, referencia). `analysisClipManifest` reconstruye el manifiesto contra el
  que escribió el desglose (un hueco de avatar con «Automático», sin Pinterest) y `resolveClipCitations` traduce sus
  números al manifiesto final en una pasada, también en listas y rangos (`expandImageLists`: «Images [3], [4] and
  [5]», «images [9]..[10]»). Una cita sin adjunto se lleva su frase; un número que no existía en el manifiesto del
  desglose (prompt escrito contra otro, p. ej. el 111 con todas las variantes) es un 400 `PROMPT_ERROR` y el flujo
  rehace el desglose solo.
- `sanitizeClipPrompt` quita lo que el manifiesto contradice: «other variants» y «overrides any earlier instruction»
  siempre; y, cuando cada persona tiene su avatar (o su cara en la apertura importada), «a different woman/man…»,
  «not the avatar», «no avatar», «her own identity».
- `assembleClipPrompt` añade solo los papeles que faltan, sacados del manifiesto: una frase por persona (sus tiempos,
  requisitos y ropa de la tarjeta), UNA frase para todas las fotos del producto («the same product from different
  views», nunca «todo el producto es image [4]» y «… image [5]»), la caja impresa, funcionamiento y entorno. La frase
  de la apertura importada ya no lleva «this identity schedule overrides…».
- `clip.ts` (sus párrafos de sitio siguen citando «images [9]..[10]», que el validador entiende como rango) valida con `checkClipPrompt`
  (`prompt-check.ts`) antes de subir nada: números inexistentes, adjuntos sin papel, papel que no es el suyo, dos
  papeles, dos fotos como «todo el producto» y frases incompatibles. Las frases se miran sin las órdenes del dueño
  (corrección del último clip, aprendidas, preferencias, plan de la tarjeta), que mandan; los números, en todo.

## Límites

- La vista del desglose (`step-breakdown.tsx`, `promptIssues`) sigue con `clipPromptFor` y `checkVideoPrompt`: enseña
  el prompt sin el reparto.
- Las frases del desglose se quitan enteras: con ellas se va algún detalle (p. ej. «keep the pregnant belly» en el
  115); la apertura aprobada y las notas de cada persona lo conservan.
- Sin vídeo real generado con este cambio: falta comprobarlo con un clip real antes de darlo por hecho.
- Aparte (no tocado): el 111 y el 116 tienen la imagen aprobada sin `variantId` en su petición; con la regla de una
  sola variante, su clip de hoy usaría la primera variante del producto (Azul, Mini rizador blanco), no la rosa de la
  imagen.

## Wan con principales: excepción por vídeo (07/12/2026)

Caso 277, MuffelGrün: la autorización se guarda en `videos.owner_answers`, sin migración,
como `{ "key": "clip:personas-principales", "question": "Wan con 9 principales", "answer": "9", "inBrief": false }`.
Solo se aplica a Wan cuando el reparto no cabe; no cambia Seedance ni Genjutsu. También acepta
`answer: "si"` para el máximo disponible. No hay un valor predeterminado global.

El máximo efectivo es 8 fotos de avatar: 10 referencias menos apertura aprobada y una foto
del artículo. El valor 9 expresa el máximo solicitado, pero se recorta a ese presupuesto.
Primero apertura, después primera aparición del desglose y su orden estable. Las otras personas
se nombran con sus tiempos y ropa como extras sin protagonismo, locales al país del producto y
con aspecto distinto de la referencia. Se conservan ROLE_CLOTHES y WAN_NEW_LOOK.

Sin autorización, el constructor persiste una parada de avatar antes del envío. La única pregunta
ofrece «Wan con las 8 principales» y «Genjutsu con todas». La primera guarda la respuesta sin
incorporarla al brief; la segunda guarda la decisión y cambia `videos.clip_model` a
`hf_mult_motion_control`. No se rehace el desglose. Se libera la parada y continúa la petición
`owner_redo` conservada o el flujo del lote.

Para fijar la decisión en un vídeo concreto, añadir/reemplazar únicamente esa clave en el array
`owner_answers` de la fila `videos.id = 277`; no sustituir el array completo ni las otras respuestas.
No se ha modificado la base de datos de producción desde esta rama ni generado un clip pagado.

Verificación de esta rama: 51 pruebas pasan en cuatro suites sin PostgreSQL
(`wan-personas-principales`, `clip-manifiesto`, `paradas`, `paradas-recuperacion`).
`npx vitest run` completo no llega a ejecutar pruebas: el sandbox rechaza el puerto del
PostgreSQL embebido con `listen EPERM 127.0.0.1`. Pendiente verificación del vídeo real.
