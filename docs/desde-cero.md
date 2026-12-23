# «Desde cero»: vídeos creados desde la idea del dueño (28/11/2026)

Encargo de Emmanuel: empezar a testear productos con vídeos hechos desde cero. Él escribe su idea entera y pone un vídeo
de referencia **solo para el ritmo y la edición**. Lo que pide tiene que salir tal cual y al primer intento.

## Qué recibe la tarjeta

- **Tipo «Desde cero»** (`videos.kind = 'desde_cero'`, migración 0071), en la tarjeta y en cada fila del lote (el tipo
  se sigue eligiendo por tarjeta, nunca por grupo: orden del 24/11/2026).
- **«Tu idea (de principio a fin)»**: la misma columna que «Qué adaptación quieres» (`adaptation`, 12.000 caracteres).
  Los rótulos que quiera fijos, entre comillas en la idea o en «Cambios específicos».
- **Vídeo de referencia**: de él solo se usan los cortes, la duración de cada plano, la canción (sin la voz) y el
  momento y estilo de los rótulos. Nada de lo que se ve pasa al vídeo.
- Los clips van siempre con **Seedance 2.5** (`briefOf` lo fija; el selector de modelo no sale).

## El flujo (sin botones; la única parada es mirar las imágenes)

1. **Desglose** (`desdeCeroAsk` en `analysis.ts` → `desde-cero.ts`): Claude reparte la idea en tomas sobre los cortes de
   la referencia (cada inicio se ajusta al corte más cercano, `normalizeShots`) y escribe por toma: qué se ve, el sitio,
   quién sale, si se ve el producto, su caja o su luz, qué buscar en Pinterest y los prompts de imagen (Nano Banana) y de
   clip (Seedance) con marcadores (`{PERSON:p1}`, `{ARTICLE}`, `{PACKAGING}`, `{WORKING}`, `{PLACE}`, `{START}`) que la
   aplicación cambia por el número real de cada foto. Se guarda con la forma de siempre: las tomas en `places`.
2. **Personas reales**: cada persona de la idea lleva una persona real (biblioteca o Pinterest, `assignPeople`), elegida
   por sexo, edad y público; nunca una cara inventada. Con «No aparece nadie» o «Sin sustitución», la idea manda.
3. **Pinterest por toma** (`video_pinterest_refs.tramo = N`): fotos reales de iPhone, verticales y orgánicas del sitio
   de cada toma, localizadas al país; sin el fotograma de la referencia como composición.
4. **Imagen por toma** (`frame`, `frame:N`): una por intento, con las personas de esa toma, el producto exacto y su
   caja si se ve, y las fotos de Pinterest. El dueño las aprueba (o «Aprobar todas»).
5. **Clip por toma** (`clip`, `clip:N`) con Seedance 2.5 desde su imagen aprobada (`start_image`), al menos 4 s; si la
   toma es más corta, el prompt pide que la acción ocurra en sus primeros segundos. Después su Topaz (`upscale:N`).
6. **Montaje**: las tomas se empalman con la duración de su plano (`spliceClips`, lo de más se corta), así que los
   cortes y el drop caen donde en la referencia. Suena la música de la referencia sin su voz (`doblar.py separar`, nunca
   se dobla) y los rótulos siguen el ritmo y el estilo de la referencia con texto escrito para esta idea
   (`captionContext`). Rótulos en el recuadro fijo, como siempre.

## Por qué así

- Es la maquinaria por sitios que existía hasta el 25/11/2026 (una imagen y un clip por sitio, empalmados), recuperada
  **solo** para este tipo: la orden de «un frame y un clip por vídeo» sigue igual para replicar, adaptar y gancho.
- Las generaciones `frame:N`/`clip:N`/`upscale:N` usan el núcleo de siempre (presupuesto, envío único, seguimiento,
  rondas y aprobaciones en `videos.tramo_approvals`); solo cambia quién construye la petición (`buildDesdeCeroRequest`).
- Si Higgsfield bloquea un clip, se repite esa toma con el prompt saneado (sin rehacer el desglose).

Código: `src/server/videos/desde-cero.ts`, `src/server/videos/tomas.ts`; pruebas en `tests/desde-cero.test.ts`.

## Cambios del 29/11/2026 (Emmanuel, tras ver el vídeo 110)

- **Nunca el audio de la referencia.** La canción la elige él de la biblioteca en la tarjeta; si falta, el lote para con
  una sola pregunta, «¿Qué canción?» (nunca se responde sola), y el vídeo suelto se para antes de montar.
- **Frases habladas.** Lo que dicen las personas en su idea va traducido al idioma del anuncio (`speech` de cada toma).
  Esa toma se genera con el audio nativo de Seedance 2.5 (boca sincronizada); al montar se separa solo la voz y se usa si
  Whisper la oye en el idioma del anuncio; si no, la frase la dice ElevenLabs (texto a voz). Se mezcla sobre la canción,
  que baja mientras hablan (`voces-desde-cero.ts`). Nunca créditos de Higgsfield para una voz aparte.
- **Imágenes con aspecto de iPhone 17 Pro Max** para todos los tipos (`PHONE_LOOK` en `pinterest.ts`): balance de blancos
  neutro, colores vivos y fieles, HDR limpio, nítida, sin dominante amarilla ni piel de plástico; y el sitio ES el de la
  foto de Pinterest (`PLACE_IS_REFERENCE`), no una versión inventada.

## Una sola imagen por vídeo (Emmanuel, 29/11/2026)

«Desde cero» también genera UNA sola imagen, la de apertura (`frame`, una por intento), como los demás tipos (regla 4).
Ya no hay `frame:N`. Cada toma sigue teniendo su clip de Seedance y su Topaz (para respetar el ritmo de la referencia):
la primera arranca de la imagen aprobada; las demás llevan esa imagen solo como referencia de caras, ropa y producto, su
escena (sitio, acción, ropa) descrita en el prompt y las fotos reales de Pinterest de su sitio. Caso: vídeo 123 del lote 15.


## Crear desde cero sin vídeo de referencia (04/12/2026)

En «Preparar lote», **Crear desde cero** añade una fila `source: { type: "scratch" }`, `kind: "desde_cero"`,
con idea completa, canción de biblioteca, avatar, variante y cambios específicos. Se puede añadir antes de elegir el
producto; al enviar usa el producto de su grupo. El borrador conserva estas filas al recargar. La idea escrita es
obligatoria; si no hay canción, se mantiene la pregunta obligatoria «¿Qué canción?».

El POST del lote acepta esa fuente explícita. La migración **0080_scratch_reference** añade el estado
`reference_status = 'not_required'`, válido únicamente para `desde_cero` sin archivo, enlace ni media de referencia.
Las filas antiguas con referencia pendiente (`none`) siguen esperando su subida. No se crea tarea de enlace para el Mac.

Claude decide las tomas y sus `startS`/`endS` desde la idea: reel vertical, planos de aproximadamente **1–2 s** y
**8–15 s** totales por defecto. Cualquier duración, ritmo o número de tomas indicado por el dueño tiene prioridad.
`ideaTimeline` conserva la duración de cada toma, cierra huecos y solapes, redondea a milisegundos y parte planos
mayores de 15 s para Seedance. Al guardar el desglose se guardan, en la misma transacción, `segmentDurationMs` y
`cutsMs` derivados de las tomas normalizadas. No se ajustan a cortes ni a una duración anterior.

Se usa la producción existente: **una imagen de apertura por vídeo**, personas reales de Pinterest/biblioteca,
clips Seedance por toma, Topaz, empalme con la duración asignada y voces sin doblaje con Higgsfield. La miniatura es un
icono; el detalle no pide subir referencia. Sin referencia editorial (tampoco se hereda la del grupo), el montador
usa los rótulos con el estilo fijo por defecto de la app y la canción elegida, nunca audio de referencia.

El tipo «Cero» con referencia mantiene sus instrucciones, cortes, ritmo y estilo editorial anteriores.


## Aislamiento de cada toma (04/12/2026, PlusterMaler 233)

La apertura solo es `start_image` en la primera toma. En las posteriores se adjunta exclusivamente
como referencia de identidad cuando comparten algún `peopleId`; nunca aporta sitio ni encuadre.
Sin personas compartidas (incluido POV de manos), se omite y se renumeran las fotos del producto,
caja, personas reales y Pinterest. Sigue habiendo una sola imagen generada por vídeo.
Cada toma lleva un contrato explícito: acción desde el primer fotograma, sin transición, duración
exacta del plano dentro del clip (Seedance sigue requiriendo al menos 4 s, el montaje recorta),
solo ambiente si `speech` está vacío, o hablantes y frase exacta una vez. Nunca rótulos, subtítulos,
emojis ni interfaz generados; se conservan los detalles exactos del producto y su caja.
El contrato de segmentos se limita a los que solapan la toma y se expresa en su tiempo local.

## Regla obligatoria del dueño, 04/12/2026

Emmanuel: «cada vez que elija este tipo de vídeos desde cero con vídeo de referencia: solo tiene que desglosar el vídeo de referencia toma por toma con la duración de cada una SIEMPRE, y simplemente en base a lo que yo pida ajustar los mismos segundos y darle un prompt a Seedance con la skill de Seedance, que son los prompts escena por escena, describiendo y adaptándolo a la petición que yo haya pedido. Tiene que funcionar para cualquier persona que use la app.»

Con referencia, antes de repartir la idea, `askDesdeCero` verifica los candidatos de `detectCuts` con Claude:
extrae fotogramas cada 500 ms y también junto a los candidatos de ffmpeg, todos con su marca temporal.
Visión confirma, añade y elimina cortes; los tiempos se ajustan al fotograma observado. El análisis guarda
`referenceTakes`: `desdeS`, `hastaS`, `duracionS`, `queSeVe`, `camara`. Al guardar el análisis, la misma
transacción actualiza `videos.cuts_ms` con los límites verificados, sin sustituirlos por los tiempos de la idea.

La idea se adapta en orden a esos planos: con N escenas y N planos hay correspondencia uno a uno. Si difieren,
se agrupan escenas consecutivas o se mantiene una escena en varios planos; se anota en `internalNotes`, sin preguntar.
`normalizeShots` impone exactamente los límites y duraciones del desglose, aunque Claude devuelva tiempos erróneos.
Nunca se inventan planos más cortos. Estas reglas sustituyen el ajuste al corte cercano descrito al principio.

Cada toma lleva su propio prompt según `reglas/video-seedance.md`: escena adaptada, sujeto, acción, sitio,
producto exacto por sus fotos, cámara del plano y ventana local de acción. Se conserva el aislamiento de tomas,
`No speech` salvo frase pedida y ausencia de texto editorial generado. Seedance pide al menos 4 s;
`shotsOf` conserva los límites verificados y el montaje (`splicePlan` → `spliceClips`) recorta cada clip
con su duración real. «Crear desde cero» sin referencia mantiene el flujo anterior.

## Ventanas útiles y parejas antes/después — 05/12/2026

Solo para `kind = 'desde_cero'`. Se mantiene UNA imagen de apertura. El desglose puede marcar
`continuesFrom` (índice base cero de la toma inmediatamente anterior) cuando son la misma escena,
personas/manos y objeto y el segundo plano muestra el resultado del primero tras un corte. No se
encadenan parejas. Una pareja comparte una generación Seedance y su Topaz; la suma debe caber en
los 15 s del modelo. Su petición dura al menos la suma de ambos planos y al menos 4 s, con dos
ventanas explícitas y exactamente un corte seco visible, siguiendo `clip-dino.txt`. Las fotos
`{WORKING}` aportan solo textura/resultado, nunca personas, dibujos, objetos, embalaje ni texto.

Después de descargar el clip definitivo (Topaz si existe) y restaurar su audio, antes de empalmar,
Claude recibe fotogramas cada 250 ms, con sus marcas de tiempo, acción, duración y frase. Elige
`startMs` y `speed` por toma, localizando el corte en las parejas. En «Desde cero» (18/12/2026), el cuerpo se limita a 2 s salvo transformación final (2–2,4 s), orden del dueño o cortes de referencia.
El empalme usa 1,3x por defecto (máximo 1,5x según metraje), incluso con ventanas antiguas. Con diálogo o petición de lentitud mantiene 1x; las parejas de planos en un mismo clip no se aceleran, para no cruzar su corte.
Wan conserva su sincronización propia.
La decisión queda en `generations.raw.shotWindows`, asociada al trabajo real, índice, prompt,
frase, papel dentro de la pareja y duración. No necesita migración. `splicePlan` recupera estas
ventanas; el primer montaje las obtiene al descargar los clips. Cambiar el clip o contrato invalida
la selección anterior. Un fallo de visión o persistencia usa inicio 0, velocidad por defecto y sigue montando.

Se comprueba con la duración real que `startMs + durationMs * speed` no sobrepase el archivo,
recortando el inicio. ffmpeg aplica `trim` con inicio, `setpts` y `atempo`, mantiene la duración
final de cada plano y concatena sin desplazar cortes. El audio ausente se rellena con silencio.
La extracción de voz usa también el inicio elegido. Replicar, adaptar y gancho mantienen su flujo.

Verificación: pruebas de ventanas, límites, fallo de visión, plan persistido y prompt de pareja en
`tests/desde-cero-ventanas.test.ts`. La aprobación visual final sigue requiriendo un vídeo real
pasado por la app y revisado contra la tarjeta; las pruebas automáticas no sustituyen esa revisión.

## Imágenes de inicio por escena — 05/12/2026

Excepción autorizada expresamente por Emmanuel: «si va a dar estos resultados sí lo permito».
Se aplica únicamente a `kind = 'desde_cero'`, con referencia o sin ella. Sustituye las secciones
anteriores que fijaban una sola apertura para nuevos desgloses de este tipo. Replicar, adaptar y
gancho conservan su flujo.

El desglose decide `sceneIndex` por toma. Una escena agrupa tomas consecutivas con el mismo sitio,
personas/manos y objeto principal que pueden arrancar del mismo fotograma. Cambiar el encuadre
inicial, dibujo, objeto o sitio inicia otra escena. Una pareja `continuesFrom` comparte siempre
escena, imagen y clip. Tomas independientes de una misma escena comparten imagen, conservando
sus clips separados. `normalizeScenes` compacta los índices por grupos consecutivos y fuerza
las parejas a la misma escena; solo la primera toma de cada escena conserva `imagePrompt`.
Los índices de clip siguen siendo índices de toma; los de imagen son índices de escena.

La escena 0 usa `frame` y `approvedFrameResultId`; las demás usan `frame:N` y las aprobaciones
existentes de `videos.tramo_approvals`. Pinterest usa `video_pinterest_refs.tramo = sceneIndex`.
Cada petición Nano Banana produce exactamente una imagen, con Pinterest real de ese sitio,
las fotos del producto y caja cuando aparecen y las personas reales asignadas. `ownerEnvironment`
solo permite sustituir Pinterest por la foto del dueño en la escena cuyo tipo de sitio cubre.
Si existe una imagen aprobada anterior relacionada por personas o sitio, se adjunta exclusivamente
como referencia de continuidad, sin imponer su acción, dibujo ni encuadre a la nueva escena.

Autopilot y lote generan todas las imágenes seguidas y las presentan en los componentes existentes,
con número y descripción de escena. No se exige aprobar la primera para generar las siguientes.
«Aprobar todas» incluye todas las escenas; ningún clip empieza hasta aprobarlas todas. Cada toma
o pareja usa como `start_image` la imagen aprobada de SU escena.

La corrección «¿Qué corrijo?» persiste una petición en `ownerRedo` con `sceneIndex`; bajo el cerrojo
del vídeo se rechaza únicamente esa imagen y se reserva un intento nuevo. El barrido existente
reanuda Pinterest y esa generación tras reinicios. Conserva las otras aprobaciones, generaciones
y análisis; los demás vídeos del lote siguen avanzando. No hay reintentos pagados tras un nuevo
rechazo sin otra corrección. La protección de imagen revisa todos los clips que dependen de ella,
aunque sus índices de toma sean distintos del índice de escena.

Compatibilidad: un análisis guardado sin `sceneIndex` mantiene su imagen de apertura única y el
contrato anterior de sus clips. No se infieren escenas por texto de análisis antiguos ni se recrean
sus imágenes. No hace falta migración: los campos de escena y de corrección viven en JSON existente.
Pruebas: `tests/desde-cero-escenas.test.ts`, además de las de desde cero, ventanas, límites y tramos.
La validación visual final requiere todavía un vídeo real revisado contra la tarjeta.

## «Desde cero» no pregunta por el modelo ni esconde preguntas (05/12/2026, lote 45)

Caso: lote 45 (ReifenGlanz), vídeos 25 y 27. El selector de la tarjeta decía Genjutsu (el de por defecto) y las
indicaciones pedían Seedance; el plan de la tarjeta lo tomó por contradicción y paró con «¿Qué modelo debe usarse?».
Esa pregunta contaba en el botón «Preguntas del lote (2)», pero la página no la enseñaba con el lote ya generando y
volvía sola al lote: el botón «no hacía nada».

- `segmentModel` (`segment-plan.ts`): «desde cero» usa siempre Seedance; el selector no puede contradecirlo.
- `lote.ts`: el botón cuenta exactamente las preguntas que enseña la página (`shownQuestion`), y las de cumplimiento
  se enseñan también con el lote generando.

## «Desde cero» es siempre Seedance, de punta a punta (05/12/2026, lotes 45 y 47)

Al crear la fila se veía «Clips con Seedance 2.5», pero el envío no mandaba modelo y el vídeo se guardaba con el de por
defecto (Genjutsu). El tablero enseñaba Genjutsu, el plan de la tarjeta guardaba Genjutsu en sus tramos y luego el clip
apartaba el vídeo («Volver a incluir») o el desglose fallaba una y otra vez («se contradicen»).

- `batches.ts`: un vídeo «desde cero» se guarda con `seedance_2_5`.
- `segmentModel`: en «desde cero» el modelo es Seedance sin mirar el selector ni lo que pida el plan.
- `desde-cero.ts`: un plan antiguo con otro modelo ya no para ni aparta el vídeo.
- Tablero: en «Cero» se ve «Seedance» fijo, sin selector.

Prueba: `tests/cero-siempre-seedance.test.ts`.

## Imagen bloqueada por personajes o marcas: se reescribe, no se repite igual (05/12/2026, lote 47 vídeo 15)

La tarjeta pedía dibujos de Elsa y Anna, Paw Patrol y Peppa Wutz. Higgsfield bloqueó la imagen por su filtro de
personajes con derechos y el lote la repitió tres veces con el mismo prompt hasta dejar el vídeo fuera. Como ya se hacía
con los clips (Hello Kitty, 04/12/2026): tras un bloqueo de la imagen se rehace el desglose con la indicación de describir
cada personaje solo por su aspecto, sin nombres ni marcas (`sanitizeFrameAfterBlock` en `lote.ts`), y se pide otra vez.

## La corrección del dueño ya no se pierde (05/12/2026, EisWerk 61 y PlusterMaler 14)

«Corregir y volver a generar» rechazaba la imagen y pedía el intento nuevo; si el desglose estaba desfasado, la
petición se borraba y el vídeo quedaba parado con «Las indicaciones del vídeo cambiaron; repite el desglose». La caja
volvía a pedirle la corrección. Ahora (`advanceOwnerRedo`) se rehace el desglose y la corrección sigue pendiente: el
barrido pide la imagen nueva en cuanto el desglose está listo.

## Método Wan aprobado: así se hace siempre «desde cero» con Wan 3.0 Prime (07/12/2026)

Emmanuel aprobó al 100 % los vídeos 264 («Vídeo 4») y 296 («Vídeo 15», lote 59) de MuffelGrün, hechos a mano con
Wan 3.0 Prime: «esta edición y generación de vídeo con Wan 3.0 Prime desde cero es exactamente lo que quiero; haz que la
aplicación funcione de la misma manera siempre». Desde ahora, todo vídeo `kind = 'desde_cero'` con
`clip_model = 'wan3_0_prime'` sigue ese método solo, para cualquier producto. Con Seedance no cambia nada.

**Imágenes**: igual que antes (una por escena, personas reales del país, Pinterest).

**Clips** (`buildDesdeCeroRequest`, `desde-cero.ts`), uno por toma o pareja:

- 720p, 9:16, `generate_audio: true`, **la toma + 1 s, mínimo 3 s** (`wanClipSeconds`; desde el 08/12/2026, vídeo 80).
  El prompt dice esa misma duración y que la acción dura exactamente lo que su toma, a la velocidad real.
- **Modo referencias**: `image_references` = imagen aprobada de la escena (siempre la primera) + fotos del producto
  (artículo y caja si se ven) + personas. Con referencia de vídeo, `video_references` = el tramo de la referencia con
  la acción de esa toma (`croppedReplicaMedia`), con los rótulos de la referencia difuminados y sin relleno congelado:
  si el tramo sin cortes dura menos de 2 s, la toma va sin vídeo. Sin referencia («Crear desde cero»), sin vídeo.
- `start_image` solo si la imagen aprobada basta (ni producto, ni personas, ni acción que copiar). Con `start_image`
  y sin la foto del producto, Wan inventó otro muñeco (clip de la caja del 296).
- Prompt (`wanSceneBlock` + `wanTimedAction`): «@Image1 … is the exact first frame and scene… keep the same room,
  people, clothes and positions»; «@ImageN show the exact product: keep it identical…»; «Video 1 shows only the
  action to copy (not its people, its room or its objects)»; y «This clip lasts D s» con tiempos: de 0 a la duración de
  la toma, la acción ya en movimiento (nunca la mano parada) y a su velocidad real; el resto, la reacción natural si en
  la toma salen personas o, si no, el estado final quieto; nunca otra acción ni la misma repetida.
- Audio: sin frase pedida, solo ambiente y, si salen personas, risas y reacciones cortas en el idioma del país
  (`wanAmbientAudio`, `wanLanguage`); con frase, la frase exacta. Nunca música ni texto.

**Montaje** (`edits.ts` → `metodoWan`; `montador/montar_auto.py` y `montador.py`):

- La ficha ya no empalma las tomas a la duración del plano: manda el clip de la primera toma como **gancho** y los
  demás como **cuerpos enteros** (`wanMethodClips`; una pareja antes/después entra una vez). `hookMs` = 3500.
- **Gancho** (`ventana_gancho`): ~3,5 s que acaban 0,3 s después de la revelación (el primer fotograma en que la
  composición ha cambiado el 60 % de lo que cambia en el clip: se destapan las cajas, aparece la estantería). Sin
  revelación clara, 3,5 s desde el movimiento.
- **Cuerpos** (`ventana_accion`): cada clip recortado a su acción, de 2,0 a 3,6 s: empieza cuando el movimiento ya
  está en marcha (actividad por encima del 35 % entre su suelo y su pico) y acaba 0,25 s después del último
  movimiento de la reacción. Se mide con la diferencia de fotogramas del montador (`gray_frames`, `motion_curves`),
  no con recortes fijos. Lo decidido queda en las notas del plan («Método Wan: gancho … cuerpos recortados …»).
- Canción con el drop al empezar el cuerpo (como en «Solo gancho»), CTA en los 2 últimos clips (`cta_dos_ultimos`)
  y `-movflags +faststart`.
- **Mezcla** (`build_wan_mix`): la canción llevada a su pico de siempre (0,94) ×2,6 y el sonido propio de cada clip
  (risas, voces) ×0,8 en su tramo, sumados y con `alimiter=limit=0.95`: la mezcla aprobada («la música más fuerte»),
  hecha dentro del montador y no encima de su salida. `audio_propio.py` y las voces de ElevenLabs no intervienen en
  este tipo (el clip ya trae su voz).

**Con vídeo de referencia, los mismos segundos que la referencia (08/12/2026, vídeo 80 de EisWerk)**: la regla del
04/12 («ajustar los mismos segundos») vale también en Wan. Con referencia, la ficha lleva `tomasReferencia` y en cada
clip `durationMs` (lo que dura su toma). El montador (`preparar_tomas_referencia`, `ventanas_tomas_referencia`)
recorta el gancho y cada cuerpo a esa duración exacta desde que arranca la acción (sin «revelación» y sin el mínimo de
2 s), el total es la duración de la referencia y los planos del montaje son los tramos (`planos_por_tramo`), así que el
CTA cae en el borde de las dos últimas tomas. El recorte a la acción de 2,0–3,6 s y el gancho de ~3,5 s hasta la
revelación siguen solo en «Crear desde cero» sin referencia (lo aprobado el 07/12, ficha del 296: gancho 3,5 s; caja
0,95–2,95; gestos 1,0–4,3, 1,0–4,6 y 1,3–4,8; total 15,9 s).

Pruebas: `tests/desde-cero-wan.test.ts` (modo referencias con foto del producto, vídeo de la acción, `start_image`,
duración, idioma, ficha de montaje) y `montador/test_montar_auto.py` (`MetodoWan`: recorte a la acción, gancho hasta
la revelación, mezcla y drop; `MetodoWanDeVerdad`: un montaje real con ffmpeg). La validación final sigue siendo un
vídeo real pasado por la app y revisado fotograma a fotograma (la hace el coordinador).

### Arreglos tras la prueba real del vídeo 297 (lote 60, MuffelGrün, 07/12/2026)

El coordinador regeneró el 296 con el método automático (vídeo 297) y no cumplía lo aprobado. Cambios, solo con Wan:

1. **Canción corta en bucle.** El montaje 537 falló («La canción se acaba antes que el vídeo con este desfase»: la
   canción 69 dura 14,5 s y el drop cae a 4,05 s). En el método Wan, si la canción no llega al final desde su desfase,
   se concatena consigo misma las veces necesarias (`song_in_loop`, como `song69x3.mp3` en lo aprobado) y queda
   `cancion_en_bucle` en el plan aplicado. En los demás tipos sigue fallando como antes.
2. **Una toma = un clip = un plano continuo.** Sin parejas antes/después: el desglose con Wan no las guarda
   (`toAnalysis(..., { wan })`, `wanDesgloseRules`), las de desgloses ya hechos se quitan al leer las tomas
   (`multiShotsOf` → `withoutPairs`) y el clip nunca lleva `PAIR_SHOT_BLOCK` («This must be a clearly edited
   sequence…»). El prompt quita cualquier frase de cortes o secuencias (`withoutCuts`) y exige `WAN_ONE_SHOT`: un solo
   plano continuo de cámara, sin cortes ni cambios de ángulo.
3. **`video_references` solo con la acción concreta y sin cortes.** El desglose marca `actionFromReference` solo si
   la toma copia un gesto concreto de SU toma de la referencia (presionar la cabeza → levanta las manos → risas). El
   gancho (toma 0) y las tomas sin esa marca (caja, apertura, revelación, ambiente) van sin vídeo. El tramo empieza en
   la toma y acaba en el primer corte de `cuts_ms` que haya dentro (`cutFreeRange`): nunca cruza un corte, porque Wan
   copia los cortes del vídeo que recibe.
4. **Las cajas son las del producto.** Si la toma habla de cajas, una estantería o cajas apiladas
   (`withProductBoxes`), va la foto de la caja del producto (imagen y clip) aunque el desglose no marcara
   `packagingVisible`, y el prompt dice que toda caja de la escena es esa caja exacta y que una estantería está llena
   de ellas, nunca cajas genéricas o marrones.

Pruebas: `tests/desde-cero-wan.test.ts` («Arreglos del vídeo 297») y `montador/test_montar_auto.py`
(`test_cuantas_veces_se_repite_la_cancion`, `test_cancion_corta_se_repite_en_bucle_y_no_falla`,
`test_sin_metodo_wan_una_cancion_corta_sigue_fallando`).

### Arreglos del vídeo 80 (lote 63, EisWerk, 08/12/2026): «tal cual» con referencia

El vídeo salió de 21,5 s con una referencia de 13,075 s, el gancho se cortaba antes de coger la caja, las escenas iban
lentas, se repetían movimientos y un clip traía los rótulos de la referencia con los del montaje encima. Cambios:

1. **Duración y cortes iguales a la referencia** (ver arriba): el montaje recorta cada clip a su toma desde que empieza
   la acción. Reproducido en local con los clips del vídeo 80: 13,08 s, cortes en 3,833 / 5,167 / 6,167 / 7,0 / 8,333 /
   9,292 / 10,625 s y el gancho (1,17–5,0 s del clip) llega a meter la caja en el carro y levantarla a cámara.
2. **Una sola duración para Wan**: `wanClipSeconds`, `wanTimedAction` y el contrato dicen lo mismo; las tomas cortas no
   se alargan a 2 s; del `videoPrompt` del desglose se quitan las frases de otra duración o de relleno
   (`withoutClipLength`) y el desglose ya no las escribe; la reacción con risas solo si en la toma salen personas.
3. **Cortes exactos**: la verificación de tomas recibe candidatos de ffmpeg con umbral 0,15 (antes 0,30: solo veía 2 de
   7 cortes) y cada corte se coloca en el fotograma con más cambio de escena a ≤ 0,5 s (`sceneScores`, `refineCuts`),
   no en la rejilla de 0,5 s. Cada clip de Wan lleva solo el segmento de su toma: se quita el plan con las 8 tomas que
   los desgloses pegaban en cada `videoPrompt` (`withoutCardPlan`) y van las órdenes de la tarjeta una vez.
4. **Sin rótulos de la referencia**: la verificación devuelve las franjas con texto superpuesto de cada toma
   (`referenceTakes[].rotulos`) y el tramo que recibe Wan las lleva difuminadas (`blurBandsFilter`). Los desgloses
   anteriores no tienen franjas: con ellos el tramo va sin difuminar.

Pruebas: `tests/desde-cero-tal-cual.test.ts`, `tests/desde-cero-wan.test.ts` y `montador/test_montar_auto.py`
(`test_tomas_de_la_referencia_*`, `test_escenas_salida_por_tramo_no_cuenta_cortes_internos`).

## Envíos concurrentes y desgloses acotados — 09/12/2026

Solo para `desde_cero`: autopilot y lote reservan todas las imágenes de escena disponibles,
tras su aprobación todos los clips, y los Topaz disponibles, sin esperar a terminar un trabajo
hermano. El lote mantiene `AUTO_PARALLEL = 12`, contando generaciones únicas activas (no vídeos
ni imágenes compartidas entre tomas). `generationLock`, rondas, aprobaciones y reconciliación
siguen en el núcleo: permitir distintos tipos `frame:N`/`clip:N` no permite duplicar uno de ellos.
Los workers de envío atienden hasta 12 trabajos y los de descarga 4. Las peticiones se preparan
y reservan sucesivamente; el render del proveedor se ejecuta en paralelo.

Los registros `.tiempos-desde-cero.txt` muestran dos problemas diferentes. La serialización
explica los minutos acumulados por escena. Los huecos de horas de 298, 299 y 314 incluyen
numerosos `not_sent` y reconciliaciones de diez minutos («Higgsfield no llegó a recibir la
petición»), y en 299/314 cambio de cuenta por saldo; no acreditan una barrera de aprobación
de todo el lote. El código ya comprueba la aprobación por vídeo. Ahora un envío incierto
solo retiene su propia generación, y tres ausencias consecutivas confirmadas, aunque no
traigan detalle `raw`, dejan una pregunta en ese vídeo. Nunca se repite un `unknown`.

`insertAnalysis`, bajo `analysisLock`, reutiliza un desglose hecho para la misma tarjeta.
Las reparaciones internas no son cambios del dueño y no invalidan el resultado ni reinician
el contador. Si no hay resultado válido, permite tres intentos por encargo y luego conserva
UNA parada/pregunta de regla 5. Responderla reinicia el contador mediante una marca persistida
sin modificar el encargo; una modificación real de idea, nota, referencia, variante, avatar,
modelo o respuesta abre un encargo distinto. No se rechaza ni sustituye ninguna imagen aprobada.
El límite común se aplica al lote, autopilot y vigilante, incluidos reinicios del worker.

El agente Mac ya renueva su reserva cada minuto y admite cuatro llamadas; no se ha cambiado.
Faltaba la señal equivalente en `video_analyses`: un desglose puede encadenar varias llamadas
de hasta veinte minutos y el vigilante lo declaraba sin avance a los treinta. El ejecutor
ahora renueva `updatedAt` durante su primera hora, y siempre limpia el temporizador al salir.
Después deja de renovar para que una promesa colgada siga siendo recuperable por el vigilante.

Regresiones en `tests/flujo-automatico.test.ts`: siete escenas simultáneas, avances repetidos
sin duplicados, Topaz antes del montaje, hermano atascado con lote en revisión, reutilización
de desglose y límite persistente. `tests/desde-cero-policy.test.ts` fija la identidad del
encargo, los cambios reales y las ausencias de envío. Las pruebas no sustituyen la revisión
de un vídeo real en producción.

Previsión con proveedor y Mac disponibles y sin reintentos: aproximadamente 15–30 minutos
para siete escenas, más lo que tarde el dueño en revisar las imágenes. Depende del desglose,
Pinterest, carga de las colas y montaje; el render de siete clips de 3–6 minutos pasa de
21–42 minutos en serie a aproximadamente 3–6 minutos, más envío y descarga. No es una medición
posterior al cambio ni una garantía frente a falta de saldo o caída del proveedor.

Validación local de este cambio: `npx tsc --noEmit` correcto. Los seis archivos de pruebas
unitarias de desde cero pasan (93 pruebas) con configuración temporal sin arranque de PostgreSQL.
`npx vitest run` completo se ha intentado, pero el entorno restringido rechaza `listen` en
`127.0.0.1` (`EPERM`) al buscar puerto para PostgreSQL embebido, antes de ejecutar pruebas.
Las regresiones de integración quedan pendientes de ejecución en un entorno que permita ese
puerto; no se declara la suite completa verde ni la validación audiovisual terminada.

## Aprende de bellyjet_com (Emmanuel, 18/12/2026)

El desglose de «Desde cero» recibe la regla `estilo-desde-cero` (editable en Reglas) y las hojas de fotogramas de los dos
reels más vistos de esa cuenta (`reglas/estilo-desde-cero/`). Mandan, por este orden: la idea del dueño, los cortes del vídeo
de referencia si lo hay y esta regla para lo que quede abierto. Estudio completo: `docs/estilo-desde-cero-bellyjet.md`.
No cambia modelos ni añade generaciones. Los demás tipos de vídeo no la reciben.

## Una imagen por escenario y solo el concepto — 18/12/2026

Orden de Emmanuel (EisWerk, vídeo 151, lote 177; la app sacó 8 imágenes, una por corte, y copió el jardín y el selfie
de un anuncio de juguetes para perros). Sustituye al reparto por encuadre del 05/12/2026:

- **Una imagen por escenario, no por acción.** Cada toma lleva `sitio` («mcdonalds», «casa»); las del mismo sitio
  comparten escena aunque cambie el encuadre o se vuelva más tarde (`escenasPorSitio`, `normalizeScenes`).
- **Es el primer segundo del escenario:** llegando en coche, la máquina vacía.
- **Clips:** la primera toma del escenario arranca de esa imagen. Las demás la llevan como referencia del sitio, la luz,
  las personas y el producto, con su propio encuadre (`SCENARIO_REFERENCE`); nunca como `start_image`.
- **«Adapta el concepto» = solo la idea.** Después, nuestro producto en su uso real (`desdeCeroInstructions`,
  `CONCEPTO_SOLO` en `card-plan.ts`).

Los desgloses anteriores, sin `sitio`, se quedan como estaban. Pruebas: `tests/desde-cero-escenas.test.ts`.

## Una imagen por lugar físico y ritmo con referencia lenta (19/12/2026)

Caso: vídeo 567 de WimpernSchwung. La referencia pasa entera en un salón y salieron tres imágenes: un macro del ojo, un
tocador que no existe en la referencia y el salón. El desglose ponía un `sitio` por encuadre.

- La verificación de la referencia devuelve ahora `lugar` por toma (el lugar físico).
- `lugaresCambiados` compara los `sitio` del desglose con esos lugares. Si no cuadran, se pide el desglose una vez más con
  el fallo concreto y, si sigue igual, `conLugaresDeLaReferencia` impone el lugar de la referencia.
- Un lugar distinto solo vale con `sitioPedido`, unas palabras literales del dueño. Al pedir solo el concepto, los lugares
  los pone su idea.
- `ritmoDeTomas`: con más de 2 s por toma de media, gancho ≤ 3,5 s, tomas ≤ 2 s y última ≤ 2,4 s, sin cortar frases. El
  clip recibe la misma duración que usará el montaje.

## Una historia por lugar (Muse, 20/12/2026)

Los desgloses nuevos de «Desde cero» con Muse llevan `historia: true`. Cada lugar tiene una imagen y comparte clip aunque se vuelva a él. Un gancho largo puede ir aparte. Si el material no cabe en 15 s con la holgura mínima, se reparte entre clips equilibrados.

Sin referencia o si se pide solo el concepto, la idea marca 8–10 planos en 10–14 s. Las tomas verificadas de la referencia quedan como información en `conceptTakes`. En los demás casos se conservan sus planos y segundos. El montaje ajusta cada ventana a los cortes reales, sincroniza el efecto del producto con la música y reserva los dos últimos planos para el CTA. Las correcciones por segundos pueden sustituir un plano sin regenerar sus vecinos.

## Lote 189 · Cámara, cortes y sonido (20/12/2026)

Cada clip de historia recibe solo las órdenes de los segmentos que solapa y las que ningún segmento reclama. El cuerpo arranca en su primer plano. Las personas siguen rápidas y el acercamiento es suave, hasta un 10 % por toma, con mano y entorno visibles. Sin medición fiable de zoom, el montaje limita a 1,15× las tomas cuyo prompt pide acercamiento.

Al remontar, incluso con ventanas guardadas, se reparte cada archivo sin solapar tiempo fuente. Se priorizan golpe, voz y ajuste al tiempo previsto. Se buscan huecos entre cortes reales y se descartan tomas opcionales si no caben 0,4 s. Se conservan inicio, final, voz y golpe. Los tramos resultantes determinan tiempos, rótulos, CTA en los dos últimos planos y sincronización musical.

El compresor recibe silencio tras la última voz hasta el final de la canción. Antes de guardar, se rechaza el MP4 si el audio acaba más de 300 ms antes que la imagen.
