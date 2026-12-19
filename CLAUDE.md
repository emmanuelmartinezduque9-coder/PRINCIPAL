# Instrucciones para agentes

- Lee `README.md` y `docs/` antes de empezar.
- No modifiques el repositorio `finanzas-tiendas` (ni su base de datos) desde este proyecto salvo
  petición expresa del dueño. De Finanzas solo se leen datos.
- Nunca guardes secretos en el repositorio.
- Apunta las decisiones de diseño en `docs/`.

## Regla fija del dueño: una sola puerta para el código (Emmanuel, 29/11/2026)

Varios chats y Codex publicando a la vez en `main` se pisaban y estropeaban lo que ya funcionaba. Desde ahora:

- **Nadie publica directamente en `main`** (GitHub lo bloquea: `main` está protegida y solo acepta cambios con las
  comprobaciones «Tipos y pruebas» e «Imagen de Railway y montador» en verde). Cada chat o Codex trabaja en su rama
  (`git worktree` aparte, nunca en la carpeta principal) y abre un pull request con lo que cambia y cómo lo probó.
- **Solo el chat coordinador (PRINCIPAL LOCAL) integra**: revisa el PR, comprueba que no rompe nada aprobado y lo
  fusiona. Railway publica al entrar en `main`.
- **Banco de casos aprobados** (`casos-aprobados/`): todo cambio que toque imagen, clip, montaje, canción, doblaje o
  notas tiene que seguir pasando esos casos antes de entrar.
- **Un chat por parte a la vez** (imagen, clip, montaje, doblaje…). Si otro chat ya trabaja en esos archivos, se
  espera o se le escribe; no se toca lo mismo en paralelo.
- **Nada es «hecho» sin un vídeo real**: un arreglo de generación o montaje se da por terminado solo cuando un vídeo
  real ha pasado por la aplicación y se ha revisado fotograma a fotograma contra la instrucción de la tarjeta.

## Reglas fijas del flujo de vídeos (Emmanuel, 23/11/2026) — no se negocian

Emmanuel no lee análisis ni avisos: para eso están las reglas del motor (`reglas/`,
`docs/reglas-motor-del-dueno.md`). Cualquier cambio en vídeos o lotes tiene que cumplir esto:

1. **Flujo automático de principio a fin.** Referencia → desglose → imagen → clip → montaje se
   encadenan solos (`src/server/videos/autopilot.ts` para el vídeo suelto, `lote.ts` para el lote),
   sin cotizar ni estimar precios antes de generar (orden expresa del 03/12/2026). No hay
   presupuesto previo del lote; la falta de saldo solo para si Higgsfield rechaza el envío.
   El gasto real se registra después y se mantienen las rondas.
2. **Sin avisos.** Los «riesgos» del desglose son instrucciones internas que el motor aplica en los
   prompts: nunca se pintan como tarjetas ni paran nada (como mucho, plegados en «Detalles técnicos»).
3. **Sin botones de confirmar generación.** Nada de «Generar N imágenes · Esto cuesta X créditos»,
   «Generar clip», «Hacer el desglose», «Montar» o «Confirmar y generar» en el camino normal.
4. **Un solo frame por vídeo, siempre** (orden de Emmanuel, 25/11/2026; anula la del 24/11 de un frame por sitio).
   El frame es la apertura. Cada **entorno que ocupa varios clips** (p. ej., empieza en el súper y desde el 4.º
   clip hay varios en un salón) lleva una o varias **imágenes de referencia** de ese entorno dentro del único clip del vídeo,
   nunca otro frame. Las tomas cortas de un sitio propio (1 s sacando algo de la nevera) no llevan referencia: el
   prompt del clip pide cambiar su diseño o lo de dentro y conserva la acción y el sitio. Más candidatas de frame
   solo si él lo pide en la tarjeta (`videos.frame_count`) o en el lote (`batches.frame_count`).
   Excepción con consentimiento expreso de Emmanuel, 05/12/2026, precisada el 18/12/2026: «desde cero» lleva **una imagen por escenario** (todo el McDonald's una, toda la casa otra), nunca una por acción, y es el primer segundo de ese escenario. «Adapta el concepto» es solo la idea, no las escenas de la referencia. Ver docs/desde-cero.md.
5. **Solo preguntas obligatorias.** Se para únicamente con **una** pregunta concreta que solo él puede
   decidir (avatar obligatorio sin elegir, variante, canción, falta la foto del artículo, no hay
   saldo al enviar, Higgsfield sin conectar, un fallo que no se repite solo porque cuesta)
   y sigue solo en cuanto responde. Nunca preguntas por preguntar ni riesgos.
6. La única parada rutinaria es mirar la imagen (regla 2 del motor: «tras la aprobación visual,
   clips y ediciones sin otra ronda»). **Rechazar es corregir** (orden de Emmanuel, 29/11/2026; sustituye a «un
   rechazo se regenera solo dentro de sus rondas»): cada imagen o clip se genera una vez y se le enseña; si la
   rechaza, escribe la corrección en la caja «¿Qué corrijo?» y sale un solo intento nuevo con esa corrección. Nada
   se regenera a sus espaldas tras un rechazo suyo, y los demás vídeos del lote siguen hasta el final.

Las pruebas `tests/flujo-automatico.test.ts` fijan estas reglas: si una cambia, falla.

## Regla fija del dueño: localización al país del producto (24/11/2026)

La automatización tiene siempre presentes **el producto y el país al que va dirigido**. Todo lo de la
referencia que sea de otro país se adapta solo a su equivalente más conocido allí, aunque la tarjeta no
lo pida: lugares (USA → Berlin; «in den USA» → «in Berlin»), tiendas (Target → Action, Walmart/Costco →
Kaufland, supermercado → Lidl), moneda ($12.99 → 12,99 €), calles, matrículas, carteles, banderas y
marcas locales. Lo que ponga la tarjeta manda. Es un paso central: el desglose saca `localization` y la
usan imagen, Pinterest, clip, rótulos y doblaje (`src/server/videos/localization.ts`,
`reglas/localizacion-por-pais.md`, `tests/localizacion.test.ts`). No lo quites sin una orden suya.

## Regla fija del dueño: cada toma conserva su sitio (Emmanuel, 24/11/2026)

El defecto que más le molestaba en Codex. En las réplicas con Genjutsu o Wan (el vídeo fuente manda):

- Cada toma de la referencia tiene su sitio y su acción, y se respetan. Si una toma es «sacar algo de la
  nevera», la nevera se queda (puede cambiar lo de dentro, el color o el estilo); nunca se pone el salón
  del resto del vídeo y se saca algo de la nada.
- Una referencia de entorno que suba él (p. ej. un supermercado) solo vale para las tomas que en la
  referencia pasan en ese tipo de sitio. Las demás buscan su propio entorno en Pinterest, localizado al
  país de destino (calles de Berlín…). Caso real del lote 6: un FalterPfote con súper y calle salió
  entero en el súper.
- **Nunca clip por clip** (orden de Emmanuel, 25/11/2026): **un solo clip por vídeo**, un Motion Transfer con el
  vídeo fuente entero desde su único frame de apertura, y su Topaz. Nada de tramos por sitio ni por toma, ni
  empalmes de clips. El desglose sigue sacando los sitios (`places`) para escribir el prompt: los entornos de
  varios clips llevan sus fotos de referencia (Pinterest o la suya) en ese mismo clip y las tomas cortas se
  describen en el prompt. Código: `src/server/videos/tramos.ts`; diseño en `docs/sitios-de-la-referencia.md`;
  pruebas en `tests/flujo-automatico.test.ts` y `tests/tramos.test.ts`.
- **La imagen que él elige o sube a mano manda** (25/11/2026, vídeo 35 del lote 10): no se busca en Pinterest
  para ese entorno, se rotula como suya y en el resultado tiene que verse que el fondo es su imagen, conservando
  todo lo que tiene dentro.

## Regla fija del dueño: referencias de Pinterest (no olvidar)

- **Toda imagen inicial (Nano Banana) lleva SIEMPRE fotos reales de Pinterest como referencia**, también
  al regenerar una imagen rechazada. Solo si el dueño pone una referencia de entorno a mano en el vídeo o
  la tarjeta, no se busca. Lo pidió tres veces (22 y 23/11/2026).
- **Orden vigente (24/11/2026, orden expresa de Emmanuel; sustituye a la del 23/11 de usar solo el banco):**
  toda imagen inicial busca en Pinterest lo que pide la escena (el desglose, la tienda, el tipo de producto, el
  país) con sus filtros: fotos de alta calidad y realistas hechas con iPhone, verticales y orgánicas (de
  usuario); nada cuadrado ni horizontal, de cámara profesional, de estudio, de stock, render ni retocado.
  Los filtros van en las consultas, en el corte por medidas (`phoneShapedFirst`: alto/ancho ≥ 1,2 y lado
  largo ≥ 1000 px) y en la elección con visión. `BANK_ONLY = false` en `pinterest.ts`. El banco
  (`reference_bank`) solo es respaldo si Pinterest no da nada válido, y queda en el registro
  («se usa el banco de respaldo»). Con una tienda o un lugar concreto (dm, Sephora, Lidl…) se busca su
  interior en el país del producto (`scene.namedPlace`), con la redacción de tienda del método aprobado,
  y sin respaldo del banco.
- Está en código, no solo en texto: `src/server/videos/pinterest.ts` (búsqueda, elección con visión,
  almacén), `frame.ts` (la imagen no se pide sin ellas) y `reglas/referencias-pinterest.md` (qué buscar
  según la escena). No lo quites ni lo hagas opcional sin una orden expresa del dueño.
- **Lo que ya funcionaba en Codex (`/Volumes/T7/AUTOMATIZACION SEGA`) se copia tal cual y después se mejora.** Nunca se rehace desde cero ni se «compara»: prompts, skills de Nano Banana, referencias, montaje.

## Regla fija del dueño: delegar en Codex lo que consume (Emmanuel, 24–25/11/2026)

Todos los chats de este proyecto tienen Codex conectado (plugin `codex@openai-codex` y CLI
`~/.local/npm-global/bin/codex`, con el ChatGPT de Emmanuel) y **delegan en él por defecto** lo que
gasta mucho, para que el plan de Claude dure y el coordinador quede libre:

- **A Codex:** la ejecución. Programas del móvil, código acotado, revisiones de código (`/codex:review`
  antes de publicar cambios grandes), búsquedas largas en `/Volumes/T7/AUTOMATIZACION SEGA` y tareas
  mecánicas (subagente `codex:codex-rescue` o `codex exec --sandbox workspace-write -C <dir> -o <salida.md> "<tarea>"`).
- **A Claude:** la gestión, las decisiones, el diseño de la web, las conexiones y la revisión final de lo
  que entrega Codex. Lo de Codex se comprueba antes de decir «hecho».
- Al informar, decir qué se mandó a Codex.

## Reglas fijas del dueño: marcas de terceros y reglas nuevas (Emmanuel, 25/11/2026)

- **Marketing orgánico: se permite nombrar y mostrar marcas, tiendas, películas y personajes de terceros.** Se
  conservan en rótulos, imágenes y clips (Aldi, Lidl, el Grinch en la tele, un peluche). Solo se cambia el producto
  que vende la referencia por el suyo. Si Higgsfield bloquea un intento concreto, se reescribe ese intento y se le
  dice, sin convertirlo en regla.
- **Nunca se crea, amplía ni generaliza una regla sin su consentimiento expreso.** Una corrección suya vale para su
  caso; si parece que debería ser general, se le pregunta antes en una frase. Vale también para lo que se encargue a
  otros chats y a Codex. (Origen: su queja por un rótulo con Harry Potter se convirtió sin preguntarle en «nunca
  marcas de terceros» y estropeó el lote 10.)

## Regla fija del dueño: el entorno tiene que tener sentido (Emmanuel, 26/11/2026)

Cada toma conserva el TIPO de sitio de la referencia, porque es el ángulo que vende: una oficina pasa a otra oficina
distinta y localizada, nunca a un supermercado. Una indicación de sitio («que sea en Lidl») y una imagen de referencia de
entorno solo valen para las tomas de ese mismo tipo de sitio. Caso real: HaarZauber 47, lote 10. Código: desglose
(`analysis.ts`, sitios) y clip (`wholeVideoPreamble` en `clip.ts`).

## Regla fija del dueño: la variante elegida en todo el vídeo (Emmanuel, 26/11/2026)

Si elige una variante (p. ej. la amarilla y la referencia es la máquina rosa), esa variante sale en TODO el vídeo, en
todas las tomas y hasta el último fotograma; el producto o el color de la referencia no aparece nunca. Cada clip lleva
una frase fija que lo exige (`productEverywhere` en `src/server/videos/clip.ts`, prueba en `tests/clip-sitios.test.ts`).

## Regla fija del dueño: la tele encendida en los salones navideños (Emmanuel, 26/11/2026)

En toda escena de salón navideño (imagen inicial y clip), si hay una televisión, va ENCENDIDA con una película de
Navidad reconocible (El Grinch o Solo en casa, «Kevin – Allein zu Haus» en Alemania), con su luz en la habitación;
nunca apagada. Si Higgsfield bloquea al personaje, ese intento se repite con una escena navideña genérica en la
pantalla, sin parar nada. Si la imagen que él sube ya trae algo en la pantalla, se queda lo suyo. Caso real: EisWerk
vídeo 24 del lote 12.

## Regla fija del dueño: doblajes con ElevenLabs, nunca con Higgsfield (Emmanuel, 27/11/2026)

**JAMÁS se gastan créditos de Higgsfield en traducciones o doblajes** (modelo `dubbing` / «Video Translation»).
El doblaje del diálogo va con ElevenLabs Dubbing (clave `ELEVENLABS_API_KEY`, autorizada por él). `submitDubbing` de
Higgsfield está bloqueado en `src/connectors/higgsfield/adapter.ts`. Caso real: vídeo 83 de KreuzKapuze, tres doblajes
de Higgsfield (198 créditos por 21 s) porque la comprobación final reintentaba sola.

## Regla fija del dueño: desde cero con referencia (Emmanuel, 04/12/2026)

Nota del 19/12/2026. El modelo por defecto ahora es Muse Video 2.0. Se conserva el método escena por escena.

«cada vez que elija este tipo de vídeos desde cero con vídeo de referencia: solo tiene que desglosar el vídeo de referencia toma por toma con la duración de cada una SIEMPRE, y simplemente en base a lo que yo pida ajustar los mismos segundos y darle un prompt a Seedance con la skill de Seedance, que son los prompts escena por escena, describiendo y adaptándolo a la petición que yo haya pedido. Tiene que funcionar para cualquier persona que use la app.»

Aplicación: `src/server/videos/analysis.ts`, `desde-cero.ts`, `tomas.ts`, `src/server/media/ffmpeg.ts`.
Prompts: `reglas/video-seedance.md`. Flujo y contrato: `docs/desde-cero.md`. Pruebas: `tests/desde-cero.test.ts`.
Precisión del 19/12/2026 (vídeo 567 de WimpernSchwung: «todo el video completo es con el mismo escenario y generó 3
imágenes», «que tenga el ritmo y edición de la cuenta de referencia»): una imagen por **lugar físico**. Un primer plano o
un macro no es otro lugar y, con referencia, nunca se añade un lugar que no salga en ella salvo que él lo escriba
(`lugaresCambiados` en `tomas.ts`). Si la referencia es lenta (más de 2 s por toma de media), se conservan sus tomas y su
orden, pero se montan al ritmo de `reglas/estilo-desde-cero.md` (`ritmoDeTomas`); si es rápida, o él fija segundos, sus
duraciones exactas. Pruebas: `tests/lugares-y-ritmo.test.ts`.
Verificación visual previa obligatoria, duraciones deterministas y cortes guardados; sin referencia no cambia el flujo.

## Regla fija del dueño: mismos assets en toda cuenta de Higgsfield (Emmanuel, 16/12/2026)

«cualquier nueva cuenta que se agregue […] debe tener los mismos assets de producto. Cuando se vaya a generar un producto,
debe de tener los embalajes y todos para que las imágenes salgan bien.»

Las fotos del producto (artículo, variantes, embalaje, marca…) se guardan en la app, nunca en una cuenta. La cuenta que se
use, también una recién agregada, recibe las mismas antes de generar (`ensureMedia`), y al cambiar de cuenta se olvida lo
subido a la anterior (`forgetUploads`). Pruebas: `tests/video-frame.test.ts` y `tests/higgsfield-compartidas.test.ts`.

«que quede como una regla fija para las cuentas nuevas de […] los materiales […] que necesita cada vez que comienza una
nueva cuenta.» Materiales que toda cuenta recibe sola, sin copiar nada a mano y sin perder lo ya generado:

1. Foto del artículo y de la variante elegida.
2. Embalaje de esa variante (o la caja del producto) y la marca.
3. Avatar, entorno, fotos de Pinterest y fotogramas de la referencia.
4. Vídeo de referencia, desde el original guardado en la app, también en las copias.
5. Imagen aprobada y clips ya hechos en otra cuenta (`portableRequest`).
6. Referencia de Wan ya limpia de rótulos: se trae la pagada, no se vuelve a pagar (`cleanAccountFor`).

Un identificador de Higgsfield guardado de otra cuenta nunca se cita tal cual. Al quedarse sin saldo, el lote sigue solo con
la cuenta que tenga créditos; solo se para si ninguna tiene. Pruebas: `tests/materiales-cuenta-nueva.test.ts`.

## Regla fija del dueño: Muse Video 2.0 por defecto y Seedance 2.5 en el baúl (Emmanuel, 19/12/2026)

«usa por defecto Muse 2.0 y añade esta nueva regla. Cada vez que se vaya a usar Seedance 2.5, primero me lo tienes que preguntar siempre. Como si Seedance 2.5 estuviera metido en un baúl. Solamente en casos de emergencia. Nunca se utiliza Seedance 2.5 en ninguna automatización. Pon por defecto Muse 2.0.»

Se aplica a todos los tipos, la biblioteca y las copias en `src/lib/clip-models.ts`, `src/server/videos/batches.ts`,
`batch-draft.ts`, `clip.ts`, `desde-cero.ts` y `segment-plan.ts`. El selector pide confirmación y `lote.ts`
reserva la pregunta al dueño. La puerta de envío de `src/server/videos/seedance.ts` comprueba la decisión de ese
vídeo, incluida la limpieza. Ver `docs/muse-por-defecto.md` y `tests/muse-por-defecto.test.ts`.
