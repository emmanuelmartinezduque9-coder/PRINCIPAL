# Adaptar a otra cuenta (diseño)

Orden de Emmanuel del 03/12/2026: seleccionar un vídeo o concepto existente, elegir una cuenta y una variante de
destino, y obtener una adaptación coherente que conserve lo que hace funcionar al original (gancho, acciones,
contraste, revelado, orden y ritmo). No es un generador que cambie el nombre del producto en un prompt.

Evidencia de la automatización original: `docs/investigaciones/adaptacion-original.md` (citas `archivo:línea`).

## Qué es «cuenta», «concepto», «versión» y «clip» en esta app

- **Cuenta** = producto (`products`, con `instagram_account`/`facebook_account`) o una fila `social_accounts`
  propia con `product_id`. El destino se elige como producto (+ variante).
- **Concepto** = un vídeo ya existente en la app (`videos`) de cualquier producto del usuario.
- **Versión** = el estado aprobado de ese vídeo en el momento de elegirlo: su último desglose `done`
  (`video_analyses`), la imagen aprobada (`approvedFrameResultId`), el clip aprobado y su Topaz, la edición
  `hecho` (`edit_runs`) y los prompts enviados (`generations.request`). No hay número de versión: se congela una
  **instantánea inmutable** con el id de cada pieza y su hash.
- **Clip/toma** = cada tramo del vídeo (`frame`/`clip` principal y `frame:N`/`clip:N` de los sitios) o, en
  `desde_cero`, cada toma del plan. Un vídeo tiene **un solo clip de proveedor** por regla del dueño (25/11); las
  tomas narrativas se adaptan todas, pero no implican una llamada al proveedor por toma.

## Origen correcto (lo que en el original era `prompt.copiar_de = {cuenta, concepto, clip}`)

Referencia = **vídeo de origen + instantánea + tramo/toma + su prompt real enviado**. Nunca se busca por nombre ni
por plantilla (lección 04/09: el «1,2,3» de tres chicas en un salón se cambió por la plantilla genérica de dos
empleados en tienda porque el nombre coincidía).

- Se resuelven **todos** los tramos del vídeo de origen, en su orden, incluidos los reutilizados (`clip:N` que
  apuntan al mismo sitio). Se adapta exactamente la secuencia elegida; **no** se añaden alternativas como clips
  consecutivos (bug comprobado de `adaptar.py:88-95` del original).
- Se copia el prompt exacto de cada tramo (`generations.request` del resultado aprobado), su imagen aprobada, su
  vídeo fuente, su modelo y sus parámetros efectivos. Ese prompt es el **punto de partida**: el desglose lo
  transforma conscientemente (no se conserva lo incompatible con el producto de destino).
- El vídeo de origen **no se toca**. La adaptación es un vídeo nuevo en el lote de destino con vínculo a su
  procedencia (`videos.adapted_from`).

## Las cuatro operaciones

Se decide en código antes del desglose (`operacionDeAdaptacion`), y el dueño puede cambiarla en la tarjeta:

1. `misma_cuenta_otro_mercado`: mismo producto y misma variante, otra cuenta o país. Se conserva la mecánica y,
   si la imagen aprobada sirve, se reutiliza; cambian identidad comercial, idioma, textos y lugares localizados.
2. `otra_variante`: mismo producto, otra variante. Artículo y embalaje **exactos** de la variante elegida en
   **todas** las apariciones (mano, expositor, desembalaje, demostración). Nunca recolorear una caja genérica.
3. `otro_producto`: se conserva la **función narrativa**; la demostración se reconstruye con el funcionamiento
   real del producto de destino (almohada→cepillo HaarZauber: el cepillo se usa y se ve la melena entera
   peinada; la persona del fondo sigue con el problema).
4. `idea_nueva`: se conservan las partes pedidas y las instrucciones nuevas se convierten en acciones visibles.

## Mecánica antes de los prompts

El desglose de una adaptación saca un bloque `mecanica` aparte:
`atencion`, `expectativa`, `problema`, `quienProblema`, `quienSolucion`, `oculto`, `accionRevelado`,
`resultadoVisible`, `ordenImprescindible`, `simultaneidad`, `circunstancial[]`,
y un **mapa por toma**: `origen → funcion → equivalenteDestino → estadoInicial → accion → resultadoVisible`.
Cada requisito se guarda con su procedencia (`expreso` con la cita literal de la nota del dueño, o `inferido`) y
el tramo, la referencia, el prompt y la comprobación que lo cubren. Una inferencia nunca se presenta como orden.

### «1,2,3» (plantilla `ADAPTACIONES_PROMPT.md` del original)
Tres números, cada uno con un movimiento completo de subir y bajar la cobertura; producto oculto en los tres
(ni borde, sombra ni reflejo); frase final; revelado al terminarla (o en el momento que pida la nota, que queda
registrado); se revela el producto o embalaje exacto de destino; continuidad física. Alemán: «Eins… Zwei…
Drei…» y «Mal sehen, wie es geworden ist.». Gancho ≤ 6 s **solo** para cuenta atrás/«1,2,3». El frame empieza
con el producto completamente cubierto (la imagen no muestra el producto).

## Imagen y vídeo separados

- El prompt de **imagen** crea la escena inicial adaptada desde la imagen aprobada del origen como composición
  (papel `composicion`), con personas del avatar de destino y fondo/producto del destino.
- El prompt de **vídeo** conserva esa imagen ya aprobada y la anima. «Preserve the exact people/background» se
  refiere a la imagen aprobada de ESTA generación, nunca al vídeo ajeno.

## Referencias con papel explícito

Papeles: `composicion`, `identidad` (por persona), `articulo`, `embalaje`, `funcionamiento`, `entorno`,
`realismo`. La identidad sale **solo** del avatar asignado a esa persona; una foto de realismo o de entorno no
aporta caras. Si el dueño aporta un fondo, Pinterest se desactiva para ese tramo. El **manifiesto final es la
única fuente de índices**: primero se fijan archivos y papeles, después se compila el prompt. El validador
(`checkAdaptationPrompt`) bloquea: índices inexistentes, papel distinto al del adjunto, persona sin identidad,
producto/embalaje de otra variante, conservar y sustituir la misma persona/entorno a la vez, ids o nombres de la
cuenta de origen, marcadores sin resolver.

## Modelo

Se conserva el elegido por el dueño en la tarjeta (o el del origen si no elige). Motion Transfer solo si los
movimientos sirven al producto de destino (operaciones 1 y 2); en 3/4 con Motion Transfer elegido y una
demostración incompatible, el lote pregunta antes de gastar (una pregunta, nunca cambio silencioso).

## Edición

Referencia de generación ≠ referencia de edición (si está vacía, hereda la de generación). Textos del origen no se
arrastran si ya no corresponden (marca, producto, promesas). Cuerpo manual manda; en automático, cuerpo de la
cuenta de destino y nunca la demostración del producto de origen. Canción explícita manda; si se conserva la del
origen, se recupera **esa** canción (`songId` del origen), nunca la última de la biblioteca.

## Datos y trazabilidad

`videos.adapted_from` (jsonb, inmutable): `{ sourceVideoId, sourceProductId, sourceVariantId, operation,
tramos: [{kind, generationId, resultId, promptSha256, model, params}], analysisId, frameResultId, clipResultId,
editRunId, songId, bodyClipIds, snapshotSha256, createdAt }` y la instantánea completa en
`video_adaptation_sources` (una fila por adaptación, nunca se actualiza). La aprobación del origen nunca cuenta
como aprobación del frame de destino.

## Interfaz

En «Nuevo lote», junto a «Regenerar un vídeo», un selector **«Adaptar a otra cuenta»** que lista vídeos de
**todos** los productos del dueño (con cuenta y miniatura), permite elegir tramos y añade la tarjeta al lote con
la variante, el modelo, las notas, el cuerpo, la canción y el idioma de los controles existentes. Resumen visible:
«Se conserva: …» / «Se adapta: …». Se pueden añadir varias adaptaciones al mismo lote.

## Implementación

Implementado en la rama `adaptar-entre-cuentas`, sin publicar ni generar medios de pago.

- **Selección y preparación:** `AdaptationPicker` vive junto a `RegeneratePicker` en Nuevo lote. Consulta
  `/api/videos/adaptacion` y `/api/videos/[videoId]/adaptacion`, con cuenta, miniatura, tramos aprobados y modelo
  real. Permite varias tarjetas, selección de tramos y operación explícita. El borrador conserva origen,
  selección y SHA; el servidor rechaza una versión que haya cambiado desde el selector.
- **Registro en destino:** el POST de vídeos del lote llega a `addVideoToBatch` y `createAdaptationVideo` usa esa
  misma entrada. `regenerationSource` sigue exigiendo el producto al regenerar; la adaptación resuelve cualquier
  producto accesible del dueño. `reuseReference` copia medios y preparación, pero no desglose ni aprobaciones al
  adaptar. Con otro creador se descarga `referenceStorageKey` y se sube con `ensureMedia` a su Higgsfield.
- **Procedencia:** migración `0075_adaptacion_entre_cuentas.sql`, journal y esquema. El vídeo destino lleva
  `adaptedFrom`; `video_adaptation_sources` guarda la instantánea completa y su SHA. Triggers impiden actualizar
  la instantánea y cambiar una procedencia ya fijada. Los prompts salen del `request` del resultado elegido,
  nunca de nombres; las reutilizaciones conservan su posición y las alternativas quedan fuera. Se resuelven
  imagen, clip, Topaz vinculado, último desglose terminado, edición terminada, canción, cuerpos y parámetros.
- **Desglose y referencias:** `analysis.ts` recibe prompts reales, operación, escena de cada tramo, producto y
  función de destino, notas literales y composición aprobada. Guarda `mecanica`, `mapaPorToma` y requisitos Zod;
  se exige cubrir todos los tramos y que las citas expresas existan literalmente en las indicaciones. La imagen
  aprobada del primer tramo seleccionado aporta composición; se recupera primero del almacén. Identidades,
  artículo y embalaje proceden del destino. Se resuelven fotos concretas con `productPhotosWithRoles` y variantes,
  y `manifestRefsFor` filtra las fotos incompatibles antes de construir los manifiestos.
- **Aprobación y generación:** se mantiene el lote, ejecutor, colas, presupuesto, Pinterest, localización y
  aprobación de imagen existentes. La aprobación del origen no aprueba el destino. `checkAdaptationPrompt` se
  ejecuta dentro de las puertas reales de frame y clip y bloquea índices, papeles, identidades, fotos de otra
  variante, origen, contradicciones y marcadores. El clip anima la apertura aprobada del destino. El gancho
  1,2,3 se reconoce por su prompt real; se compilan cobertura inicial, tres movimientos, diálogo alemán y momento
  del revelado. Un Motion Transfer incompatible deja una pregunta antes del gasto, sin cambiar de modelo.
- **Edición:** textos de la cuenta/producto de origen se bloquean tanto al preparar la ficha como antes del
  render; las marcas de terceros siguen permitidas. Cuerpos manuales se validan contra el producto de destino,
  y conservar canción recupera su id exacto, sin escoger otra de la biblioteca. La referencia de edición vacía
  hereda la de generación mediante la ficha existente. Una referencia inaccesible o una lectura fallida no
  autorizan una edición genérica. Un render sin autocomprobación positiva no se registra como `hecho`.

Diferencias deliberadas con el original: no hay frame/llamada por cada toma; se mantiene el único frame y clip
vigentes. No se encadenan variaciones ni se copia una plantilla por nombre. El mapa de función y demostración
se reconstruye en el desglose, con procedencia literal comprobada. La réplica con montaje explícito genera su
propio informe técnico real (fotogramas, duración y límites de rótulos), sin imponer el patrón creativo TOP10.
Los cambios de cortes que el esquema de edición no puede ejecutar se rechazan; no se guardan como «aplicados».

Límites actuales:

- Elegir solo parte de los tramos funciona con Seedance, dirigido por los prompts seleccionados. Los modelos
  dirigidos por vídeo fuente rechazan esa selección parcial antes de crear/gastar: falta preparar un recorte
  coherente de referencia, fotogramas, audio y edición. No se cambia el modelo silenciosamente.
- Las fotos de funcionamiento no tienen asociación a variante en el esquema vigente; con variante se omiten
  esas fotos generales, conservando artículo y embalaje exactos. No se asume que una demostración de otro color
  corresponda a la variante elegida.
- La fidelidad visual del proveedor requiere revisar el resultado. No se ha producido un vídeo real en esta
  implementación porque este encargo prohíbe generaciones de pago. Las pruebas simuladas no acreditan esa
  aprobación visual.
- Las pruebas que necesitan PostgreSQL están escritas; en este sandbox el arranque falla con `listen EPERM` en
  `127.0.0.1`. Deben ejecutarse fuera del sandbox antes de integrar. Detalle de archivos, comprobaciones y los
  quince casos en `docs/adaptacion-entre-cuentas-resultado.md`.
