# Producción con la app: qué pedir y cómo (1/2: modos, tarjeta, imagen, Pinterest y tomas)

Fuentes: /Volumes/T7/PRINCIPAL-APP/CLAUDE.md · reglas/video-seedance.md · reglas/video-genjutsu.md · reglas/imagen-nano-banana.md (leída casi entera; los cuatro ejemplos de prompt íntegros no) · reglas/doblaje-del-dialogo.md · reglas/referencias-pinterest.md · docs/desde-cero.md · docs/reglas-motor-del-dueno.md · docs/skills-instaladas.md (solo lo que toca a vídeo) · docs/prompt-maestro-muse.md · docs/conector-muse.md y docs/muse/SKILL-MUSE.md (leídos en el worktree .claude/worktrees/heuristic-brahmagupta-443596, porque el checkout principal está 5 commits atrás y no los tiene) · docs/reglas-origen/memory-context/ (ritmo-musica-voz-edicion, wan-prime-solo-video, wan-prime-cambios-minimos, wan-prime-creditos-20261107, seedance-escala-mano-20261105, upscale-theia-1080p, object-swap-textos-fondos-20261117, producto-del-video-sin-mockup, fondos-organicos-tiendas-reales-20261105, pinterest-seleccion-manual-20261117, identidades-personas-animales-genjutsu-20261106, edicion-opcional-y-wan-simple) · docs/reglas-origen/skills-codex/higgsfield-genjutsu/ (SKILL.md, references/prompts.md, references/object-swap-producto.md) · docs/reglas-origen/raiz/LOGICA_SISTEMA_NANO_BANANA.md · memoria del dueño (muffelgruen-wan-prime, una-imagen-por-intento, ordenes-tal-cual, regenerar-solo-el-plano, doblaje-elevenlabs, parametros-antes-de-enviar) · reports/App de vídeos IA profesional.md · cerebro-productos/ (README, metodo, arquetipos, diario, parte de productos) para no repetir · y, para costes, tiempos y casos reales: docs/audio-seedance.md, docs/plan-de-produccion.md, docs/doblaje-elevenlabs.md, docs/decisiones-doblaje-dialogo.md (solo cifras), docs/piloto-pedido-54/entrega-completa.md, docs/reports/Herramientas automatización vídeos IA.md (sección Costes), docs/plan-de-la-tarjeta.md, docs/correcciones-acumuladas.md, docs/correccion-solo-tramo.md, docs/avatares-variados.md, docs/avatar-siempre-de-pinterest.md, docs/persona-obligatoria-sin-avatar.md, docs/canciones-personalizadas.md, docs/eiswerk-variantes-de-color.md, docs/velocidad-desglose-20261204.md, docs/salida-rotulos-fase-y-escala.md, docs/casos-aprobados.md, docs/ejemplos-aprobados.md.

Este documento es **conocimiento, no reglas**: explica qué hace hoy la app, qué le ha funcionado a Emmanuel y por qué, para que Muse rellene bien un plan de lote (`crear_lote_desde_plan`, ver `docs/conector-muse.md`). Nada de lo que aquí se describe lo cambia Muse: las reglas del motor las decide solo Emmanuel (ver `CLAUDE.md`). Para el método de elegir producto, ángulo y nicho, ver `metodo.md` y `arquetipos.md`; este archivo habla solo de producir el vídeo una vez elegido el concepto.

Marcas: **[medido]** cifra o resultado real con su origen · **[suyo]** lo dijo o decidió Emmanuel (con fecha) · **[vídeo]** lo dice un curso o vídeo · **[app]** cómo lo hace hoy la app · **[supuesto]** deducción sin prueba.

---

## 1. Lo que Muse controla desde el plan y lo que no (EisWerk, HaarZauber, MuffelGrün y todos)

- [app] El plan de Muse tiene `tipo: replica | nicho` por concepto. `replica` crea un vídeo «Replicar» con el **modelo de réplica por defecto de la app** (Genjutsu Motion Transfer, salvo que la tarjeta o el producto digan otro). `nicho` crea un vídeo «Desde cero» con esa referencia (cortes y duración de cada toma), siempre con Seedance 2.5. Fuente: `docs/conector-muse.md`.
- [app] El plan **no tiene campo de modelo, de variante ni de avatar**: los tres salen «Automático» o de lo que escriba Muse en el texto libre (gancho, texto en pantalla, tomas, audio, CTA, descripción). Todo va a «Cambios específicos» (réplica) o a «Tu idea» (desde cero). Por eso lo que Muse escriba ahí tiene que decir las cosas importantes con palabras: variante, tipo de persona, sitio, qué se conserva.
- [suyo] Lo que se escribe en la tarjeta se cumple **tal cual** en imagen, clip y montaje (orden de Emmanuel, 28/11/2026, tras aprobar KreuzKapuze vídeo 16: «EXACTAMENTE eso es lo que quiero que haga la automatización cuando pida órdenes, que las cumpla tal cual»).
- [suyo] Todo parámetro (traducción, canción, modelo, variante, avatar, indicaciones) se decide **al crear el lote**, antes de generar; después Emmanuel solo aprueba o rechaza (29/11/2026, «Parámetros antes de enviar»). Un plan de Muse con la canción y el idioma bien dichos evita la pregunta obligatoria «¿Qué canción?».
- [suyo] MuffelGrün (06/12/2026): sus réplicas se hacen con **Wan 3.0 Prime**, aprobado como forma de trabajo «de este producto haré los vídeos de esta manera». Solo MuffelGrün; no se generaliza a otros productos sin preguntarle. [supuesto] Si Muse propone una réplica de MuffelGrün, debe saber que el modelo vendrá de la configuración del producto/tarjeta, no del plan.

---

## 2. Los modos de producción y cuándo conviene cada uno

### Tabla rápida (Genjutsu Motion Transfer, Genjutsu Object Swap, Wan 3.0 Prime, Seedance 2.5 / «desde cero»)

| Modo | Qué hace | Cuándo conviene | Límite o riesgo conocido |
| --- | --- | --- | --- |
| **Genjutsu Motion Transfer** (modelo por defecto de réplica) | Recrea la escena con referencias nuevas (persona, producto, entorno) conservando movimiento, cámara, cortes y tiempos del vídeo fuente. Un solo clip con el vídeo entero + imagen de apertura aprobada | Réplica 1:1 de un viral de la competencia con **tu** producto: EisWerk, HaarZauber, PlusterMaler, ReifenGlanz, FalterPfote | Mayor margen de cambio visual: hay que vigilar color, forma y escala del producto [app]. Ha cambiado ropa de ciclismo por ropa de casa en el primer plano (ReifenGlanz 5) y se arregló regenerando solo ese plano [suyo, 28/11/2026]. Seedance/Genjutsu bloqueaban el gesto de MuffelGrün (nsfw / ip_detected) |
| **Genjutsu Object Swap** | Sustituye elementos identificados (persona, producto, ropa, fondo) y conserva el resto | Cuando importa la fidelidad del producto y de la escena y solo cambian cosas concretas («solo cambia el perro») | Hay que decirle todos los entornos y borrar todos los textos originales; si se elige, no se cambia de modo en silencio [app] |
| **Wan 3.0 Prime** | Vídeo fuente + imágenes de referencia + prompt **corto**; genera su propio audio. 720p por defecto, créditos normales | MuffelGrün (pasó el filtro donde fallaban los demás y hace el gesto) [suyo, 06/12/2026]; réplicas donde se quiere cambiar fondo y personas con pocas palabras | Prompt corto: no se reconstruye el vídeo con listas de muebles. Texto traducido dentro del prompt puede salir deformado (ver §10, parte 2); máx. 10 imágenes de referencia [app] |
| **Seedance 2.5** (clip generado, y base de «Desde cero») | Escena nueva, toma a toma, con prompt escrito y audio propio; 480p, 9:16, `omni_reference` | Conceptos del nicho (`tipo: nicho`) y tomas que no existen en la referencia (colores, cuenta atrás, antes/después). Hasta 15 s por generación | Mínimo ~3 s por ventana; mal con planos de menos de 3 s, texto impreso en primer plano y escala de producto sin mano [app/vídeo] |

### Reglas de elección que ya aplica la app

- [suyo] **Por defecto**, la réplica es Genjutsu Motion Transfer (orden del 29/10 y 24/11/2026). Si Emmanuel elige otro modelo en la tarjeta, se respeta y nunca se cambia para ahorrar créditos.
- [app] **«Desde cero» es siempre Seedance 2.5**, sin mirar el selector ni la nota. Un fallo real (lotes 45 y 47, ReifenGlanz, 05/12/2026): el selector decía Genjutsu y la nota pedía Seedance; la app lo tomó por contradicción y paró con «¿Qué modelo debe usarse?».
- [app] Si Genjutsu no puede, la app lo resuelve sola: un tramo de menos de 3 s se hace con Seedance; un clip bloqueado por el filtro de Higgsfield rehace antes la imagen inicial sin cuadros ni pósteres con personas.
- [app] Si la tarjeta mezcla modelos («replica los dos primeros clips con Genjutsu y el resto con Seedance»), hay **un clip por modelo y vídeo**: el tramo recortado en Genjutsu y UN clip de Seedance con todas las escenas dentro; nunca un clip por toma. Fallo real: lote 17, vídeo 144 (replicó la referencia entera dos veces, 39 créditos cada vez, sin hacer las tomas pedidas); con el plan nuevo se prevén 61 créditos (tramo 16 + tomas 17 + 14 + 14) en vez de 94 gastados.
- [suyo] **Un solo frame por vídeo** (25/11/2026) y un solo clip con el vídeo fuente entero y su Topaz; nunca clip por clip ni empalmes por sitios. Excepción expresa del 05/12/2026: «desde cero» lleva una imagen de inicio por escena.
- [suyo] **Los vídeos de réplica deben tener el producto de Emmanuel** (memoria «Replicar = con mi producto»). [app] Una norma anterior (16/10/2026, «producto del vídeo sin mockup») mandaba no adjuntar nunca imágenes de producto en Genjutsu; está superada por las órdenes posteriores (29/10/2026: adjuntar la referencia exacta de artículo/embalaje si aparece después; 12/2026: sustituir siempre el producto). Si Muse lee documentos antiguos, lo vigente es lo posterior.

### Cuándo elegir réplica y cuándo «desde cero» (criterio para el plan)

- [supuesto] **Réplica** si hay un reel concreto que ya funciona y su acción se puede hacer con tu producto sin cambiar la mecánica (cuenta atrás con tela, destape de caja, proceso de receta). Es lo que mejor conserva ritmo, cortes y gancho. Encaja con el «1:1» de `metodo.md` §5.
- [supuesto] **Desde cero** (`nicho`) si el concepto es del nicho pero el producto no aparece en el reel de referencia, o si hay que inventar tomas (la referencia solo aporta ritmo y cortes). Más margen creativo y también más riesgo de que las personas o el producto salgan raros; requiere describir toma a toma.
- [suyo] En «desde cero» la referencia aporta **solo** cortes, duración de cada plano, canción (sin la voz) y momento y estilo de los rótulos. Nada de lo que se ve pasa al vídeo (28/11/2026). Sin referencia, el vídeo se hace igual con 1–2 s por plano y 8–15 s totales por defecto, salvo que se pida otra cosa (04/12/2026).

---

## 3. El flujo de la app y dónde para (para saber qué esperar de un lote)

- [suyo] Flujo automático: referencia → desglose → imagen → clip → montaje, sin cotizar ni pedir confirmaciones (reglas fijas del 23/11 y 03/12/2026). Sin avisos ni «riesgos» pintados.
- [suyo] **Única parada rutinaria: mirar la imagen** y aprobar o rechazar. Rechazar es corregir: escribe la corrección en «¿Qué corrijo?» y sale **un solo intento nuevo** con ella; nada se regenera a sus espaldas y los otros vídeos del lote siguen (29/11/2026).
- [suyo] Cada intento de imagen genera **una sola imagen** (`count 1`); el trabajo está en preparar bien prompt y referencias para que esa salga bien (27/11/2026).
- [suyo] Solo hay **preguntas obligatorias**, una cada vez: avatar obligatorio sin elegir, variante, canción, falta la foto del artículo, falta de saldo al enviar, Higgsfield sin conectar, un fallo que no se repite solo porque cuesta.
- [app] Cada corrección se acumula en el mismo vídeo: el intento 3 lleva las correcciones 1 y 2 numeradas (si dos se contradicen, manda la última). Solo los **fallos de ejecución** repetibles (manos de más, se ve falso, fondo o personas sin cambiar, producto deformado, texto mal escrito, caja cortada) se aprenden como preferencia del producto; lo que dice *qué debe salir en ese vídeo* (quién, cuántas personas, ropa, sitio) se queda solo en ese vídeo (29/11/2026; caso 122 KreuzKapuze).
- [app] Una corrección localizada (06/12/2026) regenera **solo el rango pedido** y empalma con el resto; la generación inicial sigue siendo un clip completo. Aprobado el 28/11/2026 con ReifenGlanz 5 («PERFECTO»).
- [suyo] **Nada es «hecho» sin un vídeo real** revisado fotograma a fotograma contra la tarjeta (CLAUDE.md). [app] Banco de casos aprobados (`casos-aprobados/`) protege lo ya aprobado.

---

## 4. Qué escribir en la tarjeta (nota, adaptación, «Cambios específicos») para que salga bien

### 4.1 Lo que la app hace con el texto

- [app] Las indicaciones se convierten en un **plan de la tarjeta**: órdenes numeradas con sus fases (desglose, imagen, clip, montaje) que luego se comprueban orden por orden con visión; una orden sin cumplir impide guardar el montaje y devuelve la fase afectada. Una orden ambigua termina en una pregunta concreta. Fuente: `docs/plan-de-la-tarjeta.md`.
- [app] Lo calculable se calcula sin interpretar: «los dos primeros clips», «los 3 primeros planos», «los N últimos clips del cuerpo», «hasta el clip N» se convierten en segundos con los cortes reales del reel. KreuzKapuze 16 salió bien así: replicado cortado en 7,6 s y exactamente los dos últimos planos del cuerpo.
- [app] Cada acción enumerada es una escena propia en el orden escrito; si una acción no tiene escena, se pregunta. Caso 144: 1) pone el producto en la bici, 2) el camión pasa por su lado, 3) de lado con aro azul, 4) de lado con aro amarillo.
- [app] Un sitio nombrado manda: «que sea en Lidl» o «el mismo cruce del camión» fija el sitio de esa toma en la búsqueda de Pinterest y en el prompt.

### 4.2 Cómo escribirlo (receta)

1. [app] **Acciones visibles y verificables**, una frase por toma, con su duración si importa: «0–2,5 s: la mano levanta la tela y aparece la caja EisWerk; 2,5–5 s: …». «Un coche que se acerca mientras el perro sale corriendo» obliga a que el coche se mueva y se acerque en esa toma; un coche aparcado o faros lejanos no cumplen (FalterPfote 11, piloto 54).
2. [suyo] Di **qué se conserva y qué cambia** («cambia la máquina rosa y su caja por la variante blanca con fresas y su caja oficial; conserva la extracción del congelador, el orden de la receta, la escala en mano y el ángulo de cada toma»). Es la fórmula que usa el motor para cumplir órdenes.
3. [suyo] «Solo cambia X» conserva todo lo demás: se respeta literalmente («solo el perro» → Object Swap, sin tocar sofá ni fondo).
4. [suyo] Una orden de **sitio** y una de **variante** valen para todo el vídeo (variante, 26/11/2026) o solo para ese tipo de sitio (entorno, 26/11/2026): hay que decir cuál. «Que sea en Lidl» solo vale para las tomas que en la referencia pasan en una tienda; una oficina pasa a otra oficina, no a un súper.
5. [suyo] **Número de personas y quién**: «tres personas de pie musulmanas» (KreuzKapuze 122) es una indicación de ese vídeo; no se convierte en regla. Si no se dice, las personas cambian respecto de la referencia salvo conservación expresa.
6. [app] **Diálogo**: escribirlo ya traducido al idioma del anuncio y decir quién lo dice y en qué toma. En Seedance la frase se manda literal y la voz sale sincronizada con la boca; en «desde cero» cada toma lleva su `speech`.
7. [app] **Duraciones**: cualquier duración, ritmo o número de tomas que se indique tiene prioridad sobre los valores por defecto (04/12/2026); si se escribe una duración total que no cabe en una generación (15 s en Seedance), la app acorta las escenas en proporción y lo dice.
8. [app] No escribir parámetros (resolución, bitrate, duración del clip, créditos): los fija la app. Tampoco nombres de marca del producto de la referencia: el producto se describe de forma genérica y la marca propia solo aparece como marca física impresa.

### 4.3 Ejemplos de órdenes que funcionaron (textuales de Emmanuel; no son plantillas universales)

- [suyo] Wan 3.0 Prime, 15/10/2026: «cambia el fondo por una habitación más moderna con decoración navideña» seguido de la sustitución literal del texto («The Christmas gift nobody knew they needed 🍦🎁» → «Das Weihnachtsgeschenk, von dem niemand wusste, dass er es braucht 🍦🎁»). Confirmó que obtuvo el resultado deseado.
- [suyo] Wan, 15/10/2026: «quiero que cambies a la mujer por una mujer alemana de 50 años en una casa promedio de alemania, traduce el texto del video al aleman y cambia las insignias de la usa por alemania». Dice que le funcionó; no copiar edad, género ni país a otras escenas.
- [suyo] KreuzKapuze 16: «replica solo hasta que saca el buzo de la caja; del cuerpo usa solo los dos últimos clips» (resultado aprobado con exactitud).
- [suyo] ReifenGlanz 5: corregir «solo el primer plano» → se recortó la referencia a 0–4,7 s y se regeneró ese tramo con Genjutsu desde la imagen aprobada, sin avatares de biblioteca, y se empalmó con el resto (aprobado 28/11/2026).

### 4.4 Cosas que hacen fallar una tarjeta

- [app] Mezclar instrucciones contradictorias (selector de modelo ≠ lo que pide la nota): la app a veces paró con una pregunta en vez de seguir (ReifenGlanz, lotes 45 y 47).
- [app] Pedir cosas que dependen de nombres con derechos: «dibujos de Elsa y Anna, Paw Patrol y Peppa Wutz» (lote 47, vídeo 15) hizo que Higgsfield bloqueara la imagen tres veces con el mismo prompt; ahora, tras un bloqueo, se rehace el desglose describiendo cada personaje **solo por su aspecto**, sin nombres ni marcas. [suyo] Aun así, en orgánico se permiten marcas, tiendas y personajes de terceros (25/11/2026): solo se reescribe el intento que Higgsfield bloquea, sin convertirlo en regla.
- [app] Un póster de una actriz real en la pared de un fondo de HaarZauber hizo que Higgsfield bloqueara los clips (`ip_detected`) con cualquier prompt (lote 3): los fondos van sin cuadros ni pósteres con personas, y lo que traiga el entorno que sube Emmanuel se queda tal cual.
- [app] Pedir una cosa que su modelo no puede (p. ej. gestos que Seedance/Genjutsu bloquean) obliga a cambiar de modelo; se lo dice Emmanuel, no se hace en silencio.

---

## 5. Imagen inicial con Nano Banana (frame de apertura): la receta

**Aplica a EisWerk, HaarZauber, FalterPfote, PlusterMaler, MuffelGrün y a cualquier producto.** Nano Banana 2.1 a 2K (nunca 4K: sobre-afila los poros) [app]. La imagen inicial es el principal determinante del resultado final [suyo, 01/10/2026].

### 5.1 Qué es el frame y qué no

- [app/suyo] La imagen de referencia (captura del reel) es **materia prima**, nunca el frame final. Se genera una imagen nueva tomando de la referencia composición, pose, encuadre y acción, y cambiando producto, persona, fondo, idioma. Solo es «frame» cuando Emmanuel la aprueba. Fuente: `LOGICA_SISTEMA_NANO_BANANA.md` y `reglas/imagen-nano-banana.md`.
- [app] **Siempre** se aplican los cambios estándar, sin que se pidan: producto de la referencia → el artículo de la cuenta (todas las instancias, también las apiladas de fondo); persona → avatar de la cuenta; fondo rediseñado; luz solo en dirección, no en temperatura de color; realismo máximo; texto de escena en el idioma del mercado.

### 5.2 Estructura del prompt (método aprobado, 23/11/2026, copiado tal cual de Codex)

- [app] Ocho párrafos en prosa en este orden: composición (qué conserva de la imagen 1: acción y primer plano, con porcentajes de tamaño y momento) → identidad (solo del avatar con su número) → producto (exacto, sin anticipar un reveal) → entorno (la foto «es el fondo EXACTO, no una inspiración», con 6–12 elementos y su posición: izquierda/derecha/centro/primer plano) → luz (de la foto de entorno) → realismo (foto de realismo solo para textura) → negativos concretos de la toma → formato (9:16, sin textos, solo rótulos físicos).
- [app] **Orden de los adjuntos**: 1 fotograma original (composición), después artículo y caja **solo si se ven en esa toma**, la sala, el avatar y al final la foto de realismo. Con el fotograma seguido del avatar y del producto, las manos y el objeto del original se quedaban «pegados»; con este orden se vuelven a iluminar con la luz de la sala (prueba del 23/11/2026).
- [app] Los párrafos de luz, realismo, negativos y formato los pone el código literalmente; lo que redacta Claude son composición, identidad, producto y entorno mirando de verdad la foto.
- [suyo] La imagen **empieza igual** que el fotograma original (24/11/2026): si en la referencia una mano agarra algo, en la imagen agarra el producto de la cuenta o su caja, nunca una mano vacía; si hay estantería con cajas, se llenan con las cajas del producto.

### 5.3 Qué funciona (con el caso que lo enseñó)

- [medido] «Use the real Christmas bedroom from image 2» y «German family kitchen, candid view» devolvieron la habitación del original y fueron rechazados. Se aprobaron al escribir «Reference image N is the EXACT requested background, not an inspiration» + la lista de elementos con posiciones + «Do not add a bed, laptop, notebook…» (EisWerk, salón y cocina).
- [medido] Los prompts antiguos eran 10.400 caracteres en bloques de mayúsculas (`CRITICAL —`, `NEGATIVE:`, veinte prohibiciones) y trabajaban contra el resultado; el bueno eran 4.900 caracteres en párrafos corridos. Tres bloques o más ya es demasiado. [suyo] El frame del Lidl (02/09/2026): «este tipo de resultado es el que busco en TODAS las imágenes», aprobado tras siete intentos.
- [app] Negativos en positivo: en vez de «no cars», «an empty, deserted street»; en vez de «no studio lighting», describir la luz fea que sí hay («lit only by the shop's recessed ceiling fluorescent tubes»).
- [app] Piel: poros y textura según edad, tono desigual, rojez, asimetría natural, brillo en frente y nariz, «keep it subtle and true to life, without smoothing». La piel es la prioridad nº 1 [suyo]. Se verifica sobre la imagen a tamaño móvil, no se da por buena por escribir «poros».
- [app] Afilado por zonas: cartón, letras, tela y pelo nítidos; paredes y sombras lavadas por la reducción de ruido. Perspectiva de la cámara principal del móvil a 1x (se quitó el «24 mm» y las «líneas arqueadas»: producía esquinas negras tipo ojo de pez).
- [app] **Luz de la foto de entorno = autoridad** sobre cualquier otra referencia: se reilumina avatar y producto con su dirección, color, contraste y sombras de contacto; «coherencia no significa luz plana».
- [suyo] La imagen de entorno del dueño manda (25/11/2026): misma habitación con TODOS sus objetos nombrados uno a uno con su posición (portátil, peluche, plato de galletas, manta…), sin quitar ni ordenar nada; solo se reencuadra para meter acción, manos y producto; pantallas con contenido neutro.

### 5.4 Qué no funciona (y por qué)

- [medido] Lista negra de palabras (no usar nunca): `cinematic`, `studio lighting`, `softbox`, `golden hour` (el default más pegajoso), `color grading`, `moody`, `dramatic lighting`, `professional photograph`, `editorial`, `hyperrealistic`, `8K`, `masterpiece`, `bokeh`, `shallow depth of field`, `flawless skin`, `dewy`, `airbrushed`.
- [medido] Un ajuste posterior automático para igualar la firma tonal de la foto real subió la temperatura de +14,7 a +34,3 y salió **amarilla**: Emmanuel lo rechazó al verlo. Las medidas sirven para diagnosticar, no para corregir; si algo se desvía, se cambia el prompt y se regenera. Se aprueba el crudo del modelo.
- [vídeo/medido] JSON o metadatos tipo EXIF en el prompt: placebo comprobado; ISO y obturación no tienen evidencia; focal y apertura sí se controlan.
- [app] Pedir «usa image N como fondo» o «un salón alemán» sin detalle: Nano Banana devuelve la habitación del original.
- [suyo] Rechazos concretos de realismo (03/10/2026): selfie con luz muy rellenada y detalle limpio igual en todos los planos (EisWerk POV, salón compuesto) y tienda con avatar tratada uniformemente: añadir poros no arregla la uniformidad. Lo que sí vale: variación de exposición y de detalle justificada por la luz y la captura.
- [suyo] Dominante verdosa, piel alisada, luz uniforme y producto «recortado y pegado» (tanda KaffeeBild/EisWerk del 01/10/2026): rechazados como patrón estético.
- [app] No inventar la firma estética: no repetir roble, paredes verdes, guirnaldas, sofás y árboles; el color viene de objetos reales del lugar (rótulos, ropa, productos), no de un arcoíris de cajas.
- [medido] **No anticipar un reveal** (error real del 31/08/2026): si el vídeo revela el producto (quitar la sábana, abrir la caja, girar la cámara a la estantería), la imagen inicial no lo enseña; las estanterías llevan stock variado, nunca un muro de cajas iguales. Si el producto va tapado todo el clip, solo se adjunta el embalaje.

### 5.5 Efecto del producto (FalterPfote)

- [app] Cuando el producto «funciona» con un efecto visible (la proyección del collar de FalterPfote), un solo paso no basta: el efecto del vídeo original sobrevive. La app hace un segundo paso corto de edición con la foto del producto funcionando («Edit image 1. Change only the [efecto]; … Erase it completely and draw instead the exact [efecto] of image 2») y comprueba con visión que la forma coincide. Cuesta una ronda de imagen más. El efecto del original (unas alas tipo dragón) nunca se conserva. Nunca se borra el funcionamiento visible del producto al quitar textos.

---

## 6. Referencias de Pinterest, entornos y tomas

### 6.1 Pinterest siempre (EisWerk, HaarZauber, FalterPfote, ReifenGlanz)

- [suyo] Toda imagen inicial lleva fotos **reales de Pinterest** de la escena (también al regenerar), pedido tres veces (22–23/11/2026); orden del 24/11/2026: busca siempre en Pinterest con los filtros de Emmanuel: vertical, alta calidad, realista, hecha con iPhone, orgánica de usuario; nada cuadrado, horizontal, profesional, de estudio, stock, render ni retocado. El banco de referencias aprobadas (44 + las que él sube) solo es respaldo.
- [app] Los filtros se aplican tres veces: en las consultas (palabras de foto de móvil: «iPhone Foto», «Handyfoto», «pov»…; nunca «professional», «studio», «aesthetic»), en el corte por medidas (alto/ancho ≥ 1,2 y lado largo ≥ 1000 px) y en la elección con visión.
- [app] Consultas cortas (3–7 palabras), la primera en el idioma del mercado. Ejemplos que funcionaron: `Wohnzimmer Weihnachten Fernseher Sofa echtes Zuhause` (EisWerk salón), `open home freezer kitchen eye level photo` (EisWerk congelador), `Friseursalon Deutschland Bedienplatz Spiegel Innenansicht Alltag` (HaarZauber), `Lidl innen` / `Action Weihnachtsdeko laden` (tiendas), `Volkswagen Golf Innenraum` (coche).
- [suyo] La selección manual de Emmanuel es la base de elección: 160 encargos y 87 lotes revisados, 44 entornos positivos conservados (17/11/2026). EisWerk → salones de ocio, cocina para preparar, congelador para extraer; HaarZauber → peluquería real. No transferir la Navidad a otras estaciones, ni un salón a tomas de nevera, ni personas del fondo a avatares.
- [suyo] La Navidad: salón navideño con tele → la televisión va **encendida** con una película navideña reconocible (El Grinch o «Kevin – Allein zu Haus»), con su luz en la habitación; nunca apagada. Si Higgsfield bloquea el personaje, se repite con una escena navideña genérica (26/11/2026, EisWerk 24 lote 12). La imagen que sube él con algo en la pantalla se queda como está.

### 6.2 Tiendas y cadenas (HaarFein, HaarZauber, FalterPfote)

- [suyo/app] Una tienda **nombrada** (dm, Rossmann, Sephora, Lidl, Aldi, Action, MediaMarkt, Zara) obliga a buscar su interior real en el país del producto, con visión que rechaza cualquier otra cadena. La **tienda del reel no equivale a una elección**: en HaarFein (18/11/2026) Emmanuel eligió dm en V1 y otro interior de Sephora en V2. Sin tienda en la tarjeta, en Alemania se elige con lógica de producto entre Lidl, Action, Aldi y MediaMarkt; nunca una cadena de otro país (error: Target en una prueba para Alemania).
- [app] Una tienda debe ser un comercio real (mercancía, estanterías, etiquetas); un guadarnés privado o un estudio de diseño no sirven como tienda ecuestre (HoofHolly V1/V2/V3 rechazados por completo el 05/11/2026; histórico negativo, nunca estilo).
- [app] El prompt describe la tienda por su tipo y rótulo físico, **sin escribir el nombre** de la marca (Higgsfield bloqueó una imagen de Sephora por el nombre): «the genuine physical store signage exactly as in image N».
- [app] Si ninguna foto cumple, última opción antes de rendirse: un interior real de ese tipo de tienda en ese país, con rótulos, precios e idioma del país y sin logos de otra cadena; nunca una fachada, un collage ni una imagen de IA.

### 6.3 Cada toma conserva su sitio y su tipo de sitio

- [suyo] El defecto que más le molestaba de Codex (24/11/2026): si una toma de la referencia es «sacar algo de la nevera», la nevera se queda (puede cambiar lo de dentro, el color o el estilo), nunca se pone el salón del resto y se saca algo de la nada. Caso real: FalterPfote lote 6, con súper y calle, salió entero en el súper.
- [suyo] **El tipo de sitio manda** (26/11/2026, HaarZauber 47): una oficina pasa a otra oficina distinta y localizada, nunca a un supermercado. Una indicación de sitio o una imagen de entorno solo valen para las tomas de ese tipo.
- [app] En un solo clip por vídeo, cada entorno que ocupa ≥ 2 tomas o ≥ 3 s lleva sus fotos de referencia (las de Emmanuel si cubren ese tipo de sitio; si no, Pinterest) y el prompt cita sus números con tiempos absolutos del vídeo entero. Las tomas cortas de sitio propio (1 s sacando algo de la nevera) no llevan foto: se describen con tiempos absolutos conservando sitio, objetos y acción. Límites de imágenes por modelo: Motion Transfer 49, Object Swap 30, Wan 10; Seedance sin referencias extra de entorno.
- [suyo] En Object Swap y Wan Prime (17–18/11/2026): se **sustituyen todos los entornos** originales; una imagen por entorno distinto, compartida entre las tomas del mismo lugar (patrón A/A/B/C/D → cuatro fondos nuevos). La imagen de entorno aporta solo el lugar, no el ángulo de cámara ni los sujetos.
- [suyo] Localización (24/11/2026): lo que es de otro país se adapta solo a su equivalente conocido (USA → Berlín; Target/Walmart/Costco → Lidl/Aldi/Kaufland/Action; $ → €; calles, matrículas, banderas). Lo que la tarjeta diga manda. El idioma del pin o la decoración **no** prueban el país de una foto.

---

## 7. Tomas, ritmo y prompts de clip

### 7.1 Seedance 2.5: cómo se escribe un clip

- [app] Configuración fija: Seedance 2.5, 480p, `bitrate_mode: high`, 9:16, `omni_reference` y audio propio (`generate_audio: true`). No se escribe en el prompt. La resolución no se sube jamás; con 480p y bitrate `standard` se veía textura lavada (5,1 Mbps frente a 8,1 Mbps de la web, medidos con ffprobe el 01/09/2026).
- [vídeo/app] Etiquetas de referencia exactas: `@Video1`, `@Image1…` (con mayúscula, sin espacio). Cada referencia tiene **un solo trabajo**, dicho con palabras («referencia el movimiento de cámara de @Video1»), con exclusiones de lo que pueda contagiarse («no usar la identidad, la ropa ni la escena del vídeo»). La imagen manda sobre el aspecto; `@Video1` solo aporta orden de planos, ritmo de cortes, cámara y tipo de acción.
- [app] **Una microacción por pulso, escrita como hecho físico**, con consecuencias encadenadas («la mano agarra el bote → la tapa realmente se desenrosca»), «realistic hands» al manejar el producto, y no combinar caminar con manipulación fina en el mismo pulso. Entrar con el gesto ya empezado y cortar cuando el espectador entiende su consecuencia.
- [app] **Ventanas de tiempo**: rango = presupuesto de un suceso, consecutivos, sin solaparse; **3 s o más** por ventana (las más cortas no se ejecutan con fiabilidad); un movimiento de cámara por ventana; estado final visible de cada etapa; mejor un disparador que segundos sueltos («tres segundos después de que pulse el botón…»). Los cortes caen ±1 s (hasta 2,5 s tarde si el clip abre con el encuadre de la propia referencia).
- [app] Bloque contra el «plano único continuo» al principio del prompt cuando los cortes salen emborronados: «Esto debe ser una secuencia claramente montada, de varios planos, con cortes visibles…». Y al revés, «Una sola toma continua, sin cortes» si se corta de más (2.5 «peca por exceso»).
- [app] Prohibición fiable: «Vídeo puro, sin subtítulos, sin música de fondo» (repetido al final). Subtítulos o música aleatorios si no se dice.
- [app] Producto: rígido (nunca se dobla ni cambia de tamaño), posición del logo y proporciones fijas, **no redibujar el texto de la etiqueta**, sin reflejos deformados, pegado a la palma sin atravesar los dedos. No mantener planos macro sobre texto impreso: la tipografía generada sale deformada.
- [app] Un clip de referencia de 5–10 s y 1–5 sujetos por vídeo de referencia son los puntos de estabilidad de la guía; un clip largo se desvía más: hay que revisarlo **entero**, no solo el primer y el último fotograma.
- [app] Si dos referencias se contradicen, se quita la más débil en vez de pedirle al prompt que las concilie. Depuración: **cambiar una sola variable por reintento** (movimiento, cámara, identidad, luz, audio).
- [app] Con producto, el **bloqueo de geometría más fuerte** es un primer fotograma correcto que ya contenga el producto real; el modelo solo conserva lo que ya está en pantalla [inferencia de la guía, no garantía].

### 7.2 «Desde cero»: toma por toma

- [suyo] Regla del 04/12/2026: cuando elija «desde cero con vídeo de referencia», la app desglosa el vídeo de referencia **toma por toma con la duración de cada una SIEMPRE**; según lo que pida, se ajustan los mismos segundos y se le da un prompt a Seedance **escena por escena**, adaptándolo a la petición.
- [app] Verificación previa: la app extrae fotogramas cada 500 ms (y junto a los cortes candidatos de ffmpeg) y la visión confirma, añade o elimina cortes; se guardan `referenceTakes` con `desdeS`, `hastaS`, `duracionS`, `queSeVe`, `camara`. Con N escenas y N planos hay correspondencia uno a uno; si difieren, se agrupan. Nunca se inventan planos más cortos.
- [app] Seedance necesita ≥ 4 s por generación: la toma se genera más larga y el montaje recorta cada clip a la duración real de su plano (`spliceClips`); si la toma es más corta, el prompt pide que la acción ocurra en los primeros segundos. Cada toma se aísla: acción desde el primer fotograma, sin transición, duración exacta del plano, solo ambiente si no hay frase, o hablantes y frase una vez.
- [app] **Parejas antes/después** (05/12/2026, patrón aprobado `clip-dino` de PlusterMaler): dos tomas consecutivas del mismo sitio, personas y objeto, donde la segunda muestra el resultado de la primera tras un corte, comparten una generación Seedance (suma ≤ 15 s, ≥ 4 s, exactamente un corte seco). Una imagen `{WORKING}` aporta solo textura/resultado, nunca personas, dibujos, objetos ni texto. Luego Claude ve fotogramas cada 250 ms y elige `startMs` y `speed` (1 por defecto, máx. 1,25; con frase siempre 1).
- [app] Una imagen de inicio **por escena** (excepción del 05/12/2026: «si va a dar estos resultados sí lo permito»); tomas de una misma escena comparten imagen y conservan clips separados. Con referencia de continuidad de una escena anterior solo para caras, ropa y producto.
- [medido] Caso aislamiento (PlusterMaler 233, 04/12/2026): la apertura solo es `start_image` en la primera toma; en las siguientes va como referencia de identidad solo si comparten personas, nunca aporta sitio ni encuadre.

### 7.3 Genjutsu / Wan: cómo se escribe

- [app] El vídeo fuente es la autoridad de acciones, cámara, cortes y duración: se dice al principio. Cada imagen se cita como «image [N]» con su número real y su papel (frame aprobado, avatar, artículo, embalaje, entorno). Orden: fuente y acción que permanece → sustituciones y referencias → alcance en TODAS las tomas → invariantes → textos y audio.
- [app] Plantilla Motion Transfer: «Use the source video to guide the movement, camera trajectory, shot sequence and timing. Recreate the scene with [subject] from image [N] and [authorized setting]. Apply the same subject identity across all shots. Keep each shot in its own setting… Preserve the exact [product] design and color from image [N]… Keep the original [action] complete… Maintain an ordinary phone-video appearance… Remove added text overlays throughout; preserve physical product labels.» Plantillas propias derivadas del flujo; no son prompts ganadores probados [app].
- [app] Si la mano vierte ingredientes (EisWerk), deben entrar por la abertura real sin deformar la tapa. Producto a la escala de la mano original, sin zooms ni primeros planos añadidos.
- [app/suyo] **Wan 3.0 Prime: prompt corto.** Frases breves con los cambios concretos (sujeto y sustitución, entorno, idioma, producto); sin los bloques estéticos de Genjutsu/Seedance; sin reconstruir el vídeo con listas de muebles, luces y colores. Sin petición específica, se varía el diseño de los **mismos** escenarios y se conservan los objetos de la acción (la nevera); no se convierte cocina, nevera y dormitorio en un solo dormitorio.
- [suyo] Orden del 06/12/2026 para todo vídeo **nuevo** con Wan Prime (tras ver demasiado parecido a la cuenta de referencia): fondos y personas cambian SIEMPRE (lugar nuevo del mismo tipo, personas distintas con otra ropa y pelo); de la referencia solo acciones, encuadre, cámara y ritmo. En código `WAN_NEW_LOOK` (PR #111). Los ya hechos no se tocan.
- [medido] Receta aprobada de MuffelGrün (vídeo 2, lote 48, 06/12/2026): vídeo de referencia entero como `video_references` + imagen aprobada + caras reales + 2 fotos del producto como `image_references` (máx. 10), 720p, `aspect_ratio: auto`, audio propio, duración = la de la referencia redondeada hacia arriba. «Está bien el vídeo.»
- [suyo] Wan no necesita generar frames propios (15/10/2026: «es solo el video y el prompt corto») pero **sí** usa los assets canónicos del producto y embalaje como referencias cuando se ven. MuffelGrün 06/12 usó además la imagen aprobada: manda lo posterior.

### 7.4 Ritmo del vídeo (réplica y generado)

- [suyo] Una réplica completa conserva orden, cortes, ritmo y duración de la referencia (reglas del motor §7). En gancho + cuerpo se conservan todos los clips de cuerpo seleccionados y su orden, excluido el gancho antiguo.
- [suyo] Gancho de cuenta atrás con cajas (EisWerk, 22/10/2026): tras el revelado, la permanencia visible de las cajas dura **un segundo como máximo**; la tela oculta por completo las cajas durante la cuenta y la frase, y se retira después de «Mal sehen, wie es geworden ist». El gancho de cuenta atrás dura como máximo 6 s; regalo pop y caída de café, 3 s. Estos topes no se aplican al cuerpo ni a todas las réplicas.
- [suyo] En ganchos hablados se quita la espera inicial, dejando ~100 ms antes del primer fonema; sin cortar consonantes.
- [app/suyo] Entrada fuerte de la canción **ligada** a la demostración del producto o al cambio de escena (drop = primer frame real del cuerpo), nunca «cualquier golpe» ni el mayor pico del archivo. Se puede acelerar levemente el gancho (máx. 1,12×) pero **no el cuerpo**.

---

Fuentes no leídas: ver el final de la parte 2 (produccion-con-la-app-2.md).
