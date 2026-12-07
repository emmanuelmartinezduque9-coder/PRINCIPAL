# Lo que no funcionó y por qué (2/2): lotes, resultado del 04–05/12, proceso y lecciones

Fuentes: /Volumes/T7/PRINCIPAL-APP/docs/auditoria-lotes-20261204.md · /Volumes/T7/PRINCIPAL-APP/docs/resultado-lotes-0412-0512.md · /Volumes/T7/PRINCIPAL-APP/docs/reglas-origen/cerebro/lecciones/*.md (143 archivos, todos) · /Volumes/T7/PRINCIPAL-APP/docs/reglas-origen/memory-context/{aprendizajes-lote81-20261120, auditoria-edicion-ssd-20261115, hoofholly-referencia-visual-muy-aprobada-20261105, sin-overlays-ni-paneles-negros-20261030}.md · /Volumes/T7/PRINCIPAL-APP/docs/{correcciones-acumuladas, revisor-videos, lote-rechazo-con-correccion}.md · "/Volumes/T7/AUTOMATIZACION SEGA/AnalisisLote{34,39,52,57,63}" (reseñas visuales y peticiones humanas en json/md) · /Volumes/T7/PRINCIPAL-APP/CLAUDE.md (casos reales citados en las reglas) · memoria del dueño (/Users/emmanuelmartinezduque/.claude/projects/-Volumes-T7-PRINCIPAL-APP/memory/*.md, los 29 archivos) · cerebro-productos/{productos,diario,metodo,arquetipos,README}.md (solo para no repetir)

Continuación de `lo-que-no-funciono-1.md` (secciones 1–8: productos, producto/variante, entornos, personas, rótulos, cortes, realismo, motores). Marcas: [medido] cifra real con su origen · [suyo] lo dijo o decidió Emmanuel · [vídeo] lo dice un curso o vídeo · [app] cómo lo hace o lo detectó la app (o el sistema antiguo de Codex) · [supuesto] deducción sin prueba. Productos y cuentas citados: EisWerk, HaarZauber, FalterPfote, KreuzKapuze, ReifenGlanz, PlusterMaler, LamellenWandel, SofaLeiste, KinnRuhe, MuffelGrün, KlangVonDir.

Aviso de numeración: en `resultado-lotes-0412-0512.md` los vídeos se numeran por producto («EisWerk Vídeo 55»); en la auditoría y en las reglas de CLAUDE.md, con el identificador global de la base («HaarZauber 47, lote 10»). No son los mismos números.

---

## 9. Fallos de lotes: cifras de la auditoría del 04/12/2026 (31 lotes, EisWerk, HaarZauber, FalterPfote, KreuzKapuze, ReifenGlanz, PlusterMaler, LamellenWandel, SofaLeiste, KinnRuhe)

Todas [medido] salvo que se diga lo contrario; de `auditoria-lotes-20261204.md` (volcado 04/12 18:55 UTC, solo lectura).

### 9.1 Resumen
- 31 lotes, 190 vídeos en lotes (más 8 sueltos); 170 llegaron a tener un montaje, 8 saltados sin montar y 12 sin terminar (2 de ellos, el 238 y el 241, seguían en marcha).
- Tiempo total mediano por vídeo montado: 117 min (lotes 1–13), 161 (14–23), 164 (32–40), 246 min (lote 41).
- Pared del desglose mediana: 3,1 min (lotes 1–13), 5,9 (14–23), 39,6 (32–40), 119,5 (41–42). El resto de la cadena no empeoró: imagen 1–2 min, clip 6,6, montaje 1,6–1,9; Topaz 1,8 salvo el 04/12 (16,9).
- Montajes fallidos: 115 de 394 intentos en lotes (84/221 en lotes 1–13; 28/117 en 14–23; 1/38 en 32–40; 2/18 en 41–42).
- Desgloses fallidos: 112 de 431 (26 %); en el lote 41, 40 de 76 (4,5 por vídeo; los vídeos 238 y 241 llegaron a 10 desgloses cada uno).
- Llamadas a Claude: 11.009 en 13 días (10.486 hechas, 522 fallidas), unas 52 por vídeo de lote de media y unas 255 por vídeo el 04/12 (4.598 llamadas para 18 vídeos). La cola del Mac no es el límite: espera mediana 1 s, 11,1 h de cola frente a 43,6 h de ejecución.

### 9.2 Causas de lentitud medidas (no es falta de capacidad del Mac)
- **`avatar-visible-v1` (46 % de las llamadas):** 5.089 llamadas, 3.735 solo el 04/12 (6,9 h de hueco). Cada combinación nueva de requisitos de una persona recorre toda la biblioteca de avatares de uno en uno (entre 54 y 173 avatares; 12,5 min de pared de mediana, hasta 95 min). La biblioteca pasó de 19 a 104 avatares y cada avatar acumula 145 etiquetas de media.
- **Estilo de competencia rehecho por vídeo:** la clave de caché incluía el texto de la tarjeta, así que cada vídeo con indicaciones distintas volvía a analizar los 5 vídeos de la competencia (12–25 min en serie): 16 huellas para 2 productos en 2 días (ReifenGlanz 9 y PlusterMaler 7), 142 llamadas, 3,6 h de hueco el 04/12.
- **Desgloses rehechos:** 431 desgloses para 190 vídeos (2,2 por vídeo); cada rehecho repite Pinterest (468 búsquedas, 16 en el único vídeo del lote 35) y el reparto de personas. Causa del 04/12: llamadas cortadas por reinicios del agente del Mac y pausas que no se reanudaban.
- **El lote esperaba a todos para empezar las imágenes:** «enviado → arranque de imágenes» 285 min (lote 39), 142 (14), 118 (41), 107 (35), 89 (32), 73 (6).
- **Modo «comparar» con Codex:** 2.944 comparaciones, error de Codex en 1.985 (937 «Codex no tiene sesión»); tiempo extra medido 1,2 h.
- **Topaz en serie por tomas** (14 de 15 vídeos con tomas sin solape entre generaciones; vídeo 233 tardó 156 min).

### 9.3 Clasificación de fallos de desglose (112)
- 31 «La petición a Claude no es válida; avisa al dueño» (lote 6: 21; lote 8: 10). Fue la causa de la regla de colaboradores [suyo, 24/11]: el lote 8 de Sebastián se paró así; «completa confianza»: no hay barrera de seguridad ni «avisa al dueño» para quien usa la app.
- 21 «El Mac no ha podido hacer esta llamada a Claude» (lote 41: 20); 14 «Las indicaciones cambiaron mientras se hacía el desglose» (lote 14); 12 «El desglose se interrumpió» y cierres a mano; 10 «reanudado a mano (pausa por Mac sin respuesta)»; 6 «interrumpido: se repite tras el arreglo de avatares»; 5 «relanzado (Mac reiniciado)»; 2 «[vigilante] sin señales de avance»; 2 «No se pudo preparar una de las fotos del producto» (lote 15).

### 9.4 Tareas del Mac fallidas
- 296 llamadas `cerebro:adn` con «robots.txt» (25/11, fuera de lotes); 292 «sin_sesion» de Instagram (25/11–01/12); 130 «El Mac se desconectó antes de recoger la tarea»; 100 «El Mac se apagó o Claude Code perdió la sesión» (48 el 02/12, 28 el 03/12); 51 sin señales a medias; 59 «exceeded the N output token maximum»; 17 descargas de Instagram (yt-dlp «empty media response» 13, límite 3, cookies 1); 5 enlaces `facebook.com/share/r/…` sin extractor (04/12); 5 `ENOENT /Volumes/PRINCIPAL-DATOS/tmp` (disco SSD desmontado); 4 «Claude Code tardó más de 10 minutos».
- 48 arranques del agente del Mac en 13 días (8 el 03/12, 4 el 04/12); el agente se actualizó dos veces con el lote 41 en pleno desglose.

### 9.5 Paradas, saltados y rechazos
- 9 paradas «la imagen ha llegado al máximo de 2 regeneraciones» (lotes 15: 6, 10: 2, 17: 1); 8 de los 10 vídeos saltados fueron por ese tope. [suyo, 29/11] Esta mecánica se sustituyó: «rechazar es corregir»; nada se regenera a sus espaldas.
- Rechazos de imagen: 54 del dueño y 59 del sistema («Corrección automática», «Rehacer…»), el sistema concentrado en el lote 15 (27), 14 (11), 17 (9), 10 (4); desde el lote 32 solo 1. Motivos automáticos más repetidos: la imagen copia el fondo de la referencia (10), falso cambio del plan de la tarjeta (9), sobrevive una cara de la referencia (7).
- Rechazos de clip: 4 del dueño y 19 del sistema (10 en el lote 10).
- Otras paradas: 2 por «indicaciones cambiaron; repite el desglose» (lotes 10 y 14), 1 «Falta el vídeo de referencia» (lote 8), 1 «Higgsfield no responde» (lote 15), 1 por orden del dueño (lote 15, 29/11), 1 «Higgsfield bloquea el clip también con el prompt reescrito» (lote 21), 1 «Falta un avatar real distinto para cada persona» (lote 35).
- Sin terminar y sin saltar (12): seis con imagen generada y sin aprobar, tres con el clip parado y uno con el montaje fallido («el diálogo sigue sin traducir después de doblarlo otra vez», vídeo 103); los vídeos 238 y 241, 10 desgloses cada uno.

### 9.6 Montajes fallidos (119 de 407 intentos; 115 en lotes)
- 28 por «comprobación final»: diálogo sin traducir tras doblar (lote 11: 19; 14: 6; 13: 2; 10: 1); 27 «el montador no dejó resultado» (2 SIGSEGV; lote 6: 22); 25 de ffmpeg («Error initializing output stream», «Resource temporarily unavailable»; lote 10: 18); 11 por plan de la tarjeta en lote 17 (indicaciones cambiadas durante el montaje, rondas agotadas); 7 «límite de intentos»; 5 «sin saldo» (lote 12); 4 `KeyError: 'start'`; 4 SIGINT por despliegue en mitad del montaje; 2 «sin diálogo audible en el idioma pedido» (vídeo 233).
- Casos extremos: KreuzKapuze vídeo 66 (lote 11): 19 montajes, 18 fallidos, 2.505 min; en lotes 10 y 11, 46 h y 15 h de etapa de montaje por reintentos fallidos.
- Desde el lote 32: 3 fallos en 56 intentos; el montaje ya no es problema de tiempo.

### 9.7 Preguntas al dueño (104 respuestas registradas)
- 49 «¿Qué variante sale?» (el 47 %, y cuando se pregunta el vídeo espera 51–192 min de mediana); 15 «Higgsfield bloqueó el clip…»; 17 «Falta una foto real para <persona>…»; 8 «¿Qué avatar sale?»; 7 «Corrección automática del texto de generación»; 8 otras.
- [app] Recomendación de la auditoría, ya alineada con su regla de elegir todo al crear el lote [suyo, 29/11]: elegir la variante al crear el lote.
- Espera del dueño para aprobar o rechazar imágenes: 237 h sumadas (mediana 11,8 min por vídeo); la espera del sistema entre imágenes por correcciones automáticas, 75 h.

### 9.8 Lotes concretos que fallaron o se atascaron
- **Lote 1 (22/11, EisWerk, 1 vídeo):** sin terminar; 3 desgloses, 159 min de espera de aprobación.
- **Lote 6 (24/11, EisWerk + FalterPfote + HaarZauber, 15 vídeos):** 13 montados, 2 sin terminar; 38 desgloses con 21 fallidos («petición no válida»); 46 montajes, 25 fallidos; vídeos 17 a 22 con 88–90 min de desglose y mediana de total 144 min (FalterPfote 21 y 22: 9–10 montajes con 6–7 fallidos). Caso de la regla de entornos (súper entero).
- **Lote 8 (24/11, LamellenWandel, 5 vídeos):** 4 montados, 1 saltado (referencia fallida), 15 desgloses con 11 fallidos; desglose de 54–57 min; vídeo 27 con un clip de 37 min.
- **Lote 10 (25/11, 20 vídeos, EisWerk, FalterPfote, HaarZauber, KreuzKapuze):** 17 montados, 1 saltado (KreuzKapuze 54), 2 sin terminar; 78 montajes con 25 fallidos; desglose de 24 min (mediana) y mediana de total 744 min; 10 rechazos de clip del sistema; fue el lote de la regla de marcas inventada (sección 5.3).
- **Lote 11 (26/11, 9 vídeos):** 38 montajes, 20 fallidos (19 de «comprobación final» de diálogo), 46 h de montaje, KreuzKapuze 66.
- **Lote 14 (28/11, 20 vídeos, 5 productos):** 63 desgloses con 26 fallidos, 142 min de arranque de imágenes, 64 montajes con 17 fallidos; KreuzKapuze 102 y 104: 9 y 8 desgloses (7 fallidos).
- **Lote 15 (29/11, 22 vídeos):** 16 montados, 5 saltados (tope de 2 regeneraciones; EisWerk 112 y 115, KreuzKapuze 122 y 123, ReifenGlanz 124), 27 rechazos automáticos de imagen; preguntas con respuestas de más de 6.000 min (EisWerk 112 y 113).
- **Lote 17 (29/11, EisWerk + ReifenGlanz, 5 vídeos):** 1 saltado, 11 montajes fallidos por plan de la tarjeta (ver 6, vídeos 13 y 14).
- **Lote 35 (01/12, ReifenGlanz, 1 vídeo):** parado por «falta un avatar real distinto para cada persona»; 16 búsquedas de Pinterest, 1.048 min (914 de espera de aprobación).
- **Lote 41 (04/12, 17 vídeos) y 42:** desglose 120 min de mediana; 76 desgloses, 40 fallidos, 18 montajes con 2 fallidos; lote 42 (PlusterMaler 241): 10 desgloses, clip fallido, sin montar.
- **Lote 39 (03/12, 13 vídeos):** 285 min hasta la primera imagen; PlusterMaler 213: desglose de 1.008 min, 1.247 min de total; PlusterMaler 215: 953 min de desglose con 848 min esperando preguntas.
- **Lote 38 (PlusterMaler 206):** sin terminar tras 2.661 min de desglose.

---

## 10. Resultado de los lotes del 04 y 05/12 (EisWerk, HaarZauber, PlusterMaler, ReifenGlanz): 37 vídeos, 24 no cumplen

[app, `resultado-lotes-0412-0512.md`] Revisor automático: Whisper + ffprobe + visión sobre el MP4 montado contra la tarjeta (`revisor-videos.md`). Es una comprobación del sistema, no la opinión de Emmanuel: el documento no recoge si él estuvo de acuerdo.

| Producto | Vídeos | Cumplen | No cumplen | Sin revisar |
| --- | --- | --- | --- | --- |
| EisWerk (55–65) | 11 | 2 (60, 63) | 4 (61, 62, 64, 65) | 5 (55–59) |
| HaarZauber (47–55) | 9 | 0 | 8 (47, 48, 49, 51, 52, 53, 54, 55) | 1 (50) |
| PlusterMaler (8–16) | 9 | 0 | 7 (9, 11, 12, 13, 14, 15, 16) | 2 (8, 10) |
| ReifenGlanz (21–28) | 8 | 1 (25) | 5 (22, 23, 26, 27, 28) | 2 (21, 24) |
| Total | 37 | 3 | 24 | 10 |

Causas (cada vídeo suele tener dos hallazgos; recuento mío de los motivos que aparecen en la tabla, [supuesto] porque el texto del documento está truncado):
- **Producto, caja o variante equivocados:** al menos 13 vídeos (detalle en 2.1).
- **Rótulos o texto mal:** al menos 9 (texto original de la referencia, traducción literal del producto de la referencia, texto que el desglose había eliminado, cartel mal escrito, rótulo no aprobado).
- **Cortes y tiempos que no caen donde pide el plan o revelado anticipado:** al menos 8 (HaarZauber 49, 53, 54; PlusterMaler 11, 12, 13, 15; ReifenGlanz 23, 27; EisWerk 64).
- **Personas y continuidad:** HaarZauber 53 (ropa distinta entre tomas), ReifenGlanz 22 (cuarto hombre fuera de estilo).
- **País y marca:** HaarZauber 48: la voz nombra Target (el motivo completo está truncado en el documento; encaja con la adaptación de país); HaarZauber 52 deja ver una estrella de Mercedes-Benz.
- **Efecto del producto:** PlusterMaler 11 (el copo no se hincha con secador sino con una boquilla blanca), ReifenGlanz 26 (la llanta no se ilumina en rojo).

Lectura [supuesto]: cuatro causas de fondo se repiten desde septiembre y no son del producto concreto: (a) el motor conserva lo de la referencia (producto, caja, rótulo); (b) el plan de la tarjeta no se traduce en tiempos exactos; (c) la variante o la caja se describe pero no se comprueba contra el asset; (d) el revisor no cubre el 27 % de los vídeos (10 de 37) sin revisar. Los únicos vídeos «limpios» de EisWerk 60 y 63 y ReifenGlanz 25 sirven de caso de control para comparar su tarjeta.

---

## 11. Fallos de proceso que costaron créditos, horas o confianza (para no repetirlos)

- **Decir «hecho» sin prueba.** [suyo, 29/11, «jamás… mentiras»] Se dijo que los vídeos 13 y 14 del lote 17 «cumplen» y no cumplían (ver 6). Antes, en Codex (31/08) los frames «montados en la app» no estaban, la entrega diaria nunca se había hecho y la app llevaba desde el 30/08 devolviendo 404 con «La app está al día» porque la comprobación miraba fechas de fichero. [app] Una comprobación que mide lo fácil y no lo importante no demuestra nada. Una prueba mostrada a él (no mi palabra).
- **Arreglar a mano.** [suyo, 29/11] Si falla algo, se arregla en el código, se publica, se verifica y se le avisa para que rehaga el vídeo desde la app. Corregir un vídeo a mano le deja sin garantía de que la app funcione y el fallo vuelve en el siguiente lote.
- **Crear o ampliar reglas sin pedirlo.** [suyo, 25/11] Origen: marcas de terceros (5.3). Toda corrección es para su caso; si parece general, una frase de pregunta.
- **Gastar de más o por reflejo.**
  - [suyo, 27/11] Un intento de imagen = una imagen (count 1); KlangVonDir 87–89 salió con count 2 por intento.
  - [suyo, 29/11] Cada intento se le enseña; una «comprobación de personas» automática gastó intentos que nunca vio.
  - [suyo, 02/09] Si un frame cuesta más de dos imágenes, se para; en ZielAlarm 4 se gastaron tres y la tercera tampoco valía.
  - [suyo, 02/09] Nunca se genera un clip sin enseñarle antes el frame (ZielAlarm, «aún no estás al nivel de hacerlo directamente»).
  - [suyo, 29/11] «Parámetros antes de enviar»: la opción de traducir (se ponía como interruptor visible solo tras montar) le obligaba a intervenir a mitad de lote.
  - [suyo, 24/11] Un valor siempre deseado (diálogo traducido, Genjutsu Motion Transfer) no lleva interruptor; un lote salió sin traducir por un interruptor apagado.
- **Pruebas en producción sobre datos reales.** [app, 24/11] Una prueba de «¿Qué quieres cambiar?» cambió el CTA del vídeo 24 (montaje 69) sin que lo pidiera y hubo que deshacerlo (montaje 70). [app, 10/09] En Codex, comprobar menús nativos activó «Quitar del lote» sin confirmar y se tuvo que recuperar el trabajo. Las pruebas van sobre una copia temporal que se borra.
- **Colaboradores frenados por barreras.** [suyo, 24/11] Lote 8 de Sebastián parado con «avisa al dueño». Misma confianza que el dueño.
- **Muros que gritan en falso o se tocan.** [app, Codex] Un muro que se edita cuando estorba no es un muro (31/08); un muro que comprueba el registro entero bloquea el trabajo de hoy por datos viejos y en silencio (04/09); un auditor que acusa sin preguntar a la fuente se acaba ignorando (04/09); una comprobación por fecha debe medirse contra el día del turno (05/09, bloqueó un turno que cruzó la medianoche). Una regla vive una vez (contrato único) o las copias se separan (la lista negra solo estaba en imagen).
- **No leer el mensaje entero.** [app, 01/09] Un concepto creado en el mismo mensaje manda sobre el viejo con el mismo número; los detalles de un clip pueden venir en otra sección del mensaje.
- **Conceptos a medias.** [app, 03/09] Un concepto de un solo clip no es concepto (cinco encontrados guardados así, tres veces en un día); un concepto «listo» es el que tiene en el registro los mismos clips que en su carpeta. «La parte de conceptos… ASQUEROSO» (04/09): 30 problemas medidos al auditar (14 clips con el id del frame cortado a 8 caracteres, frames que desaparecían del panel, clips sin prompt guardado).
- **Interfaces que no pidió.** [suyo, 12–13/09] Rechazó la pestaña Granja (formularios para copiar métricas) y retiró «Siguiente vídeo para publicar» y «Pruebas y entregas»; el selector de carpetas de canciones se rechazó por enredar la interfaz (un solo desplegable agrupado). Cada cambio de interfaz tiene que eliminar una acción real suya. Selector visual con miniaturas para conceptos, frames y avatares (los desplegables de texto no sirven para elegir imágenes).
- **Gasto y créditos de Higgsfield.** [suyo, 13/09] No quiere confirmar importes repetidamente: producir el encargo ya autoriza el gasto normal. [suyo, 03/12] Sin cotizar ni presupuesto previo.
- **Medidas de consumo que no demuestran nada.** [app, 19/09] Un 13 % de uso del plan no se convierte en dólares por lote; Graphify se retiró por su orden sin auditar su coste.
- **Fallos de recepción del móvil.** [app, 08/09] Copiar un MP4 a la carpeta de iCloud no demuestra subida, invitación aceptada ni recepción en el móvil.

---

## 12. Lecciones transversales (qué sabemos y por qué)

1. **Los fallos de vídeo no son de «un producto»: son de proceso.** [medido, sección 10] Con cuatro productos distintos aparecen los mismos 4 motivos. Cambiar de producto no los arregla.
2. **El producto de la referencia sobrevive si no se le dice qué ocupa su sitio.** [app] Sustituir exige declarar origen y destino con asset (forma, color, efecto) y comprobar el resultado contra el asset, no el prompt.
3. **Cada fallo que se «arregla» solo en un prompt vuelve.** [app] Los arreglos que duraron fueron los que cambiaron el código o el flujo (nombres distintos para cosas distintas, una sola puerta, un control que mira el resultado).
4. **El revisor no es Emmanuel.** [app] Los 24 incumplimientos del 04–05/12 son de un revisor automático; lo que Emmanuel aprueba son los resultados («PERFECTO» ReifenGlanz 5; «está bien el vídeo» MuffelGrün; «EXACTAMENTE eso» KreuzKapuze 16).
5. **Un frame correcto no garantiza un vídeo correcto.** [app, Codex 11/09] Aprobar el frame o el prompt no prueba que el vídeo obedezca (zoom, caída de café omitida, cajas anchas). Hay que mirar el MP4.
6. **Menos preguntas y menos decisiones propias.** [suyo] El 47 % de sus respuestas era «¿qué variante sale?»; lo que se puede decidir con las reglas o mirando la imagen no se pregunta. Y lo que no pidió no se cambia (marcas, la botella, la mirada a cámara).
7. **Número de intentos.** [suyo] Un frame que cuesta más de dos imágenes se para (02/09, en Codex). Desde el 29/11, cada imagen o clip se genera una vez, se le enseña y, si lo rechaza, sale un solo intento nuevo con la corrección que él escribe; los demás vídeos del lote siguen.
8. **Para qué sirven las cifras de tiempo.** [medido] El cuello de botella del 04/12 estaba en cadenas en serie dentro del desglose y en trabajo repetido, no en la capacidad del Mac ni de Higgsfield (salvo Topaz ese día).
9. **Lo que no se ha podido saber [medido, auditoría, sección 8].** A qué vídeo pertenece cada llamada de desglose; el momento exacto de las aprobaciones de clip; por qué Higgsfield tardó en Topaz el 04/12; si los 158 `dubs` son de Higgsfield o ElevenLabs; el tiempo de descarga del enlace por vídeo.
10. **Productos: ver `productos.md`.** Las causas de no-venta son viralidad sin intención, plataforma/país del tráfico, producto sin efecto wow, cuenta o público sin segmentar y falta de datos de venta por reel. Ver `metodo.md` (fórmula uso → dinero por millón; nicho + efecto wow → vistas).

---

## Fuentes no leídas o parciales (ver también 1/2)
- docs/resultado-lotes-0412-0512.md: las columnas «Lo principal» vienen truncadas con «…»; no se pudo leer el segundo hallazgo completo de cada vídeo. Las causas de la sección 10 son un recuento de lo visible.
- "/Volumes/T7/AUTOMATIZACION SEGA/AnalisisLote{34,39,52,57,63}": son sobre todo json de preflight, recibos y revisiones; leí los resúmenes de las revisiones visuales y las peticiones humanas (lote 34 V2–V8, lote 39, lote 52 r2–r4, lote 57 y 63). No se leyeron los json de 100–440 KB (preflight-eiswerk-gelatovivo, clip-source-review, edit-text-analysis, manual-body-*), ni las decisiones línea a línea de lote 57; los veredictos finales del lote 57 y 63 sobre vídeos no están en lo leído.
- No se encontró un resultado de ventas por vídeo o lote; la parte de «productos» depende de lo que ya contienen `productos.md` y `diario.md`.
- Las lecciones antiguas de Codex (ago–oct 2026) usan cuentas (EisMeister, EisZwilling, GelatoVivo, FlauschNest, RentierGlanz, NikolausLicht, KuschelGrinch, Nailuna, RufZeit, WärmeNest) que no están en la lista de productos de hoy; se citan como caso real de causas, no como estado actual.
