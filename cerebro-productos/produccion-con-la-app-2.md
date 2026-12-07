# Producción con la app: qué pedir y cómo (2/2: personas, producto, textos, audio, doblaje, costes, tiempos, lecciones, checklist)

Fuentes: las mismas que la parte 1 (produccion-con-la-app-1.md, ver su línea «Fuentes»): CLAUDE.md, reglas/ (video-seedance, video-genjutsu, imagen-nano-banana, doblaje-del-dialogo, referencias-pinterest), docs/ (desde-cero, reglas-motor-del-dueno, conector-muse, prompt-maestro-muse, doblaje-elevenlabs, audio-seedance, plan-de-produccion, piloto-pedido-54, avatares-variados, canciones-personalizadas, eiswerk-variantes-de-color…), docs/reglas-origen/memory-context/*, skills-codex/higgsfield-genjutsu/*, LOGICA_SISTEMA_NANO_BANANA.md, memoria del dueño y reports/App de vídeos IA profesional.md + Herramientas automatización vídeos IA.md. Marcas: [medido] · [suyo] · [vídeo] · [app] · [supuesto] (igual que en la parte 1). Es conocimiento, no reglas. Para modos, tarjeta, imagen inicial, Pinterest y tomas, ver la parte 1.

---

## 8. Personas y avatares (KreuzKapuze, PlusterMaler, MuffelGrün, FalterPfote, ReifenGlanz, HaarZauber)

- [suyo] **Nunca caras inventadas con IA**: las personas son fotos reales (biblioteca o Pinterest, `findRealAvatar`), elegidas por sexo, edad y público (28/11/2026). Sin foto disponible, la app **pregunta** («persona obligatoria sin avatar», 30/11/2026) en vez de generar una cara o poner una de edad incompatible.
- [app] La búsqueda de avatar tiene cuatro niveles (con el estilo/público del producto → sin ellos → sin país con consultas en inglés → edad ±4 en menores de 13 y ±8 el resto, admitiendo horizontales recortables) y recién entonces reutiliza una cara real de biblioteca del mismo grupo; consulta de ejemplo: `deutsche German Frau woman 25 selfie iphone candid portrait`. Visión exige una sola persona real, rostro reconocible y aspecto de móvil, y rechaza IA, catálogo, filtros, texto y marcas de agua. El país es contexto de mercado, no se infiere de la cara.
- [suyo] Productos para Alemania: personas reales alemanas del mismo rango de edad, nunca retratos sin país (memoria «Avatares del país»). Las personas son **coherentes con el sitio**: oficinistas en una oficina, no ciclistas (reglas del prompt maestro).
- [app] Variedad: un avatar no se repite en el mismo producto durante siete días ni dentro del lote si hay alternativas; las caras ya reservadas se muestran como referencias negativas para no elegir a la misma persona en otra foto.
- [suyo] En réplicas se sustituyen las personas por otras de la biblioteca respetando papel, edad aparente, acción e instrucciones expresas, y se cambia el vestuario con lógica del nicho y del entorno; la identidad se mantiene entre tomas. **Un perro real pasa a otro perro de raza distinta; un gato, a otro de raza y color distintos; no se cambia de especie** (06/11/2026). No se alteran perros, gatos o figuras impresos en el producto.
- [suyo] Solo manos o POV: cero instrucciones de identidad y cero avatares (la identidad no se pide si no hay cara); un retrato no sustituye unas manos (09/09/2026). No añadir personas a tomas que no las tenían.
- [app] Una persona visible en una foto de fondo o de realismo **no es un avatar**: se usa la versión con la cara cubierta (p. ej. foto de supermercado con el rostro cubierto, 19/11/2026).
- [suyo] **Un avatar auténtico conecta** (bolsos de crochet: el adolescente que los hacía a mano; ver `diario.md`). [supuesto] Pedir en el plan «persona real de X años que hace/usa el producto» ayuda más que «modelo atractiva».
- [app] En Genjutsu, las referencias individuales de personas y animales elegidos se adjuntan al frame **y** a la petición del vídeo, además del frame aprobado; el payload real se verifica antes de enviar.

---

## 9. Producto y variantes (EisWerk, MuffelGrün, HaarZauber, HoofHolly)

- [suyo] **La variante elegida sale en TODO el vídeo**, en todas las tomas y hasta el último fotograma; el producto o color de la referencia no aparece nunca (26/11/2026; EisWerk, referencia rosa → variante amarilla). Cada clip lleva una frase fija que lo exige.
- [app] La variante visible en el original indica qué ocurre; la de destino decide el artículo y el embalaje. «La caja turquesa no sirve para la azul; una caja genérica recoloreada tampoco.» Si falta el archivo oficial de la variante, se bloquea esa tarjeta antes de gastar. Una variante pedida se adjunta **obligatoriamente** en cualquier motor (también Genjutsu); el frame o el embalaje no la sustituyen.
- [app] EisWerk tiene variantes rosa, azul/turquesa y cinco diseños nuevos (rosa y blanca, verde salvia, crema retro, amarillo mantequilla, lavanda, 25/11/2026), con color y acabado respaldados por tendencias de cocina de Alemania (AMK, KitchenAid, Smeg) y **sin estampados** porque no hay datos de que alguno venda. [supuesto] La falta de datos de qué color vende más (Amazon.de y Meta Ad Library no cargaron) significa que son pruebas, no ganadores.
- [suyo] **Escala real en mano** (05/11/2026, HoofHolly): en Seedance las imágenes de producto deben mostrar el producto junto a una mano humana adulta en el mismo plano y perspectiva, observada en la cuenta de referencia; una imagen aislada sin escala no basta. No inventar centímetros. [app] Hoy hay `physical_facts` (largo/ancho/alto, objeto de comparación y punto real de montaje) editable en el producto; sin cotas, «tamaño desconocido» y no se agranda.
- [suyo] El producto de la referencia no se conserva aunque «se parezca»; se sustituye siempre por el del encargo, y su marca solo existe como marca física impresa. Nunca se anticipa el reveal.
- [app] Calendarios de adviento: una referencia individual de cada charm exacto con mano de escala, junto al embalaje exacto; no usar la ilustración de la caja como autoridad del charm ni transferir números de puertas a las figuras.
- [app] Instalación (ReifenGlanz 105): cada toma de instalación usa el punto real de montaje del destino aunque la referencia monte en otro sitio; el solucionar empieza cuando la caja/producto ya aparece, no cuando se ve el efecto encendido.

---

## 10. Textos en pantalla (rótulos)

- [suyo/app] **Todos los textos editoriales de la referencia se quitan** en imagen y clip, desde el primer hasta el último fotograma, reconstruyendo lo que tapaban; no basta con cubrir el inglés con alemán ni con paneles negros u opacos. Los textos **nuevos** se añaden después en el montaje, en el recuadro fijo, como capas separadas. Se conservan los textos físicos del producto y del embalaje. Terminar el prompt de clip con «No text overlays, no captions.».
- [vídeo/app] La tipografía generada sale deformada: no pedirle al modelo eslóganes ni captions; planos limpios y texto después.
- [medido] Wan con texto traducido dentro del prompt: la parte visual de la primera prueba (Netflix, noche de chicas) se consideró buena, pero la **fidelidad del texto falló** (15/10/2026). Si se hace, se le da la cadena final exacta entre delimitadores y se compara cada bloque visible con ella; nunca se aprueba un texto deformado.
- [app] Los rótulos se adaptan al país con alemán natural (marca, tienda, emojis y CTA «Kommentiere „…“»), siguiendo ritmo, momento y estilo de la referencia (en «desde cero», texto nuevo para la idea). Se ajusta al tiempo que se muestra y a su legibilidad; no se alarga ni congela el vídeo para que quepa un texto.
- [app] **Fases problema → solución** (ReifenGlanz 105, lote 14): el mismo paso que adapta los textos clasifica los rótulos por fase; la frontera corta los rótulos de problema y la solución empieza cuando aparece la caja o el producto. No se promete lo que no se ve (sin promesas de salud, precios ni urgencia).
- [app] Descripciones del post (entrega): frase corta, emojis, CTA «Kommentiere „…“», sin hashtags (formato del pedido 81); Muse puede traer su propia `descripcion_post`, que la app guarda «solo para publicar, no se rotula». Para parodias de marcas reales (Starbucks, Lidl) se añadió «Nur Spaß – wir verkaufen sie/es selbst!» para no sugerir colaboración (pedido 54).

---

## 11. Canción y audio

- [suyo] **Canción**: la elige él de la biblioteca en la tarjeta; sin ella, el lote para con una sola pregunta, «¿Qué canción?». Nunca suena el audio de la referencia en «desde cero». Con canción elegida, el diálogo de la referencia no suena. Muse puede indicar el nombre de la canción de la biblioteca en `audio`; si coincide una sola, se usa.
- [suyo] Canción **exacta, continua desde el primer fotograma**, un único fragmento cronológico sin reinicios ni saltos; el drop guardado se alinea a la entrada del cuerpo o a la acción funcional; sin ducking automático del gancho ni limpieza de la canción elegida; nivel constante y ganancias progresivas, nunca saltos secos (R2 aprobada, 25/10/2026). Si hay voz en el clip, se conserva y se elimina la **música original** (V8 R3 como ejemplo), sin borrar voces para arreglar una separación mala.
- [suyo] Voz: normalizada a ~-14 LUFS con picos limitados; «todo el volumen» no es ganancia ilimitada; no cortar palabras.
- [app] **Audio de Seedance** (30/11/2026): se pide siempre con audio (cuesta lo mismo: 36 créditos a 12 s, 480p, 9:16, con y sin audio). En el montaje, los tramos de Seedance que se inventa la escena llevan su propio sonido; con canción elegida, el sonido del clip va **8 dB por debajo** de la canción en ese tramo; el audio de la referencia solo se conserva en el gancho que replica. Seedance no traduce: si el clip habla en otro idioma, ese sonido no se usa.
- [app] Wan genera su propio audio; Genjutsu conserva el audio del vídeo original. Con «Traducción» o canción elegida cambian las reglas (ver §12).
- [suyo, 26/11/2026] **El audio nativo del país multiplica el dinero por millón** (ZielAlarm, cascos para cerveza; ver `diario.md`): la canción o audio-meme alemán es una decisión de conversión, no solo de ambiente.
- [app] Productos de canciones personalizadas (cuenta tipo tune_ofyou; Suena a Ti): la canción nueva se escribe con el mismo contexto y estilo que la de la referencia pero con nombres y detalles del país (Abuela Carmen → Oma Hildegard) y se canta con ElevenLabs (`music_v2_5`); el montaje la pone desde el segundo 0 sin audio de referencia ni doblaje, con la letra en amarillo sincronizada palabra a palabra y el gancho en recuadro oscuro con letra blanca. Reglas de letra: primera persona del que regala, el nombre cantado en el estribillo, 4–6 líneas cortas por sección, ≤ ~9 palabras por línea.

---

## 12. Doblaje y traducción con ElevenLabs (nunca Higgsfield)

- [suyo] **JAMÁS créditos de Higgsfield para traducciones o doblajes** (27/11/2026, vídeo 83 KreuzKapuze: tres doblajes de Higgsfield, 198 créditos por 21 s, porque la comprobación final reintentaba sola). El doblaje va con ElevenLabs Dubbing; `submitDubbing` de Higgsfield está bloqueado en el código.
- [suyo] **Solo si el botón «Traducción» está marcado** (29/11/2026; sustituye al «doblar por defecto» del 24/11); apagado por defecto, se elige al crear el lote, y con canción elegida o «desde cero» no aparece (no hay diálogo de la referencia). Muse puede pedir en el texto «diálogo en alemán»: la app lo detecta y lo activa sola.
- [suyo] Se dobla **solo cuando una persona HABLA**; una canción no se traduce nunca, aunque la cante alguien del vídeo; ante la duda entre habla y canto gana habla. La música y los efectos quedan idénticos: fuera de las frases dobladas suena el audio original completo y dentro solo cambia la voz. Una frase dudosa no se dobla. Caso de referencia aprobado: `montajes_96_292.mp4` («está muy bien este resultado», 29/11/2026).
- [app] A ElevenLabs solo llega la pista de habla (`dialogue-only.mp4`, todo silenciado fuera de las ventanas de habla): con letra de canción se colaron versos («Rockin' around the Christmas tree»). Si queda letra traducida, se restaura el audio original en ese tramo; si queda diálogo sin traducir tras un reintento completo, se para con el motivo y nunca se entrega como «hecho».
- [medido] Género de la voz (EisWerk 165, 30/11/2026): una mujer que gritaba de alegría salió como un hombre susurrando (ElevenLabs clona a partir de 3 s gritados sacados de la música y la API no deja elegir la voz). Arreglo: se mide el tono de cada frase en la referencia y en el doblaje y, si cambia el género (≥ 165 Hz mujer, < 145 Hz hombre) o sale susurrada, esa frase se rehace con texto a voz de una voz del género pedido y energía (alta/normal/calma). Cuesta ~1 crédito ElevenLabs por carácter (51 la frase del 165).
- [app] Límites: máx. dos envíos completos de ElevenLabs por vídeo, source_sha256 e idioma; cada petición con timeout de 120 s; el montaje espera hasta diez minutos por ejecución y se detiene tras una hora.

---

## 13. Montaje y entrega

- [suyo/app] **Topaz Theia 1080p** (`thd-3`, FPS originales, sin interpolar) sobre cada clip de 480p, una sola vez; los nativos 1080p no se escalan (16/10/2026). Se pide solo al terminar cada clip; si falla tres veces, se monta con el de 480p con un aviso. Se edita siempre sobre el final Topaz.
- [app] Un clip por vídeo en réplica; en «desde cero», las tomas se empalman con la duración de su plano y los cortes y el drop caen donde en la referencia. Montaje y rótulos reciben las órdenes de la tarjeta; la comprobación final (visión + metadatos) mira cada orden y una duda cuenta como incumplimiento.
- [app] La comprobación final del doblaje o de la tarjeta **informa**, no regenera por su cuenta (29/11/2026): los jueces automáticos de visión fallan sobre todo en **orden temporal** (VidHal, INFACT) y no se les da poder de rechazar ni gastar.
- [app] Corrección de montaje: rehace solo el montaje (local con ffmpeg, 0 créditos), nunca imagen ni clip; «Traducción» sí/no en un vídeo ya montado rehace solo el montaje.
- [app] Entrega: MP4 verificados y sus descripciones por cuenta e idioma; un lote incompleto no se marca como listo para subir. Muse recibe enlaces de descarga firmados (válidos 7 días) con la descripción (`videos_listos`).
- [medido] Gancho + cuerpo: el cuerpo no se genera para cubrir una fuente ausente; la selección manual prevalece; con cuerpo descrito o generado nunca se sustituye por el banco.

---

## 14. Costes y créditos (todos los créditos son de Higgsfield salvo donde se diga)

| Concepto | Cifra | Origen |
| --- | --- | --- |
| Imagen Nano Banana Pro/2.1, 2K | 2 créditos por imagen | [medido] verificado en la cuenta del dueño, 22/11/2026 |
| Seedance 2.5, 480p | 3 créditos/s (7 a 720p, 16 a 1080p) | [medido] 22/11/2026 |
| Seedance 2.5, 12 s, 480p, 9:16 | 36 créditos, con y sin audio | [medido] 30/11/2026 |
| Seedance 2.0, 480p / 720p / 1080p | 3 / 4,5 / 12 créditos por segundo | [medido] 22/11/2026 |
| Wan 3.0 720p | 1,5 créditos por segundo; réplica de 14 s a 480p: 21 créditos | [medido] 22/11/2026 y 07/11/2026 (WichtelLaune) |
| Kling 3.0 estándar | 2 créditos por segundo | [medido] 22/11/2026 |
| Genjutsu, réplica completa de ~12 s | ~39–44 créditos por réplica (39 cada una en el vídeo 144; «44 de replicar entero una vez») | [medido] lote 17, 29/11/2026 |
| Genjutsu, tramo recortado de 4,7 s | 16 créditos | [medido] plan de producción previsto, 29/11/2026 |
| Topaz Theia 1080p por clip | 3–5 créditos (previsión ~0,33 por segundo, mín. 2) | [medido] piloto 54: «daba 3–6 créditos por Topaz» |
| Seedance, vídeo regenerado de FalterPfote | 47 créditos | [medido] piloto pedido 54 (22/11/2026) |
| HaarZauber 06, vídeo nuevo | 42 créditos | [medido] piloto pedido 54 |
| Piloto de 12 vídeos | 148 créditos de los 450 autorizados | [medido] entrega del pedido 54 |
| Imagen de mockup de producto | ~2 créditos (más de 6 no se envía solo) | [app] `decisiones-alta-desde-enlace.md` |
| Doblaje Higgsfield (PROHIBIDO) | 3 créditos por segundo: 44 por 12 s; 66 por 21 s | [medido] pruebas 19–23/11; prohibido desde el 27/11 [suyo] |
| Doblaje ElevenLabs | ~1 crédito ElevenLabs por carácter hablado; ~3.000 créditos/min en un doblaje nuevo | [medido] vídeo 165, 30/11/2026 |
| Consultas de IA (desglose, prompts, revisión) | 0,12–0,25 $ por vídeo con Sonnet | [medido] precios leídos; uso estimado |
| Valor del crédito Higgsfield | entre 0,043 $ (plan Ultra) y ~0,059 € (recarga); 1.000 créditos por 59 € en oferta, caducidad 90 días | [supuesto] estimación del informe de herramientas |

- [supuesto] Un vídeo típico de réplica a 480p con Topaz: imagen (2) + Genjutsu (~40) + Topaz (3–5) ≈ 45–50 créditos sin rechazos; el informe de herramientas estima que **con rechazos el consumo real es 1,5–2 veces mayor**. «Desde cero» multiplica clips (uno por toma o pareja) y su Topaz: un vídeo de 8–15 s en 4–8 tomas puede ir de ~60 a más de 100 créditos [supuesto, sin medida directa].
- [suyo] Sin cotización previa ni presupuesto por lote (orden del 03/12/2026): la falta de saldo solo para si Higgsfield rechaza el envío, y el gasto real se registra después. Se paga solo una vez cada generación: no se reenvía lo incierto.
- [suyo] Nada se regenera por decisión del sistema tras un rechazo del propio Emmanuel; los intentos extra son la corrección que él escribe. Un clip válido con defectos no se regenera sin su decisión: se describe el defecto.
- [medido] Un plan de producción mal interpretado cuesta más que cualquier prompt: el vídeo 144 gastó 94 créditos en dos réplicas enteras sin hacer las tomas pedidas, frente a 61 del plan correcto.

---

## 15. Qué tarda

- [medido] Mediciones que facilitó Emmanuel (04/12/2026), sin precisar de qué proceso: «mediana 120 minutos»; leer la competencia (estilo) tardaba 12–25 minutos por vídeo; el 26 % de los desgloses fallaba por los cortes; el barrido de avatares usaba ~5.089 llamadas de visión (46 % del total). Pendiente de medir tras los cambios de velocidad. [supuesto] La mediana de 120 minutos es del lote completo, no de un clip.
- [app] Plazos técnicos que se conocen: un trabajo de Higgsfield se da por perdido a la hora (se sigue mirando 6 h); un envío se duda a los 2 min; la reconciliación espera 10 min; las consultas de estado van cada minuto (1–2 min para ver el resultado). Pegar un enlace depende del **Mac del dueño**: `yt-dlp` se corta a los 4 min, una tarea espera hasta 6 h en cola si el Mac está vivo, y sin señal del Mac falla a los 10 min. El montaje se reserva hasta 60 min; ElevenLabs hasta 10 min por ejecución.
- [app] Mientras tanto, los vídeos independientes del lote siguen: como máximo 2 generaciones en curso por lote. Un lote de 30 enlaces no caduca mientras el Mac los va trayendo de uno en uno.
- [supuesto] La parada que más retrasa en la práctica es la humana: aprobar o corregir cada imagen. Un plan de Muse con lotes pequeños (por ejemplo 4–8 conceptos, como pide el prompt maestro) hace esa revisión manejable.

---

## 16. Lecciones de prompt: qué funciona y qué no (resumen cruzado)

| Tema | Funciona | No funciona | Caso |
| --- | --- | --- | --- |
| Cambio de fondo en imagen | «Reference image N is the EXACT requested background, not an inspiration» + lista de 6–12 elementos con posición + «no añadir X» | «usa image N como fondo», «un salón alemán» | EisWerk salón y cocina |
| Negativos | Escribirlos en positivo y ligados a un riesgo real de la toma | Listas de 20 prohibiciones; bloques en MAYÚSCULAS | Prompt de 10.400 → 4.900 caracteres |
| Estilo de foto | Foto de móvil cotidiana, luz práctica del lugar, variación de detalle según luz | Palabras de la lista negra; retocar la imagen; añadir poros para arreglar uniformidad | Ajuste que volvió la imagen amarilla |
| Producto | Descripción genérica + foto exacta + escala en mano; paso extra de edición para el efecto | Nombrar la marca del producto de la referencia; macro sobre la etiqueta | FalterPfote, HoofHolly |
| Reveal | La imagen inicial NO enseña el producto; estanterías con stock variado | Pared de cajas iguales del producto | Error del 31/08/2026 |
| Plano en Seedance | Una microacción por pulso, hecho físico, ventanas ≥ 3 s, estado final visible | Planos < 3 s; combinar caminar y manipulación fina; texto impreso en primer plano | Guía 2.5 |
| Cortes | Bloque de cortes visibles al principio; disparadores | Dejar que decida el número de planos | Emborronado/plano único |
| Referencia en Seedance | Un trabajo por referencia + exclusiones | «referencia @Video1» sin más; describir de nuevo lo que la imagen ya muestra | Guía 2.5 |
| Genjutsu | Fuente manda; cada imagen citada con su número y papel; alcance «en TODAS las tomas» | Dar por hecho que adjuntar referencias garantiza fidelidad; conservar el producto de la referencia | ReifenGlanz 5 |
| Wan Prime | Frases breves con el cambio; «cambia el fondo por una habitación más moderna con decoración navideña» | Listas de muebles; el mismo bloque estético de Seedance; fiarse del texto traducido dentro del prompt | MuffelGrün, 15/10/2026 |
| Fondo y personas parecidas a la referencia | Frase fija que obliga a cambiar fondos y personas en TODAS las tomas | Dejar el rostro y el decorado del original | Wan, 06/12/2026 |
| Sitio de cada toma | Conservar el sitio y la acción; cambiar el diseño | Sustituir la nevera por un salón | FalterPfote lote 6 |
| Textos | Quitar todo desde el primer fotograma; añadir después en montaje | Cubrir con paneles; pedir al modelo eslóganes | WichtelWitz 30/10/2026 |
| Personajes con derechos | Describir por aspecto si Higgsfield bloquea ese intento | Repetir el mismo prompt tres veces | Lote 47 vídeo 15 |
| Pósteres con personas reales | Pared lisa o decoración sin personas | Dejar el póster de una actriz | HaarZauber lote 3 |
| Prompts de la biblioteca | Copiar el texto exacto; cambiar solo lo que no encaja (género del avatar, producto, idioma); mecánica central intocable | «Mejorarlos» porque quedarían mejor | `LOGICA_SISTEMA_NANO_BANANA` §5–6 |
| Reintentos | Cambiar una sola variable por intento; una imagen por intento | `count 2`; repetir sin cambiar nada; regenerar a espaldas del dueño | 27–29/11/2026 |
| Reglas por corrección | Cada corrección acumulada en el mismo vídeo; solo los fallos de ejecución se aprenden | Convertir la corrección de un caso en regla general | «Harry Potter → nunca marcas de terceros» estropeó el lote 10 |
| Plan de la tarjeta | Órdenes numeradas y comprobables; lo calculable se calcula con los cortes | Dejar que un modelo interprete «los dos primeros clips» | Vídeo 144 |

[vídeo/medido] Dos lecciones del informe de arquitectura (`reports/App de vídeos IA profesional.md`), con evidencia floja: añadir cada corrección como una regla más al prompt empeora el cumplimiento cuando crecen las instrucciones simultáneas (IFScale; «prompt Frankenstein»), y los jueces de visión mejoran al partir la orden en preguntas de sí o no. [supuesto] Para Muse: un texto de tarjeta corto, concreto y numerado rinde más que uno largo con muchas condiciones.

---

## 17. Cómo rellenar un plan para producir bien (checklist para Muse, aplicable a EisWerk, HaarZauber, MuffelGrün, PlusterMaler, ReifenGlanz, FalterPfote y a los demás)

1. **Elegir `replica` o `nicho`** según §2. Con `replica`, el reel de referencia debe ser un viral real cuya mecánica admita tu producto; con `nicho`, indicar toma por toma qué se ve y cuánto dura.
2. **Gancho**: describir qué se ve en los primeros segundos (acción física, no frase); si es hablado, la frase literal en alemán y quién la dice.
3. **Tomas con segundos**: cada toma con su duración, sitio, quién (edad, aspecto, ropa coherente con su papel), qué hace y qué se ve del producto (en mano, caja cerrada, funcionando). Una acción por toma. [app] Con planos de menos de 3 s la app los hace con un clip más largo y los recorta; no pedir milagros de ritmo.
4. **Sitio por toma**, con el tipo de sitio de la referencia; si se nombra una tienda, decirlo (Lidl, dm, Action). [app] Lo que no se nombre se busca en Pinterest, localizado al país.
5. **Variante**: decirla con todas sus letras («variante lavanda de EisWerk») y que salga en todo el vídeo. [suyo] Si la referencia muestra otra variante, decirlo.
6. **Personas**: tipo de persona real, no «modelo»; no pedir caras de famosos. [app] Perros y gatos cambian de raza.
7. **Texto en pantalla**: el texto exacto en alemán natural, en qué toma aparece y qué función tiene (problema, solución, CTA). No pedir que el modelo escriba el texto dentro de la imagen.
8. **Audio**: nombre exacto de la canción de la biblioteca (o decir que sea «Automático» y aceptar la pregunta); si hay frase hablada, dejar claro que va traducida. [suyo] Un audio-meme nativo del país es una palanca de conversión (ver `diario.md`); [app] el montaje solo puede usar canciones que estén en la biblioteca.
9. **CTA**: «Kommentiere „[palabra]“» con la palabra en el texto del rótulo y en la descripción.
10. **Descripción del post**: 2–3 líneas con emojis y CTA; sin promesas de salud, precios ni urgencia.
11. **Cantidad**: pocos conceptos por lote (4–8) para que la revisión humana de imágenes sea posible y no se acumulen rechazos.
12. **Qué no pedir**: modelo, resolución, créditos, ni nada que deba cambiarse después de generar; tampoco generar sin enlace de referencia.

---

## 18. Huecos y contradicciones conocidas

- [app] **No hay datos de Higgsfield** sobre cuánto cobra Genjutsu por segundo de vídeo fuente, ni si Higgsfield, ElevenLabs o Topaz cobran los intentos fallidos (el informe de arquitectura lo marca como no verificado). Los precios de §14 de Genjutsu y Topaz salen de gastos reales, no de cotización.
- [supuesto] Los costes de «desde cero» con muchas tomas son una deducción: no hay una cifra medida de un vídeo de ese tipo completo.
- [app] Las plantillas de prompt de Genjutsu y Seedance son «inferidas útiles», no «aprobadas por Emmanuel»: sirven de guía, no de garantía. «Adjuntar referencias mejora el control, pero no garantiza la fidelidad.»
- [app] Ningún cambio de prompt acredita por sí solo el resultado: se juzga el vídeo real contra la tarjeta.
- [app] Las normas de memoria antiguas (16/10/2026, producto sin mockup; 15/10/2026, Wan sin frames) quedaron parcialmente superadas por órdenes posteriores; esta nota sigue lo más reciente.
- [suyo] Varias reglas son **por producto** y no se generalizan: Wan para MuffelGrün; rótulos y plantillas de EisWerk; el audio nativo de ZielAlarm.

## Fuentes no leídas

- reglas/imagen-nano-banana.md líneas ~230–340 (texto íntegro de los cuatro ejemplos de prompt validados por Emmanuel): solo leídas las descripciones; no se ha copiado su texto.
- docs/skills-instaladas.md: solo las partes sobre skills de vídeo, ganchos y ffmpeg; las de diseño (impeccable, shadcn) no se leyeron por no tocar la producción.
- docs/reglas-origen/skills-codex/higgsfield-genjutsu/references/mentor-transcripcion.txt (citada por SKILL.md, no incluida en las fuentes).
- No se leyó el código fuente (`clip.ts`, `WAN_NEW_LOOK`, etc.): lo que se dice de él sale de los documentos.
- docs/auditoria-lotes-20261204.md no existe en el checkout (la propia nota de velocidad lo dice); las mediciones de §15 vienen de esa nota.
- No hay datos de tiempo de generación por clip (Higgsfield) en las fuentes: §15 solo recoge plazos técnicos y mediciones de desglose.
