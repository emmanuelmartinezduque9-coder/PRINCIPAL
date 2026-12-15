# Conector MCP de Muse en PRINCIPAL (07/12/2026)

Encargo de Emmanuel: que Muse (el agente de IA de Meta, ya conectado a su Instagram y Facebook) investigue la competencia
y los conceptos del nicho de un producto, los adapte a su producto y que PRINCIPAL produzca los vídeos listos para subir.
Su único trabajo queda en viralizar, con el método de Sam Yatooma (`cerebro-productos/metodo.md`). Muse lee el mismo
cerebro que Claude y puede alimentarlo. La compra del doble pedido de prueba la hace siempre él: el conector no compra
ni publica nada.

## Cómo se conecta

- **URL:** `https://<dominio público de PRINCIPAL en Railway>/api/muse/mcp`
- **Cabecera:** `x-api-key: <MUSE_CONECTOR_CLAVE>` (también vale `Authorization: Bearer …`).
- **Variables de Railway** (nunca en el repositorio):
  - `MUSE_CONECTOR_CLAVE`: clave propia de Muse, mínimo 24 caracteres. Sin ella el conector responde 503 (apagado).
  - `MUSE_USUARIO_EMAIL` (opcional): el dueño en cuyo nombre trabaja. Por defecto, el primer dueño activo.
  - Los enlaces de descarga usan `PUBLIC_URL`, la dirección pública que ya tiene la app.
- Texto para pegar en Muse: [`docs/muse/SKILL-MUSE.md`](muse/SKILL-MUSE.md). Prompt maestro: [`prompt-maestro-muse.md`](prompt-maestro-muse.md).

## Decisiones

- **Copiado del conector de Shopify** (`/Volumes/T7/MUSE-SHOPIFY/src/server.ts` y su `docs/decisiones.md`): Streamable
  HTTP **sin sesión** (`sessionIdGenerator: undefined`) y **respuestas JSON** (`enableJsonResponse: true`); una petición =
  un servidor MCP. Solo `POST`; `GET`/`DELETE` dan 405. Misma forma de errores: el mensaje legible de la app
  (`HttpError`) o «Error inesperado del conector», nunca el detalle interno.
- **Dentro de la app, no un servicio aparte:** una ruta de Next.js (`src/app/api/muse/mcp/route.ts`) con el
  transporte web estándar del SDK v2 (`@modelcontextprotocol/server` 2.4.0, la misma versión que el cliente de
  Higgsfield). Así usa directamente las funciones de lotes, cerebro y cuentas, con los mismos permisos y comprobaciones
  que la pantalla. `tests/boundaries.test.ts` permite el SDK de MCP solo en `src/connectors/higgsfield/` (cliente) y en
  `src/server/muse/mcp.ts` (servidor).
- **Actúa como el dueño** (Muse es el agente de Emmanuel). La clave es el único permiso; la comparación es de tiempo
  constante.
- **Enlaces de descarga firmados** (`/api/muse/videos/<montaje>?caduca=…&firma=…`): HMAC-SHA256 con la clave del
  conector, válidos 7 días y solo para ese montaje. Muse descarga el MP4 sin sesión de la app.

## Herramientas

| Herramienta | Qué hace |
| --- | --- |
| `leer_cerebro` | Sin argumentos: los cinco documentos del método (`README`, `metodo`, `productos`, `arquetipos`, `diario`) enteros, el **índice** de todos los documentos (nombre, título, KB) y los aprendizajes apuntados. Con `documentos: ["split-testing", …]` devuelve esos enteros (`["todos"]` = todo). Con `producto` o `nicho`: método y arquetipos enteros y, de todos los demás documentos y de los aprendizajes, solo las partes que los mencionan (fichas `###` en productos, secciones `##` en el resto; sin mayúsculas ni tildes). |
| `apuntar_en_cerebro` | Guarda un aprendizaje (fecha, producto, nicho, funcionó / no funcionó / observación, qué, por qué, cifras, enlaces) con fuente **[Muse]**. |
| `crear_lote_desde_plan` | Recibe el JSON del paso 5 del prompt maestro y crea un lote con un vídeo por concepto; lo envía (salvo `enviar: false`). |
| `estado_lote` | Fase de cada vídeo y preguntas abiertas (que responde Emmanuel en la app). Sin id, los últimos lotes de Muse. |
| `videos_listos` | Vídeos montados con enlace de descarga y la descripción para publicar de cada uno. |
| `metricas_cuentas` | Lo que la app ya lee (`docs/cerebro-cuentas.md`): por cuenta propia o de la competencia, vistas, comentarios por 1.000 vistas y sus mejores reels; de las propias, qué ángulos, fondos, textos y canciones funcionan. Sin ventas. |

### Acceso completo a la app (07/12/2026)

Emmanuel pidió que Muse tuviera «absolutamente todo el acceso de la app». Muse **no reimplementa nada**: el conector
llama a las mismas rutas de la API que usa la web (`src/server/muse/app.ts`), en nombre del dueño, con una sesión de
servicio de 30 minutos (`createServiceSession` en `auth.ts`) que nunca sale del servidor. Así aprobar, rechazar con
«¿Qué corrijo?» (un solo intento nuevo), rehacer desde la tarjeta, editar la tarjeta o enviar un lote cumplen las mismas
reglas que en la web. La dirección interna es `MUSE_INTERNO_URL` o `http://127.0.0.1:$PORT`.

| Herramienta | Qué hace |
| --- | --- |
| `imagenes_y_clips` | Por vídeo de un lote (o un vídeo): cada ronda de imagen/clip con su enlace (cloudfront), miniatura firmada, cuál aprobó y la corrección del rechazo. Filtro `aprobadas`/`rechazadas`. Lee con `src/server/videos/medios-muse.ts`. |
| `ver_lote`, `ver_video` | `GET /api/lotes/ID` y `GET /api/videos/ID`, lo mismo que la web. |
| `aprobar` | Imagen (`/imagen/aprobar`), clip (`/clip/aprobar`) o montaje (`/revisar-montaje` approve). |
| `rechazar` | Imagen (`/imagen/rechazar`), clip (`/clip/rechazar`) o montaje (`/revisar-montaje` reject) con la corrección. |
| `rehacer_desde_tarjeta` | `/api/lotes/L/videos/V/rehacer` con `frame` o `clip`. |
| `editar_tarjeta` | `PUT /api/videos/ID` con los campos de la tarjeta. |
| `enviar_lote` | `POST /api/lotes/ID/enviar`. |
| `enlace_descarga` | Enlace firmado de 7 días a `/api/muse/abrir?ruta=…` para abrir sin sesión una ruta GET (fotos, miniaturas, clips, montajes, canciones, avatares, zip). |
| `llamar_app` | Cualquier otra ruta de la API (GET, POST, PUT, PATCH). Lo binario vuelve como enlace firmado. |

Límites (`motivoProhibido`, fijados en `tests/muse-acceso-app.test.ts`): no existe DELETE (no se borra nada); nunca
`/api/auth`, `/api/muse`, `/api/agente`, `/api/mac`, `/api/higgsfield`, `/api/ajustes`, contraseñas ni conexiones de
personas; solo lectura en `/api/personas`, `/api/gasto/tope`, `/api/reglas`, `/api/comprobacion/preferencias` y
`/api/moviles`. El doblaje sigue bloqueado en Higgsfield por el adaptador (regla de ElevenLabs).

## El cerebro pasa a la base

- `cerebro_documentos`: todos los `*.md` de `cerebro-productos/` (los cinco del método y los temáticos que se añadieron el
  07/12/2026: drop orgánico, split testing, ángulos y ganchos, conceptos validados, nichos y países, producción con la
  app, lo que no funcionó, cifras medidas e investigaciones). Se siguen escribiendo en git por PR (como dice la skill
  `cerebro-productos`); al leer, la tabla se pone al día con la copia del despliegue si su huella cambió. Un documento
  nuevo en la carpeta aparece solo en el índice, sin tocar código.
- `cerebro_aprendizajes`: los aprendizajes nuevos con fecha y fuente (`Muse`, `Claude` o `Emmanuel`). No se pisan con
  los despliegues.
- **Es conocimiento, nunca reglas.** El módulo (`src/server/muse/cerebro.ts`) solo inserta en `cerebro_aprendizajes`;
  no hay ningún camino a `rule_docs`, preferencias aprendidas ni al motor. Lo fija `tests/muse-conector.test.ts`.
- Claude lo lee con la misma herramienta (`leer_cerebro`) llamando al conector, como explica la skill
  `.claude/skills/cerebro-productos`.

## Del plan al lote (`src/server/muse/plan.ts`)

- **Producto:** `producto_id` o el nombre tal como está en PRINCIPAL (sin mayúsculas ni tildes; si hay varios o
  ninguno, error con la lista de productos activos).
- **Antes de crear nada** se comprueban los enlaces (los que admite «Pegar enlace»), el producto, Higgsfield conectado
  y el Mac en línea. Si después falla un concepto, los demás siguen y se devuelve cuál falló y por qué.
- **Un vídeo por concepto**, con la URL como referencia (la trae el Mac, como «Pegar enlace»):
  - `replica` → «Replicar» con el modelo de réplica por defecto de la app. Gancho, texto en pantalla, tomas con sus
    segundos, audio, CTA y descripción van en «Cambios específicos».
  - `nicho` → «Desde cero» con esa referencia (cortes y duración de cada toma; clips con Seedance, como siempre). Lo
    mismo va en «Tu idea». Canción: la de la biblioteca cuyo título coincida con el `audio`; si no hay una sola, la app
    hace su pregunta obligatoria «¿Qué canción?».
  - Quién sale: «Automático», lo mismo que pone la pantalla por defecto.
  - La descripción del post se marca «solo para publicar, no se rotula» y se guarda aparte (`muse_conceptos`) para
    `videos_listos`.
- Después `sendBatch` y el flujo automático de siempre: desglose → imagen (la única parada: Emmanuel la mira) → clip →
  montaje. El conector no responde preguntas obligatorias ni aprueba imágenes.

## Pruebas

`tests/muse-conector.test.ts`: clave (503/401/Bearer), `initialize` y `tools/list`, lectura y filtro del cerebro,
aprendizaje con fuente [Muse] sin tocar reglas, plan → lote (réplica y desde cero, instrucciones literales, tareas de
enlace, conceptos guardados), errores sin crear nada, enlaces firmados y métricas.

## Ajustes completos de Muse (corrección lote 58)

`crear_lote_desde_plan` acepta por concepto los campos de `editar_tarjeta`: `kind`, `clipModel`, `variantId`,
`avatarPhotoId`, `avatarLibraryId`, `avatarMode`, `environmentPhotoId`, `title`, `note` (alias `instrucciones`),
`adaptation`, `hookSeconds`, `bodyClipIds`, `bodyClipTrims`, `frameCount`, `dubDialogue`, `clipResolution`,
`editReferenceUrl`, `songId`, `audioMode`, `imagePrompt`, `videoPrompt`, `frameUse`. Admite también las fuentes de
creación de la web (`source: {type: "scratch"}`, `references`, `regenerateFrom`, `adaptFrom`, selección de planos y plantilla).
Sin referencia se debe indicar una fuente válida; scratch exige kind desde_cero e idea en adaptation.
El tipo explícito manda sobre los alias anteriores `tipo: replica/nicho`.

Modelos: `seedance_2_5` (Seedance 2.5), `hf_mult_motion_control` (Genjutsu Motion Transfer),
`hf_mult_replace_object` (Genjutsu Object Swap), `wan3_0_prime` (Wan 3.0 Prime).
Usa Wan cuando Seedance o Genjutsu bloquean o para una réplica con fondos y personas distintos de la referencia.
**Cambiar modelo nunca cambia tipo**: una idea desde cero con Wan se crea con
`kind: "desde_cero", clipModel: "wan3_0_prime"`. Para reintentarla, `editar_tarjeta` con solo
`cambios: {clipModel: "wan3_0_prime"}` y después `rehacer_desde_tarjeta` según lo pedido.

Por lote el plan acepta `frame_count`, `auto_analyze`, `dub_dialogue`, `auto_confirm`, `budget`.
`editar_lote` permite `name`, `frameCount`, `autoAnalyze`, `dubDialogue`, `autoConfirm`, `budgetCredits`;
con `producto_id` cambia `notes`, `editReferenceUrl` o `clipModel` del grupo usando las funciones de la web.
Estos ajustes se validan en servidor. `autoConfirm` y presupuesto se guardan, pero el motor vigente sigue
sin presupuesto previo ni confirmación adicional; no se reintroducen esas paradas.
`audioMode: original` equivale a `songId: null`; `cancion` requiere songId. Las combinaciones contradictorias se rechazan.
Después de crear o editar, comprueba `ver_lote`: las filas muestran tipo, modelo elegido y resuelto,
variante, avatar, audioMode/songId, frameCount (null = heredar lote), resolución y doblaje.

## Muse trae los vídeos de referencia de Instagram y Facebook (13/12/2026)

Orden de Emmanuel: los enlaces del Mac (yt-dlp) fallaban por los bloqueos 429 de Instagram y las sesiones, y dejaban
lotes enteros en «Enlace no disponible». Muse tiene conexión nativa con Meta y descarga el MP4 de reels ajenos
(comprobado por él en el chat de Muse con un reel de @eiswerrk). Solo cambia **de dónde llega el vídeo de referencia**:
desglose, imagen, clip, montaje, reglas y lotes no se tocan.

- Muse llama a la app; la app no puede llamar a Muse. Por eso Muse tiene una **tarea programada cada 10 minutos**:
  `enlaces_pendientes` (vídeos que esperan un enlace de instagram.com, facebook.com o fb.watch, en cola o ya en
  «Enlace no disponible») y `entregar_referencia` por cada uno.
- Con `MUSE_CONECTOR_CLAVE` puesta, un enlace nuevo de Instagram o Facebook se encola con `availableAt` =
  ahora + 20 min (`MUSE_LINK_WAIT_MS`, `museLinkWait` en `src/server/videos/referencia-muse.ts`, usado en `queueLink`
  de `agent.ts`). Si Muse no lo entrega en ese plazo, lo intenta el Mac como siempre (respaldo). TikTok y YouTube van
  directos al Mac. Sin la clave, todo funciona exactamente como antes.
- La entrega cierra la tarea del enlace (`done`, el Mac ya no la coge; si el Mac la tiene reservada en ese momento,
  409 y Muse vuelve a mirar después) y mete el MP4 por el mismo camino que el archivo del Mac (`finishUpload` con la
  tarea), así que la referencia queda como «enlace» con su dirección original.
- `mp4_url`: solo https, nunca la red interna (se resuelve el DNS), como mucho 3 redirecciones y 100 MB; se comprueba
  que es un MP4 (caja `ftyp`). Pruebas: `tests/agent.test.ts` («Muse trae los enlaces…») y `tests/muse-conector.test.ts`.

## Muse ya no trae los enlaces (15/12/2026)

Orden de Emmanuel («sí, sin cuentas»): Instagram le bloqueó también la cuenta conectada a Muse. Los enlaces los baja el
Mac al momento y sin sesión. `enlaces_pendientes` devuelve siempre una lista vacía, así que la tarea programada de Muse
no pide nada a Instagram. Solo vuelve con `MUSE_TRAE_ENLACES=1`.

Además, enviar un lote ya no exige que el Mac esté conectado en ese instante: el enlace espera en cola hasta 6 horas a
que vuelva. Los cortes 429 de Instagram se reintentan cada vez más tarde (`docs/enlaces-bloqueo-429.md`).
