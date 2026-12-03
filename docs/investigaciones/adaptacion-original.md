# Adaptación de conceptos en la automatización ORIGINAL — informe de extracción

ORIGINAL = `/Volumes/AutomatizacionProyecto/AUTOMATIZACION IA VIDEOS` (abreviado `O/`).
SKILL = `/Users/emmanuelmartinezduque/.codex/skills/adaptacion-de-conceptos/` (abreviado `S/`).
Solo lectura. Todo lo citado se ha leído; lo que no existe se dice expresamente.
Comprobación ejecutada (solo lectura, sin bytecode): `adaptar.plan('EISWERK',1,…)` y `('EISWERK',2,…)`.

---

## 0. Resumen en 12 líneas

1. Hay DOS mundos: (a) el «Nano Banana» de agosto–septiembre (registro.json + `lanzar.py` + biblioteca +
   ADAPTACIONES_PROMPT.md), deterministas y por clip; (b) la app de lotes de octubre–noviembre (`lote_app.py`),
   donde `kind='adapt'` solo congela un `concept_snapshot` y **entrega la adaptación como instrucción de texto a
   Codex** (`EDITOR/lote_app.py:581`). No hay código que reescriba el prompt para otro producto.
2. `copiar_de` = `{"cuenta","concepto","clip"}` y se resuelve por `prompt_guardado()` (`EDITOR/lanzar.py:122-130`,
   `305-326`): texto literal del clip → quitar notas → cambiar idioma por tabla fija → sustituciones por cuenta.
   **No cambia producto, personas ni escena**: eso lo hacen `sustituciones` + contrato de `escena` declarados a mano.
3. `adaptar.py` es solo un **planificador que imprime**; nadie lo importa. Tiene el bug de **mezclar variaciones
   como clips** (comprobado: EISWERK C1 devuelve 6 «clips», cuatro con número 1).
4. `adaptacion_autorizada.py`, `genjutsu_adapt_source.py`, `genjutsu_saved_adaptation.py` NO adaptan nada: son
   **verificadores de procedencia** (hash, item, cuenta, motor, clip, fuente) que devuelven copias sin mutar.
5. La skill aporta el método creativo (mecánica → acciones del nuevo producto), pero no tiene código.

---

## 1. Modelo de datos original

### 1.1 `NanoBanana/_registro/registro.json` (4,7 MB; «Mapa vivo nombre→media_id/job_id … Lo mantiene Claude»)
Raíz: `_meta` (`cuentas_activas`, `cuentas_pausadas`, `cuentas_retiradas`, `frames_uuid`, `descripcion`),
`conceptos`, `config_defaults`, `cuentas`, `reference_elements_extra`.

- **Cuenta**: clave en MAYÚSCULAS (`EISWERK`, `EISZWILLING`, `GELATOVIVO`…). `cuentas.<CUENTA>` lleva
  `assets` (ids de media: `avatar_fijo`/`cara_fija`, `caja`/`embalaje`, `producto`/`articulo`, `logo`/`marca`,
  `reference_element_*`, `mockup_rosa`), `idioma` (`German`/`Italian`/`English`), `mercado`, `producto(_desc)`,
  `regla_fondo`, `regla_producto`, `relacion` (p. ej. EisZwilling: «variante comercial del nicho EisWerk, pero con
  artículo y embalaje propios»), `estado`.
- **Concepto**: `conceptos.<CUENTA>.CONCEPTO_<n>`; numeración **por cuenta** (C1 de Discomagia ≠ C1 de EisWerk,
  `O/LOGICA_SISTEMA_NANO_BANANA.md:128`). Campos de concepto observados (321 conceptos): `clips` (siempre),
  `nombre`, `tipo` (`recetas_con_variaciones`, `combinacion`), `variaciones`, `config_comun`, `orden`,
  `referencia` (p. ej. GELATOVIVO C2: «duplicado de EisWerk CONCEPTO_2»), `variante_de`/`variant_of`,
  `catalog_origin` (order/item/job_ids/snapshot_sha256/source_concepts), `versiones_conservadas`,
  `revision_usuario`, `reserva_destino`, `historial_revisiones`.
- **Versión**: NO hay número de versión. «Versión» = estado actual del concepto en el registro (la «ÚLTIMA
  actualización» manda, `O/EDITOR/adaptar.py:5-13`). Versiones anteriores solo aparecen como
  `versiones_conservadas`, `regeneracion_guardada` (con `prompt_sha256`, `registro_archivo`, `registro_sha256`,
  `version: "2026-09-12-literal"`) o el job anterior en `job_original`.
- **Clip**: elemento de `clips[]`, identificado por el entero `clip` (orden). Campos más frecuentes (495 clips):
  `clip, frame, motor, duracion_s, nombre, job_video, prompt_texto, prompt_origen, imgcomplementos, uso_imagen,
  regeneracion_guardada, archivo_final, job_final, calidad_final, upscale, entrega_nativa`, y en Genjutsu
  `video_fuente, genjutsu_model, refs, acciones_conservar, cambios_fondo, avatar_elegido, en_pantalla`.
  Identificador completo de un clip = **(CUENTA, CONCEPTO_n, clip)**; no hay id propio.
- **Variaciones**: `variaciones[]` con `{nombre, frame, prompt (NOMBRE de biblioteca), estado?, clip?}`.
  Ej. EISWERK C1: `[{frame a12d8287, nombre caramelo, prompt "RECETA 1 CARAMELO"}, {6e2d8093, galletas, "RECETA 2
  GALLETAS"}, {null, mms, "RECETA 3 MMS", estado frame_pendiente}]`. **Pero** sus `clips` 1-3 también son
  alternativas, no secuencia: `C1 galletas — Galletas 2 rosa`, `C1 galletas — Galletas 14 rosa`,
  `C1 M&M — M&M 5 rosa`.
- **Reutilización entre conceptos**: dos formas. (a) clip sin frame con `referencia: "= CONCEPTO_1 variacion
  caramelo"` (resuelto por regex en `O/EDITOR/adaptar.py:46-55`); (b) mismo `frame`/`job` en otro concepto
  (EisZwilling C3 clip1 usa el frame `a2f16ec8` de EisWerk C9 clip1). En la app: `clip_sequence`
  `[{account, concept, clip}]` solo de la cuenta origen (`O/EDITOR/lote_app.py:196-205`), materializado como
  `definition.clips = [copia del clip con clip=posición, source_clip=entry]`, `tipo='combinacion'` (`:403-411`).
- `config_defaults`: imagen `nano_banana_pro 2K 9:16`; `video_seedance` `seedance_2_5 480p omni_reference`;
  `video_kling` `kling3_0 1080p`.

### 1.2 `PANEL/catalog.json`
`{grupo: {número: media_id}}` — 28 grupos (cuentas y familias de receta: `EisWerk` 179, `ZielAlarm` 143,
`Otros` 232, `Caramelo` 19, `Galletas` 14, `M&M` 9…). Es solo el **panel de frames numerados**
(«EisWerk 31», «Galletas 3 rosa»). No guarda concepto, clip ni versión. Regla: «Todo id que esté en el panel es un
FRAME: nunca puede ir de imagen adjunta» (`O/EDITOR/lanzar.py:116-119`). Ojo: `a2f16ec8` (frame de C9/C3 clip1)
no está en el catálogo actual; `468f1726` está como `Otros 27`.

### 1.3 Formato exacto de `copiar_de` y su resolución
Tarea de `lanzar.py`: `"prompt": {"copiar_de": {"cuenta": "EISWERK", "concepto": 9, "clip": 1}}`
(lección `O/CEREBRO/lecciones/2026-09-04-al-adaptar-se-copia-el-prompt-del-clip-no-un-nombre.md:5`).
Otras fuentes excluyentes del mismo campo: `biblioteca` (nombre), `guardado` (true), `nuevo` + `guardar_como`,
`genjutsu_estandar` (`O/EDITOR/lanzar.py:283-367`).

Resolución (`O/EDITOR/lanzar.py:305-326`):
1. `prompt_guardado(reg, oc, on, ol)` (`:122-130`): busca en `conceptos[CUENTA].CONCEPTO_n.clips` el **primero**
   con `clip == ol` y devuelve `prompt_texto`; si no, recorre `variaciones` con `v.get("clip",1) == ol`.
2. Sin texto → fallo «No se adapta a ciegas» (`:315-317`).
3. `B.limpiar(txt)` quita líneas de nota `>` (`:321`).
4. `adaptar_idioma(txt, idioma_origen, idioma_destino)` (`:157-181`): tabla fija `HABLA` (`:140-147`) solo para
   las 4 frases del 1,2,3 (`„Eins...“…„Mal sehen, wie es geworden ist.“` ⇄ italiano ⇄ inglés), luego
   `re.subn(r"\bGerman\b"→"Italian")` en todo el texto, y repara prohibiciones («No English at any point» →
   «No language other than English at any point»).
5. `B.aplicar_sustituciones(txt, cuenta)` (`O/EDITOR/biblioteca.py:174-184`): regex de `EDITOR/sustituciones.json`
   de la cuenta DESTINO (p. ej. EISMEISTER cambia «pink ice cream machine» → «mint-turquoise…»; GELATOVIVO y
   EISWERK pasan idioma y el elemento `"zielalarm"` → `<<<d9cc80aa…>>>`; ZIELALARM sin reglas).
6. Después, comunes a cualquier fuente: `sustituciones` del propio clip (regex `de→a`; si una no encuentra nada,
   falla, `:372-380`), `anadir`, `encuadre`, cámara, **elementos `<<<id>>>`** de otra cuenta → del mismo papel en
   la destino (`O/EDITOR/contrato.py:146-176`, llamado en `lanzar.py:426`), `B.validar`, vetos del CEREBRO,
   **contrato de escena** obligatorio si hubo `sustituciones` (`:476-484`), `prohibido_en_prompt` (`:488-494`).

¿Mete variaciones como clips consecutivos?
- `lanzar.py`: no; resuelve UN clip por tarea. Riesgo menor: si un concepto tuviera dos entradas con el mismo
  `clip`, coge la primera; y la rama `variaciones` asume `clip=1` por defecto, así que `copiar_de clip 1` de un
  concepto sin clips devolvería la primera variación.
- **`adaptar.py`: SÍ (bug comprobado)**. `plan()` añade cada variación como entrada con `clip=v.get("clip",1)`
  (`O/EDITOR/adaptar.py:88-95`) y ordena por número (`:99`). Salida real para EISWERK C1:
  `1 C1 galletas — Galletas 2 rosa`, `1 variación caramelo`, `1 variación galletas`, `1 variación mms`,
  `2 C1 galletas — Galletas 14 rosa`, `3 C1 M&M — M&M 5 rosa` → imprime «Adaptar los 6 y no menos» (`:138`).
  Encadena alternativas como si fueran un vídeo de 6 clips. Además `_nombre_frame` empareja por los 8 primeros
  caracteres (`:36-43`): «Galletas 2 rosa» sale nombrado «Galletas 1».
- App de lotes: protegida a medias. `tipo == 'recetas_con_variaciones'` exige elegir exactamente un clip
  («Selecciona una receta, no todas sus variantes», `O/EDITOR/lote_app.py:412`). Un concepto con alternativas sin
  ese `tipo` no está protegido.
- Bug latente en `lanzar.py:434-462`: bloque duplicado de sustitución de elementos que usa `refs_txt` antes de su
  definición (`:537`) → `UnboundLocalError` si se llegara a sustituir ahí (normalmente ya lo hizo
  `K.elementos_propios` en `:426`, salvo que `assets` del task difiera de `contrato._assets()`).

---

## 2. Algoritmo de adaptación paso a paso

### 2.1 Flujo Nano Banana (agosto–septiembre, `lanzar.py`)
Orden de Emmanuel: «crea CONCEPTO# de [destino] tomando CONCEPTO# de [origen]» → «mantienes la mecánica de cada
clip, cambias solo avatar + producto + fondo/idioma. Si falta un reference element de la cuenta destino, lo creas»
(`O/LOGICA_SISTEMA_NANO_BANANA.md:133`).

1. **Plan** (`adaptar.py`, opcional, solo imprime): lee la última versión de `CONCEPTO_n` origen, resuelve todos
   los clips incluidas reutilizaciones `= CONCEPTO_x variacion y`, lista frame de partida, prompt, motor,
   segundos; marca `falta_frame` (`O/EDITOR/adaptar.py:58-99`).
   - Si origen y destino comparten `articulo` en `assets.json` (`_mismo_producto`, `:102-108`): **no se generan
     frames**, se reutilizan; solo cambia el idioma y el texto en escena (`:116-120`).
   - Si no: «Hay que generar UN FRAME ADAPTADO POR CADA CLIP» (`:122`).
2. **Frame adaptado por clip** (fuera de código: Claude con Nano Banana Pro): referencia = frame del clip origen;
   cambios estándar SIEMPRE: producto de la cuenta en todas las instancias, avatar de la cuenta (identidad del
   avatar, pose de la referencia), fondo rediseñado sin reubicar, luz solo dirección, realismo, texto en idioma
   del mercado, misma distancia de cámara (`O/LOGICA_SISTEMA_NANO_BANANA.md:62-77`; plantilla en
   `O/ADAPTACIONES_PROMPT.md:129-167`). Se aprueba por Emmanuel antes del clip.
3. **Prompt del clip** = `copiar_de` (§1.3) + `sustituciones` del clip + `escena` declarada.
4. **Imágenes adjuntas**: no se eligen; se declara `en_pantalla: ["embalaje"|"articulo"]` y el sistema adjunta
   el asset de la cuenta destino y lo coteja contra el prompt (`O/EDITOR/lanzar.py:499-560`).
5. **Preflight** (`tabla`, `:981+`) muestra origen del prompt («COPIADO de EISWERK C9 clip1 · N car ·
   German→Italian (k cambios) · m reglas propias»), imágenes y avisos; `crear()` envía; `registrar()` guarda.

Entradas: `(cuenta destino, concepto destino, clip, frame aprobado, motor, segundos, prompt.copiar_de,
sustituciones[], escena{personas, lugar, objeto, personas_son, no_pueden_quedar}, en_pantalla[],
prohibido_en_prompt[])`. Salida: fila de envío con `prompt`, `refs`, `origen`, fallos (si hay fallos, no se envía).

Qué se transforma automáticamente: idioma hablado del 1,2,3 y la palabra del idioma; prohibiciones de idioma;
`<<<elemento>>>` ajeno → propio del mismo papel; reglas regex de `sustituciones.json`.
Qué se conserva: todo lo demás del texto (mecánica, acciones, cámara, negativos), motor y duración del clip.
Qué NO hace el código: cambiar personas, lugar, cantidad de objetos, color/nombre del producto en texto libre
(«pink EisWerk box») — eso requiere `sustituciones` del clip o reglas de cuenta; el contrato de escena solo
**detecta** restos por regex (`O/EDITOR/contrato.py:220+`, `lanzar.py:189-238`).

### 2.2 Flujo App de lotes (octubre–noviembre)
- `KINDS=('regenerate','replicate','adapt','new')` (`O/EDITOR/lote_app.py:28`).
- `adapt` fuerza `method='auto'` (= **heredar el motor de cada clip**) y `frame_mode='keep'` si venía vacío
  (`:173-176`). Exige `source_account` + `concept` (`:426`).
- Congela `concept_snapshot` = copia profunda del concepto origen (filtrada por `clips` seleccionados o
  reconstruida por `clip_sequence`), `adaptation_engine_policy='saved_per_clip'`, `edit_snapshot` del montaje
  origen (`:390-423`). Para `regenerate` exige `prompt_texto` en todos los clips; **para `adapt` no** (`:419`).
- Envío: un único encargo a Codex con el JSON preparado y la instrucción literal: «En adaptación conservar
  estructura y acciones y adaptar producto, avatar e idioma a la cuenta destino; no tratarla como regeneración
  literal ni editar el concepto fuente» (`:581`). **La adaptación del prompt la redacta el agente**, no código.
- Puertas de procedencia sí conectadas al envío:
  - `production_engine.py:618-640`: si `adaptation_engine_policy=='saved_per_clip'`, exige `kind=='adapt'` y
    `method=='auto'` y resuelve el clip fuente dentro del snapshot.
  - `genjutsu.py:1043-1051`: para Genjutsu en adaptación entre cuentas llama `genjutsu_adapt_source.selected`
    (pese a su docstring «not wired to sending», `O/EDITOR/genjutsu_adapt_source.py:1`, **sí** se usa al
    resolver el item). `genjutsu.py:1424-1433` exige `approved_initial_frame, motor, genjutsu_model, clip,
    segundos, video_fuente` y `video_fuente.url == item.url`.
  - `genjutsu.py:991-994`, `production_engine.py:885-889`: `saved_genjutsu_adaptation` cuando la tarea lo trae.
  - `biblioteca.py:216-220`, `countdown_guard.py:788`, `integridad_previa.py:685`: `adaptacion_autorizada`
    cuando la tarea trae `autorizacion_adaptacion` (solo cambia qué idioma se exige en el prompt).

### 2.3 Los tres módulos `adaptacion_autorizada` / `genjutsu_*`
- `adaptacion_autorizada.py` (61 l.): «Item-scoped language and approved-opening reuse; never grants visual QA»
  (`:1`). `validate(task,prompt)`: lee prueba JSON dentro del proyecto con SHA256 (`:9-13`); exige `version 1`,
  `autorizado True`, `pregunta/respuesta/procedencia ≥20 car` (`:18-21`); `destino` igual a
  `{lote_global,item_lote,cuenta,concepto,clip,frame,motor,segundos}` y no ser `regeneracion_guardada` (`:22-24`);
  `prompt_sha256` idéntico (`:25-26`); item/cuenta presentes en el snapshot del mismo lote (`:27-32`); idioma en
  lista blanca (`:33-35`). `opening()`: reutilizar una apertura histórica solo si el inventario la marca
  `aprobado` con `evidencia_usuario`, misma `countdown_apertura` y frame, sin cadenas de reutilización y **misma
  cuenta** («Reutilización entre cuentas no autorizada», `:59-60`).
- `genjutsu_adapt_source.py` (93 l.): exige snapshot `direct_codex` del lote (`:28-31`), item `kind 'adapt'`,
  `method 'auto'`, `source_account` distinta de la destino, motor genjutsu (`:35-40`), un único clip fuente con
  `motor genjutsu`, `job_video` y mismo modelo (`:41-46`), y `video_fuente` byte-idéntico (archivo, sha256, url,
  duración ±1 ms; migración de media_id solo con transporte verificado, `:47-90`). Devuelve copias sin avatar:
  «Target identity must be bound separately; never inherit the origin's avatar» (`:91-93`).
- `genjutsu_saved_adaptation.py` (83 l.): para **reutilizar un Genjutsu guardado de la MISMA cuenta en otro
  concepto** (`item.kind=='regenerate'`, `source_account==cuenta`, `concepto != item.concept`, `:32-45`); exige
  autorización exacta (mensaje `95e0733b…`, respuesta literal «Ok», `:59-64`) o la política compartida
  `2026-10-01-shared-user-approved-direct` con frame inicial pedido y aprobado (`:51-58`); fija avatar explícito o
  congelado de la cuenta (`:70-76`).
- Tests (comportamiento fijado): `test_adaptacion_autorizada.py` (cambio de item/duración/frame/cuenta/motor,
  prompt cambiado, falta autorización, sin atajo literal, snapshot equivocado, apertura rechazada/pendiente, bytes
  distintos, sin cadenas, hash/ruta fuera del proyecto); `test_genjutsu_adapt_source.py` (solo lectura sin
  proyectar avatar, cambios de modelo/fuente/duración/item, snapshot/fuente manipulados, misma cuenta o tipo
  equivocado, clip duplicado); `test_genjutsu_saved_adaptation.py` (avatar, media, destino original, aprobación,
  autorización, motor; nunca escribe el original).

---

## 3. Las 4 operaciones

| Operación | Cómo la trata el original |
|---|---|
| **Mismo producto, otra cuenta** (EisWerk→GelatoVivo, Discomagia→PlattenZauber) | `adaptar.py` detecta artículo compartido: **no se generan frames**, se reutilizan; solo idioma y texto en escena (`O/EDITOR/adaptar.py:116-120`). Prompt por `copiar_de` + idioma + reglas de cuenta (GELATOVIVO: German→Italian, frases 1,2,3, elemento). Ej. registro GELATOVIVO C2 `referencia: "duplicado de EisWerk CONCEPTO_2"`; CONCEPTOS «Versión italiana del Concepto 2 de EisWerk» (`O/CONCEPTOS.md:179-180`). |
| **Otra variante del mismo producto** | Dentro de la cuenta: variante = artículo+embalaje exactos registrados y adjuntos, nunca recolorear por prompt (`O/AGENTS.md:7-8`); Genjutsu conserva el producto del vídeo salvo referencia exacta de variante (`O/AGENTS.md:36`); en lanzar `card_selection` sustituye el asset `articulo` por la variante de la tarjeta (`O/EDITOR/lanzar.py:252-262`). Recetas: variantes = topping (`O/LOGICA_SISTEMA_NANO_BANANA.md:130`), mockup por color deducido del frame (`:137-142`). |
| **Otro producto, mismo concepto** (EisWerk→EisZwilling/EisMeister/ZielAlarm, almohada→HaarZauber, EisWerk→WinterTasse) | Mecánica intocable + variables (`O/ADAPTACIONES_PROMPT.md:6`, `O/LOGICA_SISTEMA_NANO_BANANA.md:113-121`); un frame adaptado por clip; prompt copiado + reglas de cuenta (EISMEISTER reemplaza descripciones del aparato) + escena declarada; elemento de la cuenta destino. La skill exige reconstruir la demostración según el funcionamiento real (`S/SKILL.md:15-16, 26-36, 43`). |
| **Idea nueva** | `generacion-de-videos-por-idea` + `S/references/idea-a-prompt.md` (requisitos con cita, estado inicial/acción/final, recuperar arquitectura de prompts con imagen aprobada sin copiar escena, dos prompts distintos imagen/vídeo, `visual_intent.json`). En app `kind='new'` exige notas («Describe la idea», `O/EDITOR/lote_app.py:428`). En lanzar: `prompt.nuevo` obliga `guardar_como` y bloquea si «huele» a un prompt de biblioteca (`O/EDITOR/lanzar.py:353-364`). |

---

## 4. Reglas (skill + lecciones + docs) como reglas verificables

Skill `S/SKILL.md`:
- R1 Separar mecanismo de detalles incidentales; escribir en una frase qué lo hace comprensible (`:23-24`).
- R2 Tabla por momento: tiempo/función original → visual → equivalente → acción física → resultado visible (`:27`).
- R3 El problema del nuevo producto debe ser uno que realmente aborde, con señal visible (`:29`).
- R4 Conservar papeles: en comparación simultánea, el contraste sigue con el problema hasta el final (`:30`).
- R5 Cada acción: entrada, contacto, progreso, estado final; nada por teletransporte (`:31`).
- R6 Mostrar el beneficio completo prometido (toda la melena; chocolate desde sólido) (`:32`).
- R7 No representar velocidad/eficacia no sustentadas (`:33`).
- R8 Texto/CTA: cambiar solo lo que cambie producto, función, marca, mercado o sentido; conservar gancho
  pertinente (`:34`). Prueba: «si ocultamos el texto, ¿se entiende con este producto?» (`:36`).
- R9 Motor por acción: transferencia de movimiento si la acción original sigue valiendo; generación dirigida si
  hay que reconstruir el funcionamiento (`:43`).
- R10 Sin overlays en frames/clips; textos en edición; no acelerar para encajar texto (`:45`).
- R11 Revisar el vídeo real contra referencia + instrucciones + funcionamiento, no contra el prompt (`:52-58`).
- R12 Expediente: referencia, mapa, producto/variante/mercado, prompts y adjuntos con hash, jobs (`:62`).

`S/references/idea-a-prompt.md`: frame = estado ANTES de la acción; nunca una imagen que ya completó la acción
(`:10`); nunca traducir «cámara fija» a «personas inmóviles» (`:24`); no heredar negativos incompatibles como
«without changing positions» (`:17, 35, 39-40`).

Lecciones `O/CEREBRO/lecciones/`:
- L-0901-a (`2026-09-01-adaptar-es-declarar-la-escena.md:5`): adaptar = declarar ESCENA (personas, lugar,
  objeto) y cotejar el texto final. Verificable: con `personas=1` no aparece `both|employees|two people`; con
  `lugar=dormitorio` no aparece `store|shelving|the cart|warehouse|retail`; con objeto «una» no aparece
  `stacked|pile|display|pallet|boxes|multiple identical` (`O/EDITOR/lanzar.py:189-238`).
- L-0901-b (`…-adaptar-un-concepto-es-adaptar-todos-sus-clips.md:5`): existe un frame adaptado por CADA clip de
  la última versión, incluidas reutilizaciones de variaciones.
- L-0901-c (`…-un-concepto-creado-en-el-mensaje-manda-sobre-el-viejo.md:5`): un número de concepto creado en el
  mismo mensaje manda sobre el del disco; leer el mensaje entero.
- L-0904-a (`…-al-adaptar-se-copia-el-prompt-del-clip-no-un-nombre.md:5`): prompt de cada clip = texto guardado
  del clip origen (`copiar_de`), nunca un nombre de biblioteca.
- L-0904-b (`…-al-adaptar-las-personas-son-las-de-la-escena-nueva.md:5`): `personas_son` + `no_pueden_quedar`;
  si queda una palabra de las personas anteriores (women/she/her), no se genera.
- L-0904-c (`…-al-adaptar-el-elemento-es-el-de-la-cuenta-destino.md:5`): ningún `<<<id>>>` del prompt final es
  de otra cuenta; se sustituye por el del mismo papel o se para.
- L-0904-d (`…-traducir-un-idioma-no-es-cambiar-la-palabra.md:5`): el prompt no exige y prohíbe el mismo idioma.
Docs:
- D1 Biblioteca literal; solo cambia lo que no encaja (género del avatar, producto/elemento, idioma)
  (`O/LOGICA_SISTEMA_NANO_BANANA.md:100-105`).
- D2 Imagen de referencia ≠ frame; frame solo tras «esta imagen está bien» (`:13-54`).
- D3 Imagen nueva en la petición reemplaza el frame del clip (`:81-88`).
- D4 Producto de la competencia sustituido en TODAS las instancias, también apiladas/fondo (`:67`, `:175`).
- D5 Imágenes adjuntas por `en_pantalla`, no elegidas a mano (`O/EDITOR/lanzar.py:499-518`).
- D6 Identidad solo del avatar elegido; personas de referencias de entorno no son avatares (`O/AGENTS.md:76-77`).
- D7 Personas y vestuario distintos en réplicas salvo conservación expresa (`O/AGENTS.md:35`).
- D8 WinterTasse: estructura sí, movimiento ajeno no (§6).

---

## 5. Plantilla «1,2,3»

Mecánica central intocable (`O/ADAPTACIONES_PROMPT.md:14`): contar «uno, dos, tres» en el idioma de la cuenta,
sincronizado con tapar-destapar 3 veces; producto NUNCA visible durante los 3 movimientos (ni frame, borde,
sombra, reflejo); tras el tercero, frase «vamos a ver cómo quedó» y SOLO al terminarla retirar la cobertura de
golpe; toma continua, iPhone en mano; elemento como `<<<element_id>>>`.
Variables (`:16`): nº personas · qué tapa · escena · idioma · qué se revela (caja/producto) · cámara · cara
visible (lip sync) o solo manos (voz en off).
Frases (`:18-20`): alemán „Eins... Zwei... Drei...“ + „Mal sehen, wie es geworden ist.“ / „Schauen wir mal wie
das aussieht.“; italiano «Uno... Due... Tre...» + «Vediamo come è venuto.». Tabla en código (`lanzar.py:140-147`)
añade inglés “One... Two... Three...” + “Let's see how it turned out.”. Cuenta de origen del prompt: ZielAlarm
(`O/CONCEPTOS.md:208`).

**Prompts de IMAGEN del 1,2,3: NO están guardados literalmente.** Solo constan ids de frame (`f3c4780c` sábana
Discomagia; `468f1726` habitación; `a2f16ec8` tienda cuatro empleados) en `PROMPT_MAESTRO_NANO_BANANA.md:111,121`
y registro. Para «FRAME DESDE REFERENCIA» el propio doc dice «El prompt literal validado está en el historial del
proyecto» (`O/ADAPTACIONES_PROMPT.md:125`). Lo único guardado es la plantilla genérica de imagen (abajo).

### 5.A Tienda + 2 empleados + sábana — vídeo (validada; `O/ADAPTACIONES_PROMPT.md:24-62`)
Cara visible, lip sync, handheld; revela pila de cajas en el carrito. Literal:
```
Use the uploaded image as the only reference. Preserve the exact composition, framing, camera angle, perspective, store environment, shelving, floor, ceiling, lighting, cart, large white sheet, and every visible background element exactly as shown. Preserve both employees exactly as they appear, including their faces, hairstyles, clothing, body proportions, poses, hand placement, and positions holding the two bottom corners of the large white sheet. Do not replace, redesign, morph, or alter any existing element.
The product boxes will be provided separately as the element "[ELEMENTO]". Do not reveal or show them until the final reveal.
IMPORTANT: Every spoken line must be in perfectly fluent native [IDIOMA] with natural pronunciation, authentic [IDIOMA] lip sync, and a native [IDIOMA] accent. No English at any point.
Create a hyper-realistic handheld iPhone video in one continuous take with subtle natural handheld camera shake.
Both employees stand exactly as shown in the reference image, each firmly holding one bottom corner of the large white sheet. The sheet completely covers the cart and everything behind it.
The employees alternate speaking while looking naturally toward the camera and occasionally at each other.
The employee on the left confidently says:
„[UNO]...“
Exactly synchronized with the word "[UNO]", both employees quickly lift the large sheet upward together a short distance and immediately lower it back to exactly its original position. The sheet must continue completely hiding everything behind it.
Next, the employee on the right says:
„[DOS]...“
Again, perfectly synchronized with the word, both employees repeat the exact same quick up-and-down movement together. After lowering the sheet, it immediately returns to its original position, completely covering everything behind it.
Then the employee on the left says:
„[TRES]...“
Once more, synchronized with the word, both employees perform the third identical up-and-down movement. After lowering the sheet for the third time, it completely covers everything exactly as before.
The product boxes must never be visible during any of these three up-and-down movements. Not even for a single frame, corner, edge, shadow, reflection, or partial glimpse.
After the third movement, while still holding the sheet fully covering everything, the employee on the right looks toward the camera and naturally says:
„[FRASE FINAL]“
Only after finishing the entire sentence do both employees simultaneously pull the large sheet completely away in one fast, smooth, coordinated motion, revealing a large stacked display of the element "[ELEMENTO]" arranged neatly on the cart. The stack should appear like an impressive retail product display, with multiple identical product boxes stacked cleanly and symmetrically.
The camera remains steady and centered on the revealed display.
Motion requirements:
Perfect native [IDIOMA] lip sync for both employees.
Accurate synchronization between each spoken number and each sheet movement.
Both employees move the sheet together with perfectly coordinated timing.
Three complete up-and-down movements with no pauses.
Realistic fabric physics, folds, tension, wrinkles, and gravity on the large sheet.
The sheet never clips through the product display.
The stack of "[ELEMENTO]" boxes remains fully concealed until the final reveal.
Stable handheld iPhone movement with subtle natural shake.
One continuous take.
No cuts, transitions, zooms, slow motion, or time jumps. <<<[ELEMENT_ID]>>>
```
Uso real: EisWerk, `eiswerk <<<692a2dcc-…>>>`, „Mal sehen, wie es geworden ist.“ (`:62`). La versión de
biblioteca `## 1,2,3` (ZielAlarm, `O/BIBLIOTECA_PROMPTS.md:291-348`) añade un bloque «Negative prompt: No English
speech, no foreign accent, … no text overlays, no subtitles, no watermarks.»

### 5.B Cocina + 1 mano + paño a cuadros — vídeo (validada; `O/ADAPTACIONES_PROMPT.md:66-86`)
Sin cara → voz en off femenina; cámara estática; revela la máquina entre toppings. Literal:
```
Use the uploaded image as the only visual reference. Preserve the exact hand, arm, skin tone, ring, nail polish, grip on the checkered cloth, kitchen countertop, wooden shelving with mugs and plants, window, radiator, milk carton, the bowls of M&Ms, Oreo pieces, and chocolate wafer pieces, the spoon with cream residue, the marble surface, and the lighting exactly as shown. Do not alter or redesign any existing element.
The young woman holding the white-and-navy checkered cloth (only her hand and arm are visible in frame, as in the reference image) smoothly raises and lowers the cloth three times in a continuous fluid sequence while saying "[UNO], [DOS], [TRES]" naturally timed with each raise and lower. After the third lower, the cloth is back down completely, covering the messy countertop setup exactly as arranged in the reference image.
Then she says "[FRASE FINAL]" and only after finishing that sentence completely, she pulls the cloth away entirely, revealing the element "[ELEMENTO]" arranged on the marble countertop among the bowls of toppings and the spoon, exactly where the mess currently is in the reference image.
Warm friendly expression throughout (audible in her tone of voice, since her face is not in frame). Realistic [IDIOMA] lip sync is not applicable since her mouth is not visible — instead, ensure natural, spontaneous vocal delivery perfectly timed with each cloth movement and word, as if she is speaking naturally off-camera while her hand performs the action.
Static shot, camera does not move. Natural soft indoor daylight from the window, consistent with the reference image. Filmed on iPhone 17 Pro Max, handheld micro-shake, raw authentic look, vertical 9:16. 5 seconds.
AUDIO
Voice: young adult woman, native [IDIOMA], natural and warm.
Dialogue, in this exact order:
"[UNO], [DOS], [TRES]."
"[FRASE FINAL]"
Pronunciation: 100% native, natural, conversational — not robotic, not dubbed-sounding.
No words added before, between, or after the two lines beyond what's specified.
FORBIDDEN: No applause. No cheering. No morphing. No melting hand or arm. No extra limbs. No robotic movement. No warping background. No silent pauses where the voice doesn't match the cloth movement. No slow movement. No pausing between numbers. No lifting cloth before finishing the sentence. No change to the kitchen background, shelving, window, or countertop items. No change to the hand's identity, skin tone, ring, or nail polish. No male voice. <<<[ELEMENT_ID]>>>
```
Uso real: EisWerk, `eiswerk-maquina <<<fee7296d-…>>>`, „Schauen wir mal wie das aussieht.“ (`:86`).

### 5.C Habitación navideña + 1 persona + tabla de madera + tapa de cocina — vídeo (validada; `:90-109`)
```
Use the uploaded image as the only visual reference. Preserve the exact person, hand and arm, skin tone, the wooden board/tray she is holding, the kitchen lid/cover placed over it, the [DECORADO] room, [ROPA], and lighting exactly as shown. Do not alter or redesign any existing element.
The woman holds the wooden board/tray with both hands, a kitchen lid covering what is on top of it. She smoothly raises and lowers the lid (or lifts and lowers the covered board) three times in a continuous fluid sequence while saying "[UNO], [DOS], [TRES]" naturally timed with each raise and lower. After the third lower, the lid is back down completely, covering the setup exactly as arranged in the reference image. The product must never be visible during any of these three movements, not even a corner, edge, shadow, or partial glimpse.
Then she says "[FRASE FINAL]" and only after finishing that sentence completely, she lifts the kitchen lid away entirely, revealing the element "[ELEMENTO]" arranged on the wooden board, exactly where the covered setup currently is in the reference image.
Warm friendly expression throughout. Every spoken line must be in perfectly fluent native [IDIOMA] with natural pronunciation and a native [IDIOMA] accent, natural spontaneous vocal delivery perfectly timed with each lid movement and word. If her mouth is visible, authentic [IDIOMA] lip sync.
Hyper-realistic handheld iPhone video, subtle natural handheld shake, one continuous take. Natural cozy indoor lighting consistent with the reference image, neutral white balance, muted natural colors, realistic skin texture with visible pores, visible natural photographic grain. Vertical 9:16.
AUDIO
Voice: young adult woman, native [IDIOMA], natural and warm.
Dialogue, in this exact order:
"[UNO], [DOS], [TRES]."
"[FRASE FINAL]"
Pronunciation: 100% native, natural, conversational, not robotic, not dubbed-sounding. No words added before, between, or after the two lines.
FORBIDDEN: No applause. No cheering. No morphing. No melting hand or arm. No extra limbs. No robotic movement. No warping background. No silent pauses where the voice doesn't match the lid movement. No slow movement. No pausing between numbers. No lifting the lid before finishing the sentence. No early product reveal or partial glimpse of the product during the three movements. No change to the room, decoration, clothing, board, or the woman's identity/skin tone. No male voice. No cuts, transitions, zooms, slow motion, or time jumps. <<<[ELEMENT_ID]>>>
```
Uso real: Discomagia (italiano), `caja-producto-discomagia <<<a1a56354-…>>>`, «Vediamo come è venuto.», pijama
navideño; Seedance 2.0, 720p, 9:16, 5 s, job `1228fd0b` (`:109`; `PROMPT_MAESTRO_NANO_BANANA.md:121`).

Otras variantes guardadas en biblioteca (no en ADAPTACIONES): `1,2,3 DISCOMAGIA` sábana decorada + Navidad +
público (`O/BIBLIOTECA_PROMPTS.md:525-561`); `1,2,3 CON LA TELA EN LA TIENDA (FLAUSCHNEST)` con tiempos por
segundo, cinco manos, cartel ZARA conservado (`:980-998`); variantes con «Drei, zwei, eins» (RufZeit, RentierGlanz,
NikolausLicht) — cuenta atrás, NO es la plantilla 1,2,3.
Límite de duración: gancho «1, 2, 3» máximo 6 s (`O/AGENTS.md:11`).

### 5.D Plantilla de IMAGEN (frame desde referencia), única guardada (`O/ADAPTACIONES_PROMPT.md:129-167`)
```
Reference image [1]: use for EXACT composition, pose, camera distance, and framing.
Image [2] is the PRODUCT REFERENCE — my own branded product box.   (si aplica)

CAMERA DISTANCE — MATCH EXACTLY, NON-NEGOTIABLE: same crop, distance, and proportion within frame as image [1].

REPLACE PRODUCT — MANDATORY, EVERY INSTANCE: replace every competitor box (held AND all in the stack/pallet) with MY product box from image [2] — reproduce its artwork, colors, text, logo and branding EXACTLY, crisp and fully legible. My brand name and logo MUST remain visible and intact on every unit.
   (variante "conservar tienda/logo": KEEP THE STORE AND ITS LOGO — keep the store facade sign/logo EXACTLY as image [1], do NOT remove/hide/blur/invent/restyle it.)

BACKGROUND — CHANGE DESIGN OF NAMED ELEMENTS (do NOT relocate, same location type): change racking color, side-shelf stock, ceiling lights, floor tone, decor style — visibly different from image [1] while staying the same type of store.

LIGHTING — CHANGE DIRECTION ONLY, NOT COLOR TEMPERATURE: neutral white balance, change only the angle so shadows fall differently. No warm/yellow cast.

THE SCENE — ONE REAL, COHERENT PHOTOGRAPH, NOT A COLLAGE: everything under the same single light source and color temperature, consistent shadows.

MAXIMUM REALISM (top priority):
- Skin: visible pores, natural texture and imperfections, no smoothing, no plastic/beauty-filter.
- Product box reproduces image [2] exactly, logo and brand text sharp and legible.
- Neutral white balance, muted natural colors, real contact shadows, visible sensor grain.
- Wide depth of field, background recognizable, slightly imperfect handheld framing.

NEGATIVE:
- Any competitor box design remaining anywhere.
- Any change in camera distance, crop, or framing from image [1].
- Removing, hiding, blurring or altering MY brand logo or text (o el logo de la tienda si se conserva).
- AI-looking, plastic, over-smooth, waxy or CGI appearance, especially on skin.
- Warm/yellow color cast, oversaturated colors, dark vignette, collage/Canva look.
- Malformed hands, extra or missing fingers.

Strict requirements:
- Product's own packaging, logo and brand text fully visible and legible.
- Same composition, camera angle, camera distance, and framing as image [1].
- Same aspect ratio (vertical, mobile photo format).
```
Para un frame 1,2,3 el producto NO debe verse (está tapado): la plantilla se usa para composición/personas/
fondo; el producto llega en el vídeo como elemento o imagen de embalaje. (Inferencia mía a partir de la mecánica;
no hay un prompt de imagen 1,2,3 guardado que lo confirme.)

---

## 6. Ejemplos

### 6.1 Almohada de viaje → HaarZauber (`S/references/ejemplos-reales.md:5-23`)
- Mecanismo: misma situación, dos personas, dos soluciones; contraste simultáneo.
- Se conservó: tren, composición delante/detrás, persona del fondo sigue con el problema.
- Cambió: problema (incomodidad → pelo despeinado con peine normal), acción (cepillo HaarZauber exacto por
  secciones), resultado (melena completa suave con ondas), duración del uso (menos sacar/guardar, más acabado).
- Fallos reales: 1.º solo dos mechones frontales; 2.º pelo fibroso; 3.º correcto. Contraejemplo: conservar a la
  persona durmiendo o ambas despeinadas al final (`:23`).
- Evidencia: pedido `app-89d8e7b16e4f41d28bb27f2e53ebd28c-19`, job `e30f67e8-…`; prompt en
  `/Volumes/T7/AUTOMATIZACION SEGA/Motor/order-preparation/app-89d8e7b16e4f41d28bb27f2e53ebd28c-19/video-preparation/v2-hair-correction-r3/manifest.json`
  (`[0].prompt.nuevo`, 2533 car.). Estructura: Image[1] apertura aprobada (mujer 11 delante, mujer 16 detrás),
  Image[2] cepillo exacto, Image[3] cepillo en mano real «use only its hand-to-brush size ratio»; tramos 0–0,8 s
  sacar/destapar, 0,8–6 s «Three broad downward brush passes … left side, then the right side, then the back
  lengths», 6–10 s «HOLD the fully finished salon-smooth brushed blowout», «The rear woman stays unchanged, still
  struggling with her ordinary comb», «never reverts to messy hair», «no magical instant morph».

### 6.2 EisWerk → WinterTasse (`S/references/ejemplos-reales.md:25-43`;
`O/memory/context/wintertasse-adaptacion-chocolate-20261108.md:1-12`)
- Conservado: estructura, ritmo, ambiente POV de snack/película, textos compatibles (regalo/novia/snack),
  adelanto del resultado al inicio.
- Cambiado: **no Genjutsu** para trasladar acciones de la heladera (`:3`); fuera nevera, congelación, leche/nata,
  pala (`:5`); chocolate SÓLIDO (Milka Alpenmilch en DE) → pulsar botón de la base (indicador naranja según ficha)
  → remover breve → fundido tras tiempo → mojar marshmallow; base en superficie estable, nunca manta/regazo;
  «helado» → chocolate/snack en textos; marca → WinterTasse.
- Corrección expresa del 08/11 (`:11-12`): UN solo frame inicial y UN vídeo Seedance largo con varias tomas en un
  prompt; no tres clips por tres frames.
- Validación: «quedó bien» a la versión POV; pidió menos tiempo removiendo. Job exacto no recuperado
  (`ejemplos-reales.md:39`).

### 6.3 EisWerk C9 → EisZwilling C3 (registro, `conceptos.EISWERK.CONCEPTO_9` vs `EISZWILLING.CONCEPTO_3`;
`O/CONCEPTOS.md:266`)
C3 = «adaptación completa de EisWerk C9» (8 sep): clip1 «1,2,3» con empleados, alemán, Seedance 6 s; clip2 mano
toma caja EisZwilling del estante, Kling 3 s; clip3 pareja prepara dos porciones M&M+caramelo, una cuchara por
persona, Seedance 10 s. Diff de prompts guardados (versión actual de cada uno):
- clip1: **mismo frame** `a2f16ec8` (mismos 4 empleados, tienda, sábana) — se reutilizó el frame sin regenerar.
  Cambios: `<<<d9cc80aa…>>>` (elemento EisWerk) → «the exact EisZwilling retail packaging supplied in the
  packaging reference» (producto por imagen adjunta `embalaje`, sin elemento); «The stack of EisZwilling boxes»;
  «large white sheet» → «large grey sheet» en la línea de conservación (en C9 actual hay incoherencia: preserva
  «white sheet» y después dice «grey sheet»). Frases alemanas, mecánica y negativos idénticos.
- clip2: frame nuevo (`909ddfd5` vs `2706c99e`); «EisWerk box artwork» → «EisZwilling box artwork», «pink» →
  «pale-blue», elemento `d9cc80aa` → `ac066f76` (elemento propio). Resto literal.
- clip3: frame nuevo (`af5afe2d`); **reescrito**: una persona en cama con bol rosa → mujer POV + pareja a su
  derecha, dos cubetas blancas con asa, tapa común y motor horizontal, selector superior derecho, cierre frontal,
  dos porciones, dos cucharas (cumple `regla_producto` de EISZWILLING: «Siempre mostrar dos recipientes con asa,
  tapa común, motor horizontal, selector superior…»); luz «warm muted» → «neutral direct-phone-flash look of the
  start image». Se conserva: estructura de receta (comer → sacar del congelador → leche → montar/encender → M&M →
  caramelo → cucharada), cortes rápidos, ASMR sin música ni texto.
- Conclusión: en «otro producto», los clips de mecánica (reveal, coger caja) se adaptan con cambios mínimos de
  nombre/color/elemento; el clip que demuestra el funcionamiento se reescribe según el producto.

---

## 7. Fallos del informe de auditoría 29/11 → pruebas (`O/reports/auditoria-claude-20261129/informe.md`)
(Las rutas son de PRINCIPAL-APP commit 7f49993, es decir, de la app actual.)

Imagen:
1. Coche, job b8fd7fba: el prompt atribuye el conductor a image2 (que es una calle) y luego usa image2/5 como
   entornos y 3/4 como reparto; pide «replicar exactamente» y conserva vestuario → sale gente/cabina originales
   (`:7`). Prueba: cada `imageN` del prompt tiene un único rol coherente con el adjunto real.
2. Supermercado, job 2ea830a1: prompt llama avatar a 2, producto a 3, caja a 4 y después fondo 2 y avatares 3/4;
   producto/caja ni están adjuntos → no reproduce el entorno (`:9`). Prueba: sin ordinales huérfanos ni roles
   duplicados; producto/caja mencionados solo si están adjuntos.
3. `frame.ts:201-220` ensambla remapeo + entorno + reparto sin reconciliar (`:11`). Prueba: placeholders resueltos
   una sola vez contra un manifiesto final.
4. `manifest.ts:338` remapea por rol/ordinal de manifiesto reconstruido y conserva referencias no encontradas
   (`:11`). Prueba: referencia no encontrada → error, no se conserva.
5. `pinterest.ts:1112-1132` cae al prompt base + sufijo si falta el reescrito o cambia su hash (`:11`). Prueba:
   fallback marcado y bloqueado/reescrito, no enviado contradictorio.
6. `withPinterestRoles:129-135` añade instrucciones sin quitar las anteriores (`:11`). Prueba: el prompt final no
   contiene instrucción de entorno antigua y nueva a la vez.
7. `checkImagePrompt` (`prompt-check.ts:98-114`) solo mira vocabulario y presencia de números; `frame.ts:219-220`
   solo bloquea errores → contradicciones pasan (`:13`). Prueba: los dos prompts reales deben dar issue.
8. Una referencia principal de entorno por toma; personas de referencias no son identidad (`:15, :22`).

Edición:
9. `montador/montador.py:993`: corta reintentos sin exigir `chk.ok` y termina sin error (`:31`). Prueba:
   autocomprobación fallida ⇒ estado ≠ hecho.
10. `montador/montar_auto.py:535`: `ok=True` con autocomprobación negativa (`:32`).
11. `montador/montar_auto.py:451`: réplica sin informe fabrica `ok=True` (`:33`). Prueba: falta informe ⇒ pendiente.
12. `montaje-nube.ts:788/886/893`: solo mira `result.ok`, marca `done` sin `check.ok` (`:34`).
13. `edits.ts:690` cleanSelfCheck convierte el valor sin rechazar (`:35`).
14. `montaje-nube.ts:289-317`: sin almacén/enlace/Mac/descarga «se monta sin ella» (`:39`). Prueba: réplica sin
    referencia ⇒ pendiente/fallo, no montaje.
15. `montaje-nube.ts:515, 598-611`: fallo de descarga/lectura ⇒ «patrón de siempre» (`:40`).
16. `montaje-nube.ts:388-395` fallbackSong = la más reciente con drop (`:41`); `677-680` la inserta si falta
    canción (`:42`). Prueba: réplica sin canción identificada nunca recibe una canción arbitraria.
17. `cambio-montaje.ts:58-68, 108-118, 138-145`: el esquema de cambios no tiene clips/intervalos (`:46-48`);
    `149-155` guarda el resumen como hecho (`:48`); `montaje-nube.ts:656-659` «Cambio pedido aplicado» (`:49`).
    Prueba: «quita el segundo clip y conserva todo lo demás» ⇒ orden tipada de corte o rechazo, nunca «aplicado».
18. `montador.py:49-67` patrón TOP10 EisWerk (hold 0,45 s, cuerpo 0,6–1,5 s, final 1,5–3 s) y FPS 24 fijo en
    `:38` (`:53`). Prueba: réplica conserva duración/ritmo/FPS de la referencia.
19. `montar_auto.py:208-219` tope global 6 s a todos los ganchos (`:54`). Prueba: solo cuenta atrás/1,2,3 ≤ 6 s;
    regalo pop y caída de café ≤ 3 s; resto sin tope (coherente con `O/AGENTS.md:11`).
20. `montar_auto.py:360-380` réplica cae a auto/patrón sin edición de referencia (`:55`).
21. `montar_auto.py:239-268` si no cuadra el nº de cortes, recorta proporcionalmente desde el inicio de cada toma
    sin entender acción/frase (`:56`). Prueba: ningún recorte corta un revelado ni una frase.
22. Operativo: log `principal-agente.log` 29/11 «Codex no tiene sesión de ChatGPT» y 502 (`:60`). Prueba: caída
    del agente ⇒ aviso y pendiente, no fallback silencioso.

---

## 8. Prompts reales guardados de un concepto multiclip

Concepto **EISWERK CONCEPTO_9** (registro; tres clips en orden; nombres «Lote 19/09 vídeo 2 C9 clip 1/2»,
«Lote 18/09 EisWerk C9 clip 3 vídeo 1»).

clip1 — Seedance, 6 s, 720p nativo, frame `a2f16ec8-6275-492a-8e38-d2f024fadb50`, job `d5ea8802…`,
`imgcomplementos: ["embalaje[embalaje]", aviso lista negra «hyper-realistic» … «no lo reescribo sin que lo
pidas»]`, `regeneracion_guardada.version "2026-09-12-literal"`, `prompt_sha256 88f80c93…`. Texto (4240 car.)
idéntico a la plantilla 5.A con «all four employees», «far left/far right», «large grey sheet» y elemento
`<<<d9cc80aa-4f3e-41c0-b45f-6c13a50145fe>>>`, frases „Eins...“ „Zwei...“ „Drei...“ „Mal sehen, wie es geworden
ist.“, más bloque «Negative prompt» (ver EisZwilling C3 clip1 en §6.3, que es el mismo salvo producto).

clip2 — Kling, 3 s, frame `2706c99e-3fb7-4a75-91c4-697f7f14cceb`, job `1b54bb26…`:
```
Start from the provided image as the exact first frame; keep the hand, the EisWerk box artwork, the shelf, the pendant lamps and the lighting identical. Hyper-realistic handheld first-person POV iPhone video, one continuous take with subtle natural camera shake. The hand finishes lifting the pink EisWerk box off the shelf and pulls it in towards the camera, turning it slightly so the front artwork faces the lens clearly. Natural hand movement and real weight, real contact shadows, neutral shop white balance, visible sensor grain, no CGI, no plastic, no collage. Vertical 9:16.
The exact EisWerk box is the supplied element <<<d9cc80aa-4f3e-41c0-b45f-6c13a50145fe>>>; preserve its printed packaging as shown in the starting frame.
```

clip3 — Seedance 10 s, 480p → ByteDance upscale 2160p/60 fps, frame `f5e23558-264c-40a0-b055-603b33febe2a`,
job `0bcca723…`, `imgcomplementos: ["articulo_rosa[articulo] ← se ve el articulo (rosa)", …]`:
```
Hyper-realistic vertical 9:16 UGC-style product video, casual iPhone footage, one continuous 10-second piece with fast hard cuts between short scenes. ASMR ambient sound only. No background music, no voiceover, no dialogue, no text overlays, captions or on-screen graphics of any kind.

A person wearing a grey long-sleeved shirt is sitting on a bed covered with a cream knitted blanket, a television playing a show and warm string lights on the wall behind, holding a pink bowl of soft-serve ice cream topped with colourful candy-coated chocolates and caramel sauce in one hand and the clear top of the pink egg-shaped ice cream maker in the other. They get up and pull the assembled machine out of the freezer, then carry it back to the bed and sit down. They steady the bowl on the blanket and pour whole milk from a carton into it. They fit the clear top on and press the white button with a finger, and the paddle starts turning the milk over. While it churns they pour colourful candy-coated chocolates in through the opening in the top, then drizzle caramel sauce from a squeeze bottle in after them. Finally they hold the pink bowl of finished ice cream and lift a spoonful of it, caramel running off the edge of the spoon, bringing it closer to them.

Keep the product exactly as in the start image. Real contact shadows, warm muted low-contrast colours, visible sensor grain, natural hand movement, no CGI, no plastic look, no collage. Maximum realism, like a real phone recording.
```

Adaptación guardada de clip3 a EisZwilling (EISZWILLING C3 clip3, frame `af5afe2d…`, job `ecb7d34c…`):
```
Hyper-realistic vertical 9:16 UGC-style product video, casual iPhone footage, one continuous 10-second piece with fast hard cuts between short scenes. ASMR ambient sound only. No background music, no voiceover, no dialogue, no text overlays, captions or on-screen graphics of any kind.

A woman wearing the sleeves in the start image sits beside her adult male partner, seen from her first-person viewpoint, with the same Christmas room, television and blanket. They each have their own removable white handled EisZwilling cup of soft-serve ice cream topped with colourful candy-coated chocolates and caramel sauce, and their own spoon. Her hands remain the viewpoint hands and his face stays visible at her right. The common lid and motor are off camera in this opening tasting moment. The woman gets up and pulls the complete white two-cup EisZwilling machine out of the freezer, then carries it back to sit beside her partner. The machine has its full-size common base, two independent white handled cups and a transparent common lid under a horizontal white motor housing, exactly as in the supplied article reference. They steady the two-cup machine and pour whole milk from a carton into each cup, preparing a separate serving for each person. They fit the shared transparent lid and white horizontal motor on both cups, secure the front closure and turn the upper-right rotary selector. Both paddles start churning the milk in the two cups. While both portions churn they add colourful candy-coated chocolates through each cup opening, then drizzle caramel sauce from a squeeze bottle into each serving. Finally they remove the common lid and each take their own white handled cup of finished ice cream. She scoops from her cup and he scoops from his with his separate spoon; they both lift their spoonfuls toward themselves, with caramel running from the edges. Keep her first-person viewpoint and his position beside her.

Keep the product exactly as in the start image. Real contact shadows, natural low-contrast colours and the neutral direct-phone-flash look of the start image, visible sensor grain, natural hand movement, no CGI, no plastic look, no collage. Maximum realism, like a real phone recording.
```

---

## 9. Lo que NO existe / no se encontró
- Prompts de imagen literales de los frames 1,2,3 (tienda/cocina/habitación): no guardados (solo ids de frame).
- Número de versión de concepto: no existe; la última escritura en el registro es «la versión».
- Código que adapte automáticamente producto/personas/escena de un prompt: no existe; solo idioma, elementos y
  regex declaradas, más detectores de restos. En la app, la adaptación es una instrucción de texto a Codex.
- `adaptar.py` no está conectado a nada (solo aparece en `EDITOR/muros_cambiados.log`).
- Job exacto de la versión WinterTasse aprobada: no recuperado (lo dice la propia skill).
- `EISWERK C9` no tiene descripción en `CONCEPTOS.md` (solo «C9 completo» regenerado el 10/09, `:128`); su
  contenido sale del registro.
