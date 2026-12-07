# Split testing de vídeos: cómo se testea y qué se aprendió
Fuentes: `/Volumes/T7/PRINCIPAL-APP/docs/reglas-origen/skills-codex/split-testing-videos/SKILL.md` y `references/{metodo-video,cuentas-emmanuel,vinculacion-entregas}.md`; `/Volumes/T7/PRINCIPAL-APP/docs/reglas-origen/skills-codex/variaciones-textos-ganadores/SKILL.md`; `/Volumes/T7/PRINCIPAL-APP/docs/reglas-origen/memory-context/{split-testing-dos-bases-20261029,texto-edicion-default-06b,texto-edicion-default-f,textos-siempre-edicion-20261031,tests-calendarios-720-20261104}.md`; `/Volumes/T7/PRINCIPAL-APP/docs/reglas-origen/reglas-edicion-t7/{variacion-visual-ganchos-tests-20261031,TEXTOS_FIJOS_PRODUCTOS_FISICOS_20261031,ESCENARIOS_FRAMES_TESTS}.md` y `REFERENCIAS_TEST_4/REGLAS.md`; `/Volumes/T7/PRINCIPAL-APP/docs/{eiswerk-guiones-test,eiswerk-angulos-audiencias}.md`; `/Volumes/T7/PRINCIPAL-APP/docs/casos/referencias-edicion/patron-viral-eiswerk.md`; `/Volumes/T7/AUTOMATIZACION SEGA/SplitTesting-20261029/{STATUS.md,research.json,daily-manifest.json,automation.json}`, `pilot-six/stage2-corrected/text-variants.json` y `reviews/*/morning-observations.json` (30/10–11/11, sin archivo del 02/11 en el inventario); `/Volumes/T7/AUTOMATIZACION SEGA/BIBLIOTECA_TEXTOS_GANADORES/2026-11-14/{REGLA.md,catalogo.json}`; `/Volumes/T7/AUTOMATIZACION SEGA/Tests-AngulosVenta-20261106/{activation-result,deployment-receipt,panel-ready}.json`; `/Volumes/T7/AUTOMATIZACION SEGA/REGLAS_EDICION/FLUJO_TEST_PRODUCTOS.md`; `/Volumes/T7/AUTOMATIZACION SEGA/TestProductos4-20261025/PLANTILLA_Y_PREFLIGHT.md`; `/Volumes/T7/AUTOMATIZACION SEGA/Analisis/EisWerk-virales-2026-11-20/ranking.json`; `/Volumes/T7/AUTOMATIZACION SEGA/ControlProductosCentral/{ACTUALIZACION.md,instagram-observaciones-20261103.json,actualizacion-instagram-20261104.json}`; `/Volumes/T7/AUTOMATIZACION SEGA/Test-Marvella-Amla/referencia-seleccion.md`. Búsqueda adicional con `rg`, profundidad máxima 4, solo md/json/txt, excluidos `._*`.

## Qué significa split test en TargetAlarm, ZielAlarm, Nailuna y EisWerk

[vídeo] El método de referencia es Kevin Martins, «How To Split Test In AI Organic Dropshipping», transcripción automática consultada el 29/10/2026, duración 54:37. Propone partir de un vídeo que destaque, analizar su ejecución y variar una dimensión conservando lo demás. Al inicio, sin señal propia, plantea explorar conceptos respaldados por el nicho. El expediente local no acredita escucha completa ni verificación de sus ingresos.

[supuesto] En este negocio, «split test» describe una comparación entre publicaciones orgánicas relacionadas. No hay evidencia de reparto aleatorio de una misma audiencia entre tratamientos. Una diferencia de resultados puede depender del gancho, pero también de fecha, audiencia alcanzada, antigüedad, plataforma y azar. Sirve para priorizar la siguiente ejecución; por sí sola no prueba causalidad.

[suyo] Emmanuel concreta una secuencia para TargetAlarm, ZielAlarm y Nailuna: cuando un vídeo viraliza, renovar solo el gancho conservando cuerpo, textos, canción y estructura de edición. Si vuelve a funcionar, hacer una variación pequeña de texto o emoji. La renovación visual posterior mantiene el concepto mediante Genjutsu. Este flujo no equivale a cambiar primero el caption.

[supuesto] Hay tres unidades diferentes: la **base** es el vídeo padre recuperable; la **variante** es una edición derivada con un cambio identificado; el **linaje** agrupa base y descendientes. Dos bases distintas permiten explorar dos señales; dos variantes de la misma base permiten comparar cambios dentro de una sola señal. Confundirlas oculta qué se está aprendiendo.

[suyo] La evidencia propia tiene prioridad para elegir el siguiente padre. Si no existe ganador propio, una referencia competidora puede sostener una candidata, identificada como ajena. «Ganador observado» significa mejor dentro de una muestra y una fecha documentadas, no máximo absoluto de Instagram ni ganador en ventas.

## Cuántos vídeos: dos bases de TargetAlarm, ZielAlarm y Nailuna frente al test de producto de FaltLiebling

[suyo] La decisión posterior del 29/10 fija **dos vídeos diarios por cuenta**, uno derivado de cada uno de **dos originales ganadores distintos**. TargetAlarm + ZielAlarm + Nailuna suman seis linajes independientes. Dos variaciones de un único padre no satisfacen esa cuota. La memoria `split-testing-dos-bases-20261029.md` y el bloque posterior del SKILL son explícitos.

[medido] Quedan documentos anteriores con otra cifra: `references/cuentas-emmanuel.md` dice tres diarios por cuenta; `automation.json` guarda `daily_target: 9`; `daily-manifest.json` tiene objetivo nueve. Son estados históricos del mismo expediente, no evidencia de que la orden posterior de dos bases se cancelara.

[medido] El primer paquete del 29/10 contabiliza seis ediciones candidatas —tres Nailuna y tres ZielAlarm— y tres paquetes de caption de TargetAlarm sobre **un MP4 idéntico**. El manifiesto declara cero publicados. `STATUS.md` reconoce que no eran nueve ediciones diferentes, no se hizo escucha nueva y algunos renders ZielAlarm fueron descartados. Preparación, revisión técnica y publicación son hechos distintos.

[suyo] Para **alta y test inicial de producto**, el flujo de cuatro vídeos tiene otra finalidad. En `viral_plus_hooks`, V1 replica el mejor reel observado del producto; los demás reutilizan su cuerpo y cambian el gancho. El esquema histórico V2 destape 1,2,3, V3 café/sorpresa y V4 regalo POV queda concretado en referencias fijas. FaltLiebling es el ejemplo de acabado aprobado el 25/10, no un resultado de ventas probado.

[suyo] El flujo posterior admite selección de ganchos por tarjeta: V1 sigue siendo réplica completa y cada posición restante usa el `hook_id` seleccionado. Por eso cuatro es el esquema inicial, no una cuota universal para cualquier encargo posterior. Un ejemplo escrito en la fuente contempla tres vídeos con countdown y gift_delivery.

[app] `FLUJO_TEST_PRODUCTOS.md` documenta además `top_four_viral`: cuatro réplicas completas de cuatro publicaciones diferentes, cada una con sus propias tomas y edición. También describe `ranked_hooks_v1_body`: V1 completo y ganchos de los puestos 2–4 de la misma cuenta sobre el cuerpo generado de V1, hasta la última posición seleccionada. Son modalidades documentadas del motor antiguo; esta lectura no verifica su despliegue actual en PRINCIPAL.

[supuesto] Un test inicial con varios ganchos, textos adaptados y canciones asignadas por posición compara **ejecuciones completas**. Puede revelar una buena dirección comercial, pero no permite atribuir toda diferencia exclusivamente al gancho. Un split aislado de texto exige la misma base audiovisual; cuatro referencias completas exploran bases, no un único factor.

## Qué cambia y qué permanece: TargetAlarm, ZielAlarm, Nailuna, FaltLiebling y calendarios

[suyo] En el primer paso diario de TargetAlarm, ZielAlarm y Nailuna cambia exclusivamente el gancho mediante Genjutsu normal Motion Transfer. Se conservan texto, canción y estructura de su referencia. Cuando la base fue manual, la reconstrucción y sus diferencias quedan identificadas. La orden inicial citaba para las alarmas IMG_0523.mov, IMG_0525.mov, IMG_0527.mov e IMG_0528.mov; Nailuna conservaba su cuerpo recuperable.

[medido] La revisión matinal del 30/10 registra mantenimiento de instrucciones con retirada de 0527/0528 y entrega de paso 2 corregido. Esto muestra por qué la lista original de cuerpos no debe interpretarse como inventario vigente universal. El alcance exacto de esa retirada no se reconstruyó aquí a partir de los archivos de vídeo.

[suyo] En el segundo paso el cambio es mínimo y semánticamente reconocible: destinatario, sujeto o emoji. Las variaciones no son automáticamente ganadoras. El expediente `text-variants.json` mantiene `status: candidate`, `rendered: false` y `publication_authorized: false`; ese archivo por sí solo acredita un plan, no su ejecución posterior.

[supuesto] Las dimensiones comparables son:

| Dimensión | Qué permite estudiar | Qué impediría llamarlo cambio aislado |
|---|---|---|
| Texto sobreimpreso | Destinatario, formulación, ocasión o emoji | Cambiar además clips, canción, tipografía o duración |
| Caption | Invitación a comentar o descripción | Presentarlo como rótulo nuevo dentro del vídeo |
| Gancho visual | Otra apertura del mismo concepto | Rehacer también el cuerpo sin registrarlo |
| Música | Canción o fragmento | Alterar al mismo tiempo montaje y copy |
| Metraje/cuerpo | Otra demostración con mensaje constante | Mezclar varias nuevas promesas y públicos |
| Ángulo | Otra razón de compra o audiencia | Afirmar que es una simple prueba de sinónimos |
| Base | Otro original ganador y su linaje | Mezclar resultados de padres distintos como una sola prueba |

[suyo] En tests visuales, las referencias fijan acción, perspectiva y relaciones espaciales; no un vestuario o decorado universal. Destape: cambia espacio, suelo, muebles y tela opaca, conservando ocultación y revelado. Café: conserva bebida, reacción, mirada y señal. Regalo: conserva POV, manos, caja y escala, con casa y ropa diferentes; Navidad cuando corresponde. La variación de escenario debe ser reconocible en lo visible, coherente con el nicho y compatible con la continuidad.

[suyo] La variedad no cambia el producto exacto, el embalaje aprobado ni un avatar fijo de cuenta. Para calendarios de Adviento se conservan caja y figuras reales; la memoria del 04/11 recoge caja y exactamente tres charms distintos como referencias del encargo. Es una condición de fidelidad del test, no una variable creativa libre. La misma memoria fija para nuevos tests Genjutsu/Seedance 720p y Topaz Theia 1080p con FPS originales, sustituyendo el default 480 anterior sin alterar históricos.

[suyo] En FaltLiebling, CHANEL/biblioteca12 fue una elección concreta para V2–V4; no es la canción predeterminada del resto de productos. La aprobación humana de sus tres ediciones acredita satisfacción con textos, música y ritmo, no que una variante fuera comercialmente ganadora.

## Cuentas, calendario y seguimiento: TargetAlarm, ZielAlarm, Nailuna y EisWerk

[suyo] Las cuentas del piloto son TargetAlarm `@targetalarmm`, inglés/EE. UU.; ZielAlarm `@ziellwecker`, alemán/Alemania; Nailuna `@siilvenaa`, alemán según ficha. El SKILL posterior confirma TargetAlarm como propia transferible y corrige la incertidumbre de referencias antiguas; ZielAlarm está confirmada desde el 02/10 y Nailuna fue aportada por Emmanuel el 29/10. Una URL no demuestra permisos de publicación.

[medido] `STATUS.md` y `automation.json` describen preparación a las **08:00 Europe/Madrid**, sin publicación automática. El registro conserva objetivo antiguo nueve; no prueba la ejecución de seis vídeos nuevos cada día ni que la automatización siga activa hoy. Las revisiones matinales leídas llegan al 11/11 y repetidamente señalan `production_started: false`.

[suyo] Emmanuel publica en el orden numerado de entrega. La identificación combina cuenta, fecha local y número, por ejemplo `ZIELALARM-2026-10-29-01`. Fecha de edición, entrega y publicación son campos distintos. Un retraso, omisión o reel intercalado no desplaza automáticamente toda la cola.

[suyo] La vinculación prevista contrasta cronología con gancho, secuencia, texto y duración, y separa propuesta, verificada y ambigua. El hash identifica el archivo local, pero la recompresión de Instagram impide exigir igualdad del hash remoto. Solo una asociación verificada permite trasladar las métricas del reel a una entrega concreta.

[supuesto] La recuperación de base, fuentes limpias, cortes, texto editable y fragmento musical hace posible repetir una buena ejecución sin regenerarla completa. Un plan con nueve filas, una carpeta de Drive o un MP4 exportado no acredita nueve publicaciones. Tampoco un contador alto del perfil identifica por sí solo qué edición local funcionó.

[supuesto] Para EisWerk, `eiswerk-guiones-test.md` del 04/12 propone como máximo dos guiones al día, normalmente de 17 a 19 h, dos referencias distintas por ángulo antes de descartarlo y revisión a las 48 h. El guion nocturno contempla 19–20 h. Es una propuesta editorial, expresamente fuera de la app hasta incorporarla a una tarjeta/lote; no una prueba de que ese horario ya haya ganado.

[medido] El soporte horario de EisWerk procede del análisis de pedidos hasta el 21/11: concentración amplia de 17 a 23 h y domingo con 352 pedidos. El documento de guiones resume pico de compra 19–22 h. Ninguna de esas cifras compara experimentalmente horarios de publicación.

## Cómo se mide y cuándo hay ganador: EisWerk, ZielAlarm, TargetAlarm y Nailuna

[suyo] El método local compara publicaciones de la misma cuenta y antigüedad aproximadamente equivalente, separando plataformas. Las ventanas 24/48/72 h aparecen como ejemplos de control, no como plazos universales obligatorios. Fecha de observación, edad del reel, cobertura de la muestra y contadores disponibles forman parte del resultado. Un dato ausente permanece desconocido, no cero.

[supuesto] Hay tres niveles de conclusión: **señal de alcance** (vistas), **señal de respuesta** (comentarios, compartidos, guardados o acciones por vista) y **venta atribuida**. Que el primero mejore no demuestra el tercero. La retención solo puede analizarse si hay datos; las rejillas públicas del piloto no ofrecen esa medida.

[supuesto] En EisWerk la propuesta de decisión a 48 h prioriza comentarios con la keyword «EisWerk» y compartidos por vista. Comparar tasas exige numerador y denominador del mismo reel y ventana: comentarios relevantes/vistas y compartidos/vistas. Si falta el contador de compartidos, esa parte no se puede evaluar. Los comentarios totales del TOP 10 no equivalen al número de comentarios con keyword.

[supuesto] El ganador operativo es la mejor candidata observada para el objetivo definido y con asociación fiable, todavía sujeta a repetición. No se encontró umbral universal de vistas, tamaño muestral mínimo ni regla estadística de significación para declarar ganador. No hay respaldo para convertir «supera mil vistas» o «llega a cien mil» en criterio universal.

[supuesto] El plan EisWerk propone `utm_content` por ángulo para mejorar atribución. Cambiar un enlace compartido de bio no identifica automáticamente el reel que originó la visita si varias publicaciones lo usan a la vez. Las fuentes ya reconocen que falta el enlace reel→vídeo→pedido; un UTM de ángulo ayuda, pero no transforma una coincidencia temporal en causalidad.

[vídeo] Kevin recomienda al menos tres publicaciones diarias y distingue experiencias por plataforma: repost exacto o cambios pequeños en Facebook, recreación de partes y ganchos en Instagram, mayor recreación/mejora en TikTok. Son recomendaciones del autor, no reglas oficiales ni garantías. Sus observaciones sobre programadores, frecuencias o detección de reutilización no constituyen prohibiciones comprobadas para estas cuentas.

## Variaciones reales de textos: ZielAlarm, TargetAlarm y Nailuna

[suyo] La selección combina ganadores propios, referencias competidoras y variaciones cercanas compatibles con las imágenes. Se conserva el mecanismo: destinatario, relación, ocasión, curiosidad, contraste o invitación a compartir. Un cambio de razón de compra es un ángulo nuevo; un cambio de esposo a novio dentro de la misma situación puede ser una variación de destinatario.

[suyo] Las propuestas llevan traducción española para revisión, aunque el vídeo solo muestre el idioma del mercado. El CTA del caption no pasa automáticamente al rótulo. Keyword y marca corresponden a la cuenta destino; «Alarm» no se hereda a un producto distinto. Tienda expresa del lote, significado y emojis compatibles se conservan; no se inventan prestaciones, disponibilidad, ofertas o testimonios.

[medido] Ejemplos del plan `pilot-six/stage2-corrected/text-variants.json` del 29/10; todos constan como candidatas, sin ganador acreditado en ese archivo:

| Producto/cuenta y fuente | Original y español | Variante y español | Eje registrado |
|---|---|---|---|
| TargetAlarm, `DbBwh1hvZ9j` | “Boys are hard to gift” / Me: 🫡🇩🇪 — «Es difícil regalar a los chicos» / Yo | “Men are hard to gift” / Me: 🫡🇩🇪 — «Es difícil regalar a los hombres» / Yo | Destinatario |
| TargetAlarm, `DanyBt1RhAY` | “Don't show this to your husband 😂🇩🇪” — «No se lo enseñes a tu marido» | “Don't show this to your boyfriend 😂🇩🇪” — «No se lo enseñes a tu novio» | Destinatario |
| ZielAlarm, `DbNqYgQMhKz` | “POV: Du bist für den viralen Erika-Wecker zu MediaMarkt gerannt. 😭⏰” — «POV: Has ido corriendo a MediaMarkt por el despertador Erika viral» | “POV: Dein Freund ist für den viralen Erika-Wecker zu MediaMarkt gerannt. 😭⏰” — «POV: Tu novio ha ido corriendo a MediaMarkt por el despertador Erika viral» | Sujeto |
| ZielAlarm, `De4adzZsbhm` | “Zeig das bloß nicht deinem Mann 😅🇩🇪” — «Ni se te ocurra enseñárselo a tu marido» | “Zeig das bloß nicht deinem Freund 😅🇩🇪” — «Ni se te ocurra enseñárselo a tu novio» | Destinatario |
| Nailuna, `De-Lw25OcB6` | “Die Idee 🤮” — «La idea 🤮» | “Die Idee 😭” — «La idea 😭» | Solo emoji |
| Nailuna, `De9TA68ORj2` | “Nagel-Girlies, RENNT zu dm, nicht laufen! 😭✨” — «Chicas de las uñas, ¡CORRED a dm, no vayáis andando!» | “Nagel-Girlies, RENNT zu dm, nicht laufen! 😭💅” — mismo significado | Emoji final |

[medido] El plan Nailuna 2 advierte que el primer plano del cuerpo conserva el emoji antiguo hasta resolver la fuente editable limpia. Es una limitación concreta: cambiar el gancho no garantiza haber cambiado todas las apariciones del mensaje. No se resuelve acreditando solo el texto planeado ni superponiendo otra capa encima de texto incrustado.

[medido] El lote textual inicial de ZielAlarm, distinto del plan posterior, preparó “Männer sind schwer zu beschenken. / Ich: 😍🇩🇪🎄” («Es difícil regalar a los hombres / Yo»), “Er hat doch schon alles. / Mein Geschenk: 😍🇩🇪🎄” («Pero si ya lo tiene todo / Mi regalo») y “Was schenkt man so einem Mann? / Ich: 😍🇩🇪🎄” («¿Qué se le regala a un hombre así? / Yo»). Mismo cuerpo/audio/duración/caption entre variantes; rendimiento de la base local desconocido y tipografía 06B como diferencia frente al export histórico. No hay resultado comercial acreditado para esas tres candidatas en el manifiesto.

[medido] En Nailuna el primer lote reutilizó una base local aprobada, no vinculada a ganador publicado, y mantuvo Rossmann por elección explícita de esa base. La inspiración de Instagram solo se había visto en miniatura y citaba dm. Entre las candidatas: “Nagel-Girlies, auf zu Rossmann! Nicht trödeln! 😭✨” («Chicas de las uñas, ¡a Rossmann! ¡No os entretengáis!»). La discrepancia de tiendas tiene procedencia documentada; no acredita venta real en ninguna cadena.

## Biblioteca resumida de textos: referencias de Emmanuel para EisWerk, Nailuna y otros nichos

[suyo] La biblioteca del 14/11 es el respaldo para conceptos validados sin referencia textual explícita. Se elige por la acción visible y se adapta a producto, público y mercado. Texto o referencia editorial expresos prevalecen. No se modifica el vídeo para acomodarlo a una frase elegida al azar.

[medido] `catalogo.json` contiene diez familias `WG20261114-01` a `-10`, todas `user_selected_reference`, `performance_metrics: null` y alcance de observación «captura estática; no vídeo completo». «Ganadores» es el nombre de la biblioteca: no hay cifras que demuestren su éxito. Sus originales son ingleses; los ejemplos alemanes reales de este documento proceden de expedientes de ZielAlarm, Nailuna y EisWerk, no de una traducción inventada de este catálogo.

| Familia | Original archivado y traducción | Situación visual que sostiene el mecanismo |
|---|---|---|
| 01 · prohibición/tentación | “Do NOT show this to a Skier...” — «No se lo enseñes a alguien que esquía» | Revelación deseable para un público concreto |
| 02 · compra impulsiva | “Babe stop buying stupid sh*t for the dog” / Me: — «Cariño, deja de comprar tonterías para el perro / Yo» | Dos tiempos: objeción y compra/reacción que la contradice |
| 03 · compartir con aficionado | “Send this to a NY GIANTS fan” — «Envíale esto a un fan de los NY Giants» | Identidad visual clara de una afición |
| 04 · producto subestimado | “It’s just a hoodie” — «Es solo una sudadera» | Inicio ordinario y revelación inesperada |
| 05 · regalo perfecto | “The perfect gift for a grandma doesn’t exi-” — «El regalo perfecto para una abuela no exis…» | El regalo interrumpe la frase; admite afirmación directa si así se presenta |
| 06 · necesidad de un hobby | “Every Book lover NEEDS this...” — «Todo amante de los libros necesita esto» | Demostración inequívoca para ese hobby |
| 07 · comunidad | “AOT fans I made this for you” — «Fans de AOT, hice esto para vosotros» | Diseño para fans; la autoría solo si es real. Variante archivada: “NICHE addicts, for you guys” — «Adictos a [nicho], esto es para vosotros» |
| 08 · tema y tienda | “Snoopy X Costco” — «Snoopy × Costco» | Descubrimiento en tienda; no prueba colaboración ni disponibilidad |
| 09 · dificultad de regalar | “Men are so hard to gift” / Me: — «Es muy difícil encontrar regalos para los hombres / Yo» | Presentación del regalo que contradice la dificultad |
| 10 · POV tras compra | “POV: you bought the best ski mask ever” — «POV: compraste la mejor máscara de esquí» | Uso, prueba o reacción; el superlativo es tono subjetivo |

[medido] La captura 11.18.36 está archivada como contexto sin texto visible; la 14.51.14 resume las diez familias y no añade once textos. Esta síntesis leyó regla y catálogo, no las capturas; no confirma emojis pequeños ni secuencias completas a partir de esas imágenes.

[supuesto] Hay correspondencias útiles sin convertirlas en prueba: la prohibición de la familia 01 se parece al «Zeig das bloß nicht…» de ZielAlarm; la 09 al contraste de regalo de TargetAlarm. Para EisWerk, una revelación o regalo puede sostener 01/05/09; un proceso doméstico puede sostener 10. La compatibilidad visual solo justifica una candidata, no anticipa su rendimiento.

## Resultado verificable del piloto: ZielAlarm y límites de TargetAlarm/Nailuna

[medido] La investigación del 29/10 revisó los primeros 18 reels visibles por cuenta, con fijados separados. En TargetAlarm, `DfAXI91M7B7` mostraba 217 mil vistas y 3,6 mil likes a un día; en la rejilla había ejemplos de 388, 1.399, 47 mil y 650 mil, sin edades comparables abiertas para todos. En ZielAlarm, `De4adzZsbhm` mostraba 190 mil y 858 likes a cuatro días, frente a 503, 69,5 mil, 367 y 8.357 en otras entradas. En Nailuna, `De-Lw25OcB6` mostraba 88,2 mil y 581 likes a dos días; comparadores: 28,1 mil, 73,4 mil, 5.999 y 3.277. Fuente: `research.json`. Son señales históricas de selección, no resultados de los renders locales.

[medido] En Nailuna se observó además “Super einfach anzuwenden: Cat-Eye-Nägel in 5 Minuten 😍💅” («Muy fácil de usar: uñas efecto ojo de gato en cinco minutos»). El propio registro marca la afirmación de cinco minutos como observada, sin validación independiente para replicarla. Una frase en un reel con alcance no prueba la prestación.

[medido] La asociación verificable corresponde a `ZielAlarm-20261029-02-corregido` y [reel DfIDEW1sd8b](https://www.instagram.com/ziellwecker/reel/DfIDEW1sd8b/), publicado el 30/10 a las 16:49:14 UTC. La revisión identificó apertura de caja, inserto de espuma, edredón estampado, rótulo de dos líneas con «Freund» y emojis, y duración local de 14,65 s. Fuente: revisión del 31/10, reutilizada por las siguientes.

| Observación archivada de ZielAlarm | Reproducciones mostradas | Edad/alcance de la evidencia |
|---|---:|---|
| 31/10 | 44,3 mil | 14 h declaradas |
| 01/11, 12:35 UTC | 105 mil | Aproximadamente 44 h |
| 03/11 | 107 mil | Misma asociación verificada |
| 04–05/11 | 108 mil | Contador redondeado |
| 06–08/11 | 109 mil | Contador redondeado |
| 09–11/11 | 110 mil | Última observación leída: 11/11 |

[medido] Todas esas revisiones mantienen pendiente la comparación a igual antigüedad. No aportan ventas atribuidas ni un control hermano a la misma ventana. El caso acredita que una edición entregada alcanzó 110 mil vistas observadas; no demuestra que «Freund» superara a «Mann» ni que el texto fuera la causa.

[medido] El 30/10 TargetAlarm `DfFWuOMxGmJ` tenía 97,3 mil vistas y 635 likes, con publicación 29/10 15:43:27 UTC y texto parecido a “Men are hard to gift”. Quedó **solo propuesto**, sin verificación completa de gancho/cuerpo/duración. No se atribuye a una entrega. Nailuna `DfD_rjPoBaB` tenía 61,4 mil y también quedó sin asociación; los 89,3 mil y 77,7 mil de sus originales históricos no eran métricas de nuevas variantes.

[medido] El 11/11 dos nuevos reels de `@siilvenaa` tenían captions de invierno/coche/parabrisas y duraciones 12,05 y 16,02 s, distintas de los dos exports Nailuna corregidos de 18,04 s. La revisión no les atribuyó resultados ni desplazó la cola. El nombre de cuenta no bastaba para asegurar correspondencia con el producto y las entregas esperadas.

## EisWerk: resultados medidos, patrones y diferencias entre alcance y venta

[medido] `ranking.json` del 20/11 declara **312 reels revisados** de `@eiswerrk` y contadores públicos redondeados. El primer reel figura con 895 mil en ese corte; el informe del 04/12 lo cita con 896 mil. Se conservan ambos cortes, sin convertir una cifra redondeada en medición exacta.

| Reel de EisWerk | Vistas, ranking 20/11 | Comentarios, informe 04/12 | Formato identificado en el informe |
|---|---:|---:|---|
| DbvxgE9Mn8_ | 895 mil | 1.229 | Proceso, verano |
| DeMTYgAMHEn | 706 mil | 370 | Destape, Navidad |
| DfSb_sKsm6q | 486 mil | 261 | Destape, Navidad |
| Dc0xBWesTg6 | 485 mil | 563 | Destape |
| DcbKa5asmit | 456 mil | 468 | Proceso |
| DbyyA0TMovz | 442 mil | 1.341 | Proceso, verano |
| DfxSVmJM2SR | 350 mil | 581 | Destape, Navidad |
| Dc576VVsg66 | 308 mil | 206 | Proceso |
| DdbTolZM_tC | 298 mil | 695 | Proceso |
| DdmUEzMsKGL | 292 mil | 500 | Proceso |

[medido] El análisis de montaje del 22/11 identifica cuatro Destapes y seis Procesos, duración mediana 10,1 s, rango 8,8–16,7 s. Los Destapes duran 12,9–16,7 s con gancho de una toma de 3,6–6,0 s; los Procesos 8,8–10,1 s y abren con el resultado. El cuerpo tiene planos de mediana 1 s. Estos son patrones de vídeos observados, no una prueba de que reducir cualquier vídeo a diez segundos mejore el resultado.

[medido] En los diez EisWerk hay rótulo principal desde el inicio hasta el CTA. El CTA entra en un corte, en el último en ocho y en el penúltimo en dos. Ejemplos archivados: “Weihnachts-Mädels, RENNT ZU LIDL!” («Chicas de Navidad, ¡CORRED A LIDL!»), “Hab's meiner Freundin gekauft – jetzt macht sie nonstop Eis!” («Se la compré a mi novia: ¡ahora hace helado sin parar!»), cierre “Nur Spaß, wir verkaufen sie!” («¡Es broma, la vendemos nosotros!»). Son fórmulas observadas; no acreditan disponibilidad en Lidl.

[medido] Los 71 cortes del TOP 10 no muestran sincronización con la rejilla del beat superior al azar: 24 % frente a 26 % esperado, p > 0,18 en cada vídeo. La mediana de cola quieta es 0,01 s; los cortes siguen la acción. El informe no acredita escucha. Para split testing, esto permite conservar una base de ritmo documentada, sin atribuir la viralidad a una supuesta regla musical que la medición no sostiene.

[medido] El informe comercial del 04/12 declara 2.066 pedidos no cancelados de EisWerk entre 30/07–21/11, más 57 de EisWerk TM del 05–11/11. Instagram figura como canal de 745 pedidos (36 % sobre la distribución publicada de EisWerk), Facebook 130 y Google 376. El informe cita 554 compras de Instagram con `utm_content=link_in_bio`, pero ningún identificador específico de reel/ángulo. Por tanto sí hay venta medida del negocio; no venta atribuida a una variante concreta. Esta síntesis usa las cifras del informe, sin volver a consultar sus bases.

| Episodio EisWerk | Resultado por fecha según informe 04/12 | Qué sabemos del test |
|---|---|---|
| Proceso verano, 07–08/08: 896 y 442 mil vistas en el corte posterior | 447 pedidos entre 10–17/08 | [medido] Coincidencia del mejor tramo comercial con esos reels; sin atribución individual |
| Destape 03/09, 485 mil, y Proceso 05/09, 308 mil | 34 y 36 pedidos el 05–06/09; 75, 50 y 35 el 08–10/09 | [medido] Segundo pico temporal; sin aislar formato, copy o precio |
| Destape navideño 07/10, 706 mil | 9 y 16 pedidos el 07–08/10 | [medido] Alcance alto sin pico comercial equivalente en esa ventana |
| Destape navideño 03/11, 486 mil | 22 pedidos el 04/11; luego EisWerk TM registra 8–14 al día | [medido] Cambio de tienda en la serie; no es caída a cero ni atribución por reel |
| Destape navideño 15/11, 350 mil | 33, 55 y 31 pedidos el 14–16/11 | [medido] Pico coincidente con el día del reel; incluye un día previo |

[supuesto] La hipótesis de que Navidad era demasiado temprana en octubre y comercialmente más pertinente en noviembre es plausible, pero no está aislada frente a precio, tráfico, estacionalidad y otros reels. El aprendizaje defendible es que el ranking de vistas no ordena por sí solo el rendimiento comercial.

[medido] La base analizada el 04/12 tenía 36 reels con métricas, 54 vídeos del producto 2 y `social_posts.video_id` vacío en todos. Los rótulos preparados no pueden cruzarse con cada publicación y pedido. Del 29/11 al 03/12 se registran 15 reels: 13 entre 187 y 39,7 mil vistas y dos del 02/12 con 176 mil y 108 mil. No hay prueba para atribuir esa dispersión a frecuencia, calidad o ángulo.

## EisWerk: calendario de ángulos propuesto y lo que aún no es resultado

[supuesto] Los guiones del 04/12 convierten señales comerciales en candidatas: 734 pedidos de dos unidades y 83 de tres sobre la serie publicada sostienen explorar compra doble; 150 pedidos CH y 139 AT sostienen localizar audiencias; cuatro líneas de Protein-Guide sostienen una exploración fitness pequeña. Ninguna cifra demuestra que un nuevo guion ya se haya publicado o vendido.

| Propuesta EisWerk | Rótulo alemán y español | Señal de evaluación prevista |
|---|---|---|
| Dos unidades/regalo | “Ich hab direkt ZWEI bestellt 🤭🍦 Eine für mich, eine für meine Schwester” — «Pedí DOS directamente: una para mí y otra para mi hermana» | Etiquetados y keyword |
| Pareja/colores | “Rosa für mich, Hellblau für ihn 💕🍦 Jetzt streiten wir nur noch über die Toppings” — «Rosa para mí, azul claro para él; ahora solo discutimos por los toppings» | Comentarios Team Rosa/Hellblau |
| Invierno cozy | “Lebkuchen-Eis im Bett? Ja, bitte 🎄🍨” — «¿Helado de pan de especias en la cama? Sí, por favor» | Guardados y petición de receta |
| Austria/Suiza | “Weihnachts-Mädels, RENNT zu HOFER! 😱🍦” / “… RENNT zur MIGROS!” — «Chicas de Navidad, ¡corred a HOFER/MIGROS!» | Comentarios locales y pedidos del país en tres días; sin asumir causalidad |
| Abuela/nietos | “Oma macht jetzt Eis für die Enkel 🥹🍦 und plötzlich kommen sie jedes Wochenende” — «La abuela hace helado para los nietos y de repente vienen todos los fines de semana» | Compartidos |
| Antojo nocturno | “22 Uhr, Lust auf Eis, alle Läden zu… 🙃” — «Las diez de la noche, ganas de helado y todas las tiendas cerradas» | Identificación en comentarios y horario de pedidos |
| Objeción invernal | “Wer kauft bitte im Dezember eine Eismaschine? 🥶” / “…ich. Und zwar jeden Abend 😌” — «¿Quién compra una heladera en diciembre? / Yo, y la uso todas las noches» | Debate y comentarios EisWerk |
| Fitness | “Mein Protein-Eis nach dem Gym 💪🍨 ohne schlechtes Gewissen” — «Mi helado proteico después del gimnasio, sin remordimientos» | Guardados y comentarios del público fitness |
| Reacción infantil | “Ihre Reaktion… 😭🎁🍦” — «Su reacción…» | Compartidos y comentarios de madres |

[supuesto] La semana propuesta combina lunes compra doble + Austria; martes pareja + noche; miércoles reacción infantil + Suiza; jueves receta invernal + objeción; viernes abuela + proteína. El fin de semana repetiría los dos mejores por comentarios EisWerk/vista con otra referencia. Sigue siendo calendario de prueba, sin resultados medidos de esas piezas.

[supuesto] El plan conserva sin validar la compatibilidad con leche vegetal y excluye ese ángulo hasta comprobarla; tampoco aporta cifras nutricionales para proteína. La existencia de un guion con quark o un eBook no acredita por sí sola el funcionamiento concreto de la receta. Son dependencias del concepto, no hallazgos de un split test.

## Otros tests: FaltLiebling, GlaceMalice, BlitzKumpel, BoucleMalice, WichtelWitz, ReiseKuscheln y Marvella

[medido] El control de Instagram del 03/11 a las 22:49 UTC, reproducido en la actualización del 04/11, aporta alcance público de otros tests. Son observaciones de rejilla sin comparaciones a igual edad ni asociación a slots V1–V4. Permiten describir dispersión y descartar falsas atribuciones, no declarar una mecánica ganadora.

| Producto/cuenta | Resultado archivado | Límite de interpretación |
|---|---|---|
| FaltLiebling `@faltliebling` | 9 reels; 8 superan 1.000; máximo `DfAIOUmMiM6`, 9.741; otros 3.816, 3.610 y mínimo 142 | Sin identidad de variante ni ventas; la aprobación del acabado del 25/10 es evidencia distinta |
| GlaceMalice `@glacemalice` | 6 reels: 325, 161, 190, 181, 182 y 2.007 (`DfAesUhMGhP`) | Una publicación destaca, sin prueba de qué factor cambió |
| BlitzKumpel `@blitzkumpel` | 11 reels; máximo antiguo ≈12.000; reel de proyector confirmado `DfJDoyIOc0v`, 1.447 | El máximo de otro contenido no es rendimiento del proyector actual |
| BoucleMalice `@boucle_malice` | 2 reels, 31 y 163 | Perfil con guion bajo confirmado por logo/producto; no el candidato vacío sin guion |
| WichtelWitz `@wichtelwitz` | 3 reels de pantalones, 190, 192 y 198 | Ninguno supera mil; eso no constituye criterio universal de descarte |
| ReiseKuscheln `@reisekuscheln` | 3 reels, 183, 166 y 130 | Producto y logo observados; sin ganador de variante identificado |
| ZehenWonne `@zehenwonne` | 1 reel `DfQG86fuZj0`, 116 | Una observación no permite comparación interna |

[medido] El expediente Marvella Amla selecciona en `@shamanglenroy`, el 02/11, `De7VoD-jgmb` con 564 mil vistas entre 66 contadores recogidos. Excluye `DeHX3GbCvxU` con 1,2 millones porque promociona otro suplemento, Primal Storm. Es una selección medida de referencia del producto, no resultado medido de la réplica local ni máximo histórico absoluto.

[medido] El control deja sin perfil/producto propio confirmado a FestFrech, FlauschHafen, FrechFlausch, NagelFunkel y PuzzleStube; RiccioVivo aparece privado y no verificable. Los homónimos o un perfil no accesible no acreditan cero publicaciones ni cero resultados.

[app] El expediente `Tests-AngulosVenta-20261106` aporta recibos de instalación/activación, no datos de venta de ángulos. `activation-result.json` declara lotes y referencias/aprobaciones idénticos, `generation: false`; `panel-ready.json` indica producción y ejecución deshabilitadas y cero llamadas a proveedor en ese control. El nombre de la carpeta no prueba que se ejecutaran tests comerciales.

## Constantes de edición y trazabilidad: EisWerk, FestFrech, PuzzleStube y todas las cuentas

[suyo] La elección vigente desde el 16/10, ratificada el 31/10, es 06B: TikTokDisplay-Medium blanco, contorno exterior negro 0,05 em, interlínea 35/31 em y caja fija x112/y287/ancho886/alto318 en 1080×1920, centrada e invisible. Sustituye la elección histórica F/Arial. FestFrech y PuzzleStube motivaron una corrección de seguimiento del pecho; el texto permanece fijo, también en infoproductos. En un split de copy, variar estilo o posición sería otro factor.

[suyo] Frames y clips se generan limpios; los textos llegan en edición posterior. El `text_mode=none` heredado no significa entrega final sin rótulos. Las órdenes escritas no acreditan por sí solas que todos los ejecutores las apliquen: la nota del 31/10 distingue implementación, despliegue y recibos.

[supuesto] Para poder razonar sobre resultados, el expediente útil reúne padre/URL/hash, cuenta/mercado/plataforma, hipótesis, variable y constantes, texto original/adaptado/español, cortes y música recuperables, salida real y revisión, ID de entrega y publicación vinculada, fecha/edad y métricas. Los estados «candidata», «preparada», «entregada», «publicada» y «ganadora observada» no son intercambiables.

[supuesto] Lo aprendido con mayor respaldo es concreto: ZielAlarm tiene una entrega vinculada con seguimiento hasta 110 mil vistas; EisWerk tiene formatos recurrentes y ventas del negocio, pero sin atribución por variante; otros perfiles muestran dispersiones fuertes y riesgos de confundir productos. No se encontró una prueba completa que establezca ventas incrementales causadas por un cambio aislado de gancho, texto o emoji.

## Fuentes no leídas

[medido] `/Volumes/T7/PRINCIPAL-APP/cerebro-productos/*.md`: la ruta no ofreció archivos al intentar leerlos; el shell devolvió «no matches found». Por ello no se pudieron contrastar README, metodo, productos, arquetipos y diario para eliminar repetición. No se sustituyeron por documentos del worktree.

[medido] No se leyeron vídeos, imágenes ni zips. En la biblioteca del 14/11 se leyeron regla y catálogo, no capturas. Las secuencias y observaciones visuales citadas proceden de informes archivados; esta tarea no acredita visionado ni escucha nuevos.

[medido] En SplitTesting y Tests-AngulosVenta se inventariaron md/json/txt y se leyeron los archivos temáticos enumerados en Fuentes; no todos los recibos técnicos, copias de seguridad, manifiestos y planes de render. La búsqueda adicional quedó acotada a profundidad 4 y no acredita exhaustividad sobre todo el SSD. Las referencias externas a YouTube/Instagram se usaron mediante evidencia local archivada, sin consulta nueva. No se reabrieron bases de producción ni finanzas; las cifras EisWerk proceden del informe del 04/12.
