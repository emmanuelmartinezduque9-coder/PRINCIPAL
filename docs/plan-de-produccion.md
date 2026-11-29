# Plan de producción: qué se replica y qué se genera, antes de gastar (29/11/2026)

Fallo real (lote 17): en el vídeo 144 la tarjeta decía «replica los dos primeros clips con Genjutsu Motion Transfer, el
resto con Seedance 2.5…» y la aplicación replicó la referencia ENTERA con Genjutsu (dos veces, 39 créditos cada una) y
no generó ni montó las tomas pedidas. En el 143 (adaptación con dos policías, diálogo en alemán y tres tomas
verde/rojo/amarillo) pasó lo mismo.

## Qué hace ahora

1. **Tramo replicado, con los cortes y sin interpretar.** `firstPlanesOf` (`analysis.ts`) lee «los dos primeros clips»,
   «los 3 primeros planos», «las primeras dos tomas» o «el primer clip»; `normalizeReplicaLimit` lo convierte en el final
   de ese plano según `cuts_ms` (`replicarHastaS`). También se limita cuando la tarjeta pide generar el resto: el
   desglose marca el momento y el código lo lleva al corte real. El clip de Genjutsu ya se pedía recortado
   (`croppedReplicaMedia`), así que se paga solo ese tramo.
2. **Tomas generadas en cualquier tipo.** El camino «Solo gancho + cuerpo generado» (7f49993) vale ahora para réplica y
   adaptación de concepto cuando la tarjeta lo pide (`GENERATED_BODY`): cada toma con su orden literal (acción, sitio,
   color de las luces, diálogo traducido y quién lo dice) es un clip de Seedance 2.5 (`clip:N`) sin imagen propia, con
   su Topaz. Una sola imagen por vídeo, siempre (`frame:N` → 409 en todos los tipos).
3. **Montaje exacto.** Tramo replicado entero (`hookExact`) + las tomas en su orden con su duración (`trim`) y la canción
   elegida; nunca cuerpos de la biblioteca. Una toma con frase va hablada sobre la canción (`voces-desde-cero.ts`).
4. **Plan y presupuesto sin gastar.** `productionPlanOf` (`tomas.ts`, función pura) y `productionPlan`
   (`plan-produccion.ts`, `GET /api/videos/:id/plan-produccion`): tramo replicado (segundos, planos, modelo) + tomas
   generadas (modelo, orden) + presupuesto, frente a lo que costaría replicar entero. El presupuesto del lote
   (`replicaEstimate` en `lote.ts`) también cuenta solo el tramo recortado.

Casos fijados en `casos-aprobados/` (tipo `plan-produccion`): 144 (2 planos + 3 tomas), 143 (primer plano + 4 tomas
verde/rojo/amarillo) y 125 (gancho entero + 5 tomas amarillo/azul/rojo).

## Comprobado en producción sin gastar (copia temporal del 144, borrada)

Desglose con el código de esta rama: `replicarHastaS = 4,667` (2 planos, Genjutsu Motion Transfer) y tres tomas de
Seedance: el camión pasa por su lado sin cruzarse (5 s), de lado con el aro azul (4 s) y de lado con el aro amarillo
(4 s). Presupuesto previsto: tramo replicado 16 + tomas 17 + 14 + 14 = 61 créditos (más la imagen, 2), frente a 44 de
replicar entero una vez. El vídeo 144 real gastó 94 (dos réplicas enteras con su Topaz y tres imágenes) sin tomas
generadas. Ninguna generación de pago en la prueba.

## Lo que queda fuera

- El diálogo de los policías del 143 está en el tramo adaptado (Genjutsu conserva el audio de la fuente): su alemán
  depende de «Traducción» (ElevenLabs), no de este cambio.
- Nada de esto se ha visto aún en un vídeo real montado (regla: «nada es hecho sin un vídeo real»).

## La tarjeta es sagrada (añadido de Emmanuel, 29/11/2026)

- **(a) Réplica recortada antes de pedir nada.** «Replica solo el primer clip», «los N primeros clips» o «hasta el clip N»
  fijan el final en el corte real aunque el desglose marque otro momento o el enlace sea el vídeo entero; el Genjutsu
  se pide con la referencia ya recortada (`croppedReplicaMedia`).
- **(b) El sitio nombrado manda.** Si la tarjeta nombra una tienda o un sitio (Lidl, dm, «el mismo cruce del camión»),
  la toma generada pasa exactamente ahí (place, búsqueda y prompt). Cada toma generada busca su entorno real en
  Pinterest (`pinterestTramoOf`: 50 + N en réplica/adaptación/gancho, para no chocar con los sitios de la referencia).
- **(c) Reglas de Seedance de siempre.** Las tomas se escriben con `reglas/video-seedance.md` (ya copiada de Codex:
  plantilla, escala con mano, etc.), que ahora se carga también cuando la parte replicada va con Genjutsu o Wan; y con
  sus imágenes de referencia: personas reales asignadas, fotos del producto y su variante, la imagen de apertura (caras,
  ropa, producto) y las fotos del entorno; aspecto de vídeo de iPhone (`VIDEO_PHONE_LOOK`).
- **(d) En la app para cualquier usuario:** todo es código del flujo normal (desglose, lote, vídeo suelto, montaje),
  sin pasos a mano. Pruebas: `tests/desde-cero.test.ts` («La tarjeta es sagrada») con el texto real del 144.

Comprobado otra vez en producción sin gastar (copia del 144, borrada): mismo plan (2 planos Genjutsu + 3 tomas
Seedance, 61 créditos) y prompts con la plantilla de Seedance (ventanas de tiempo, manos, producto rígido, iPhone,
Berlín).

## Un clip por modelo, trazabilidad y «Traducción» sola (Emmanuel, 29/11/2026, sustituye lo anterior)

- **Un clip por modelo y vídeo** («nunca clip por clip»): si la tarjeta mezcla modelos, es un clip de Genjutsu (el tramo
  recortado) y UN SOLO clip de Seedance 2.5 con todas las escenas dentro (`clip:1`, su Topaz `upscale:1`). Una sola
  imagen creada por vídeo (la de apertura); a Seedance se le adjuntan además fotos reales (una de Pinterest por escena,
  producto, caja, personas reales), nunca otra imagen generada.
- **Formato del prompt de varias escenas:** el de `reglas/video-seedance.md` (copiada de Codex), apartados «Varios planos
  y tiempos en una generación» y «Plantilla del prompt»: el bloque contra el plano único continuo al principio y
  «Shot N, a–b s: …» por escena (`multiShotPrompt`). No existe otra skill de Seedance de varias tomas en
  `/Volumes/T7/AUTOMATIZACION SEGA`, `~/.claude/skills` ni `~/.codex/skills`.
- **Duración:** una generación de Seedance 2.5 dura como mucho 15 s. Si las escenas piden más, se acortan en
  proporción y el plan lo dice (`overflowS`); nunca se parte en una generación por escena.
- **Montaje:** el clip de Seedance se corta por escenas (los tiempos del prompt, llevados al corte real detectado,
  `shiftToCut`) y cada escena se recorta al plano que le toca de la referencia tras la parte replicada (`sceneTrims`;
  como poco 1,2 s para que se entienda, nunca más que la escena). El vídeo nunca se alarga.
- **Ninguna acción se pierde:** cada acción enumerada en la tarjeta es una escena propia, en el orden del texto
  (144: 1) pone el producto en la bici; 2) el camión pasa por su lado; 3) de lado, azul; 4) de lado, amarillo).
  `cardCoverage` dice qué frase literal cubre cada escena; una acción sin escena se pregunta (`cobertura`).
- **«Traducción» sola** si la tarjeta pide el diálogo en un idioma (`cardAsksDubbing`), siempre con ElevenLabs.

## Colores y orden comprobados en código antes de gastar (Emmanuel, 29/11/2026, vídeo 143)

- `requestedColors` lee la secuencia que enumera la tarjeta («el primer clip verde, el segundo rojo y el tercero
  amarillo» → verde, rojo, amarillo) y `colorMismatch` la compara con el color de cada escena (el de su descripción).
- Si no cuadra, el desglose se rehace UNA vez diciendo qué pide y qué salió (paso `…:colores:1`); si sigue mal, una
  sola pregunta («¿En qué toma va cada color?»). El clip de Seedance nunca se pide con colores distintos (409).
- Lo que la tarjeta pone después de la parte replicada («después el segundo clip es…») va en el clip de Seedance: en el
  143, la escena 1 saca el producto de la caja y lo pone en la bicicleta. Fijado en `casos-aprobados/reifenglanz-143-plan.json`.
- **Sin falsos positivos (revisión del coordinador):** la comprobación usa el campo `lightColor` de cada escena (el color
  de la luz o del producto que pide la tarjeta para ella; `null` si no pide), nunca el texto libre: «carril bici rojo» o
  «camión blanco» no cuentan. En un desglose anterior sin ese campo, solo falla si lo pedido no aparece en orden.
