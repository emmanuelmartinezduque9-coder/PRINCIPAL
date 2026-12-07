# Lo que no funcionó y por qué (1/2): productos y fallos de vídeo

Fuentes: /Volumes/T7/PRINCIPAL-APP/docs/auditoria-lotes-20261204.md · /Volumes/T7/PRINCIPAL-APP/docs/resultado-lotes-0412-0512.md · /Volumes/T7/PRINCIPAL-APP/docs/reglas-origen/cerebro/lecciones/*.md (143 archivos, todos) · /Volumes/T7/PRINCIPAL-APP/docs/reglas-origen/memory-context/{aprendizajes-lote81-20261120, auditoria-edicion-ssd-20261115, hoofholly-referencia-visual-muy-aprobada-20261105, sin-overlays-ni-paneles-negros-20261030}.md · /Volumes/T7/PRINCIPAL-APP/docs/{correcciones-acumuladas, revisor-videos, lote-rechazo-con-correccion}.md · "/Volumes/T7/AUTOMATIZACION SEGA/AnalisisLote{34,39,52,57,63}" (reseñas visuales y peticiones humanas en json/md) · /Volumes/T7/PRINCIPAL-APP/CLAUDE.md (casos reales citados en las reglas) · memoria del dueño (/Users/emmanuelmartinezduque/.claude/projects/-Volumes-T7-PRINCIPAL-APP/memory/*.md, los 29 archivos) · cerebro-productos/{productos,diario,metodo,arquetipos,README}.md (solo para no repetir)

Cómo leerlo. Es el catálogo de fallos agrupado por causa, con el caso real (producto, lote, vídeo) y la cifra cuando existe. Marcas: [medido] cifra real con su origen · [suyo] lo dijo o decidió Emmanuel · [vídeo] lo dice un curso o vídeo · [app] cómo lo hace o lo detectó la app (o el sistema antiguo de Codex) · [supuesto] deducción sin prueba. La lista de productos que no vendieron está en `productos.md` y `diario.md`; aquí solo se resume en la sección 1 y se añade el porqué.

Aviso de numeración. En `resultado-lotes-0412-0512.md` los vídeos se numeran por producto («EisWerk Vídeo 55», «HaarZauber Vídeo 47»); en `auditoria-lotes-20261204.md` y en las reglas de CLAUDE.md se numeran con el identificador global de la base («HaarZauber 47, lote 10»). Son números distintos: «HaarZauber Vídeo 47» del 04/12 no es el vídeo global 47 del lote 10.

Este archivo (1/2) cubre: 1 productos sin venta · 2 producto o variante equivocados · 3 entorno sin sentido o copiado · 4 personas y caras · 5 rótulos, textos y marcas · 6 cortes, tiempos y acciones · 7 realismo «hecho con IA» · 8 motores y filtros. El archivo 2/2 (`lo-que-no-funciono-2.md`) cubre: 9 fallos de lotes con cifras (auditoría 04/12) · 10 resultado de los lotes del 04 y 05/12 · 11 fallos de proceso (decir «hecho» sin prueba, reglas inventadas, gasto) · 12 lecciones transversales.

---

## 1. Productos que no vendieron o vendieron poco, y por qué (EisWerk como contraste, TargetAlarm, crochet, peluche de Jesús, FaltLiebling, plancha de HaarZauber, ReifenGlanz, FrostNacht, LamellenWandel, BeifahrerBär)

Remite a `productos.md` (cifras por cuenta) y a `diario.md` (experiencia de Emmanuel). Aquí, la causa de cada fallo.

- **Viralidad sin intención de compra = poco dinero.**
  - TargetAlarm (despertador con diana, cuenta US): reels de casi 10 M y unos 22.000 $ en total. [suyo] Muchos compartidos, pocos comentarios: es gracioso. [medido, productos.md] 0,3 comentarios por 1.000 vistas con 16,8 M de vistas en 15 reels.
  - Crochet en Alemania: [suyo] muy viral y casi sin ventas.
  - Peluche de Jesús que respira (TikTok): [suyo] 12 M de vistas en un vídeo y 400 €.
  - Lectura con el método de Sam [vídeo, metodo.md]: la broma se hace viral siempre pero convierte poco; solo sirve si llega a muchísimos millones.
- **Plataforma y país del tráfico.** Peluche de Jesús en TikTok: [suyo] TikTok convierte poco y la web no estaba preparada para el país que mandaba las vistas. [supuesto] En TargetAlarm (cuenta US con audio y estética de EE. UU.) las vistas se reparten por el mundo y la segmentación es mala; el mismo despertador en Alemania, con audio-meme nativo alemán, dio unos 80.000–100.000 € a unos 2.000 €/M [suyo].
- **Producto útil sin efecto wow.** FaltLiebling (bolsa plegable en llavero): [medido] 11 reels, 28 mil vistas, 10 comentarios. [vídeo] Es justo lo que Sam dice que no hay que llevar a orgánico. Mismo patrón en LamellenWandel (paneles de listones): [medido, competidor lichtprivatt] 2,0 M de vistas y 0,1 comentarios por 1.000 pese al 60 % de descuento; [supuesto] compra pensada, no de impulso.
- **Plancha de pelo (HaarZauber):** [suyo] ≈15.000 € a ≈1.000 €/M, viraliza bastante y últimamente convierte muy mal; está probando precios. [medido] En diciembre, 0,4 comentarios por 1.000 vistas en HaarZauber (referencia de Sam: 1). Causa sin confirmar: segmentación, CTA «Haar» o precio.
- **Peluche del Grinch que respira (DE):** [suyo] 8.800 € con 6 % de conversión pero sin llegar a ser masivo: mucha intención, poco alcance. El mismo producto cambia de resultado con el nicho (Grinch en DE convierte, Jesús en TikTok viraliza y no vende).
- **Producto o cuenta sin tracción.** ReifenGlanz propia (siilvenaa): [medido] 26 reels, 52 mil vistas, el mejor 8,2 mil, mientras el competidor wheelray_ hizo 6,2 M y un reel de 2,8 M. [supuesto] cuenta poco caliente o reels distintos a los que le funcionan al competidor. Seis cuentas de prueba (blitzkumpel uñas, glacemalice helado Francia, boucle_malice rizos Francia, reisekuscheln, wichtelwitz pantalón navideño para calvos, zehenwonne zapatillas térmicas) quedaron por debajo de 25 mil vistas en total [medido]; sin ventas leídas no se sabe si falló el producto o la cuenta.
- **Competidores que no demuestran nada.** BeifahrerBär (brewbear.us): [medido] 114 mil vistas, 0,3 por 1.000; [supuesto] riesgo alto, no hay prueba de que el producto se haga viral. FrostNacht (pijama de Frozen que brilla): 11,3 M de vistas y 0,3 por 1.000, muy viral y poca demanda [medido].
- **Estacionalidad.** EisWerk, «Destape» navideño: [medido, productos.md] vende cuando la Navidad está cerca (mediados de noviembre sí, principios de octubre no). MuffelGrün: [supuesto] la ventana es solo diciembre.
- **Dato que falta para saber por qué no vende.** [medido, productos.md/metodo.md] Ningún reel está enlazado a sus pedidos (sin `utm_content`); EisWerk no tiene vistas leídas en septiembre y octubre ni HaarZauber de julio a octubre. Una cuenta pequeña no demuestra que el producto sea malo.
- **Mercado sin cubrir.** [medido, productos.md, copia de Finanzas hasta el 21/11] El 14 % de los pedidos de EisWerk es de AT y CH y no hay ningún vídeo pensado para ellos.

---

## 2. Producto o variante equivocados (la causa de rechazo más repetida)

Es el fallo que más se repite en todas las épocas: el producto o la caja de la referencia sobrevive en la imagen o el clip, o la variante elegida no es la que sale.

### 2.1 Casos con cifra o vídeo concreto
- **Lotes del 04 y 05/12 (revisor automático) [app, resultado-lotes-0412-0512.md]:** de 37 vídeos montados, 24 «no cumplen»; unos 13 por producto, caja o variante equivocados:
  - EisWerk 61: asa lateral turquesa «como una taza de café» y caja de cartón marrón lisa en lugar del embalaje blanco y turquesa EisWerk.
  - EisWerk 64: recipiente con borde verde menta/turquesa. EisWerk 65: caja abierta rosa pero recipiente turquesa/menta que sale de ella.
  - HaarZauber 49: el cepillo de la toma 4 sale completamente oscuro, sin el mango blanco de la variante elegida. HaarZauber 51: la variante no es la del plan (el plan decía «Fotos de siempre», imagen 3, mango…).
  - PlusterMaler 9: caja pastel con arcoíris parecida a la caja «Puffy…» (competidor) y rotuladores enormes, más largos que la caja. PlusterMaler 13: la caja del fondo no es el embalaje PlusterMaler. PlusterMaler 14: el agujero quemado deja ver un logo «Puffy…» en vez del logo de nubes de PlusterMaler y salen unos 24 rotuladores de color. PlusterMaler 15: caja pastel con logo «Puffy Pens» de las fotos de la referencia.
  - ReifenGlanz 23 y 28: caja alta y estrecha, no la del producto (ReifenGlanz 28: negra o azul muy oscura sin marco turquesa ni logo). ReifenGlanz 26: la llanta no se ilumina en rojo en la segunda demostración.
- **Pink lid en un frame menta (EisMeister, 31/08) [app, lección]:** el prompt heredó «pink lid» de otra cuenta sobre un frame con el producto menta. Causa: adaptar cambiando frases sin cotejar el color contra lo que se ve en el frame.
- **Producto de EisWerk pintado de menta para EisMeister (31/08) [app]:** lo cazó Emmanuel, no el sistema. Regla: cada cuenta usa SU asset de producto, nunca el de otra recoloreado.
- **FalterPfote, lote del 23/11 [suyo, memoria replicar-con-mi-producto]:** una imagen salió con el producto de la referencia en vez del suyo (las alas son de mariposa; la referencia llevaba alas de dragón). Replicar es siempre con su producto.
- **FalterPfote V14 y V12 (lote 81, 20/11) [app, memory-context]:** Motion Transfer heredó la geometría vertical grande de la heladera de la fuente; tras la segunda corrección aparecieron alas luminosas flotantes al abrir la caja (~7–8,5 s). La referencia de producto de FalterPfote incluye el collar y las alas luminosas y el modelo las leyó como parte física del objeto. V12r2 conservaba corazones en dos planos pese a adjuntar el patrón mariposa.
- **KuschelGrinch lote 47 (21/09) y reintento [app, lecciones]:** Genjutsu dejó mano, tela y cara oscuras y deformó el peluche; el reintento mejoró la claridad pero conservó cabeza cuadrada con orejas y rasgos de gato del original teñidos de verde, sin el hocico ancho ni la sonrisa del artículo. «Conservar verde y espiral no basta»: hay que cotejar hocico, ojos, proporciones y escala. El refuerzo textual no bastó.
- **Cepillo de HaarZauber (lotes 34, 39, 52 de Codex):**
  - Lote 39 posición 5: la imagen conservó la cabeza cilíndrica plateada brillante de la fuente en vez del cabezal oscuro, plano y alargado del artículo; el mango rosa sí.
  - Lote 52 V4 y V8: cabezal ancho/pala rosa en vez de peine negro estrecho dentado con mango rosa; V8 quedó «suspenso» tras dos correcciones. En la corrección r2, un revisor dio por corregidas la silueta y la proporción.
  - Lote 34 V6: cajas HaarZauber demasiado anchas y planas, escala heredada de las cajas de la fuente; diseño impreso no exacto.
- **Embalaje de competidor que sobrevive (EisWerk, lote 39 posición 2):** una columna estrecha al borde derecho conservaba letras y dibujos rosas del embalaje de la fuente («Snowlie»); microtexto de la caja deformado.
- **Lote 34 V5 y V6, EisWerk/HaarZauber:** pose y contacto iniciales alterados, caja ya retirada y brazos elevados, vigas naranjas conservadas pese al cambio pedido.
- **MuffelGrün (06/12) [suyo]:** Seedance 2.5 y Genjutsu bloqueaban siempre el gesto (dos dedos medios) y la figura grande (filtro nsfw / ip_detected); Wan 3.0 Prime pasó el filtro y Emmanuel aprobó el resultado. Solo para este producto.

### 2.2 Causas de fondo (por qué pasa)
- **Nombres que se parecen.** [app, lección 01/09] Tres nombres para dos cosas («caja», «producto», «mockup») hacían que se adjuntara la imagen del producto cuando solo se revelaban cajas, y el control no distinguía. Un control cuyos datos fallan y se calla no es un control: tres fichas tenían JSON inválido y el control estuvo mudo para EisWerk, GelatoVivo y EisMeister.
- **Adjuntar lo que no se ve, o no adjuntar lo que sí.** [app, lecciones 01/09 a 04/09]
  - Solo se adjunta como referencia lo que se va a ver en el resultado.
  - Una tercera imagen (el «artículo en mano») salió pegada dentro del vídeo («la tercera imagen no va nunca»); las válidas son el frame validado y el mockup del producto, y el mockup se manda siempre.
  - Se publicó una lección contraria («si el producto ya está en el frame no se adjunta») que resultó falsa y se retiró el 04/09: culpar al mockup era al revés. Once clips habían tenido el mismo fallo antes de medirlo.
  - Kling no admite imágenes de referencia: el producto va como elemento (`<<<id>>>`); sin él, el modelo inventó un despertador que no era el de la cuenta (ZielAlarm C2 clip 2, 03/09).
- **Elementos de otra cuenta al adaptar.** [app, 04/09] Los clips de militares de TargetAlarm C4 y ZielAlarm C5 salieron con el ensamble de EisWerk porque el prompt copiado de GelatoVivo traía su elemento.
- **Prompt copiado por nombre en vez del texto del clip.** [app, 04/09] Al adaptar C8 de GelatoVivo a EisWerk se cogió el prompt de la biblioteca «1,2,3» (dos empleados con carro) cuando el clip era tres chicas en un salón.
- **Adaptar es declarar la escena, no cambiar frases.** [app, 31/08 y 01/09] Un palet de cajas y dos empleados sobrevivieron en un dormitorio con una sola mujer; los militares hablaban con voz de mujer porque quedaba «women/she/her» nueve veces (04/09).
- **Mismo producto, no frames nuevos.** [app, 03/09] Adaptar entre cuentas que venden lo mismo (EisWerk=GelatoVivo, ZielAlarm=TargetAlarm) solo cambia el idioma: se gastaron seis frames innecesarios. Y al revés: las referencias de Emmanuel son por norma del mismo producto; no hay que preguntarle si lo mantiene.
- **La variante elegida en todo el vídeo.** [suyo, 26/11] Si elige la variante amarilla y la referencia es la máquina rosa, la amarilla sale en todas las tomas hasta el último fotograma. El motor lo exige con una frase fija en cada clip (`productEverywhere`). Caso de HaarZauber 49 y 51 y EisWerk 61/64/65 el 05/12 (arriba): sigue fallando.
- **Escala del artículo.** [suyo/app]
  - EisZwilling desembalaje C2 clip 2: el artículo salió demasiado pequeño; comparar con la mano, los vasos y el hueco de espuma, no solo el color o la silueta.
  - RentierGlanz: ≈10 cm de alto por 9 cm de ancho (estimación de Emmanuel); un reno de pared gigante es un fallo.
  - NikolausLicht es una lámpara colgante, no un juguete de mano.
  - Foto real del producto con una mano al lado como autoridad de tamaño; no inventar centímetros.
- **Logo y caja.** [suyo, 02/09] El packaging lleva el LOGO, grande y arriba, nunca la foto de catálogo del proveedor (foto de otro en su embalaje). El logo no es un icono de línea («muy simple») sino un emblema ilustrado con carácter, sin eslogan debajo. La caja es un diseño de packaging integrado, no una foto en un recuadro. Logo y caja van en 1:1; 9:16 es solo para los frames de vídeo.

---

## 3. Entorno sin sentido o copiado de la referencia (FalterPfote, HaarZauber, EisWerk, ReifenGlanz, KreuzKapuze)

Es «el defecto que más le molestaba» de Codex [suyo, CLAUDE.md].

- **Lote 6 (24/11), FalterPfote [suyo]:** un vídeo con súper y calle salió entero en el súper porque la referencia de entorno subida valía para todo. Origen de la regla «cada toma conserva su sitio»: una referencia de entorno solo vale para las tomas del mismo tipo de sitio.
- **HaarZauber 47, lote 10 (25/11) [suyo]:** la referencia era una oficina y salió un supermercado por una indicación de sitio («que sea en Lidl») que solo valía para las tomas de súper. Origen de «el entorno tiene que tener sentido»: cada toma conserva el TIPO de sitio porque es el ángulo que vende.
- **Cada toma conserva su sitio y su acción.** [suyo, 24/11] Si la toma es sacar algo de la nevera, la nevera se queda (puede cambiar el estilo y lo de dentro); nunca se pone el salón del resto del vídeo y se saca algo de la nada. Codex fallaba en esto.
- **La imagen que él elige o sube manda.** [suyo, 25/11, EisWerk vídeo 35, lote 10] Cuando sube su imagen de fondo, no se busca en Pinterest para ese entorno y en el resultado tiene que verse su fondo, con todo lo que contiene. Ese vídeo gastó 5 imágenes (2 rechazos suyos) y tardó 740 min [medido, auditoría]; fue además el vídeo donde las reglas de marcas de terceros inventadas le quitaron el Grinch de la pantalla y el peluche de su imagen (3 intentos perdidos, sección 5).
- **Tele apagada en el salón navideño.** [suyo, 26/11, EisWerk, vídeo 24 del lote 12] Con tele en un salón navideño, encendida con una película de Navidad reconocible (El Grinch o «Kevin – Allein zu Haus») y su luz en la habitación; nunca apagada. Si Higgsfield bloquea al personaje se repite ese intento con una escena navideña genérica.
- **La imagen copia el fondo de la referencia.** [medido, auditoría 04/12] Es el motivo automático de rechazo más repetido (10 de los 59 rechazos del sistema); «falso cambio del plan de la tarjeta» fue el segundo (9) y «sobrevive una cara de la referencia» el tercero (7).
  - ZielAlarm frame militar (08/09 [app]): entorno y persona demasiado parecidos a la referencia, realismo insuficiente; el verificador lo había detectado bien. Se pide rediseñar de forma visible 4–5 elementos del entorno y de la ropa conservando encuadre, acción y tipo de lugar.
  - Un frame de partida ya aprobado también se rediseña si sale de otro frame; si no, los vídeos salen clonados (02/09 [app]).
  - 06/12 [suyo, WAN_NEW_LOOK]: los vídeos con Wan salían demasiado parecidos a la cuenta de referencia; en todo vídeo nuevo, fondos y personas distintos, y de la referencia solo acciones, encuadre, cámara y ritmo.
- **Paleta de tienda «muerta».** [app, 01/09] Todas las tiendas salían con estanterías gris oscuro, cartón beige y carteles azul oscuro. Un supermercado real es de mil colores; hay que nombrar colores concretos y variados, no dos tonos neutros.
- **El banco de respaldo y el súper cualquiera.** [suyo, 24/11] El banco de imágenes aprobadas ponía un supermercado cualquiera donde él había pedido dm o Sephora; por eso las imágenes buscan en Pinterest según la escena y la tienda concreta, con sus filtros.
- **Tienda real y reconocible.** [suyo] Referencia especialmente aprobada (HoofHolly, 05/11 [app, memory-context]): tienda real y reconocible cuando la acción es comprar, señales del nicho desde el inicio, entorno claramente diferente pero coherente. Se descartan referencias de estudio, editoriales o de arquitectura profesional.
- **Localización al país.** [suyo, 24/11] Un rótulo decía «in den USA» en un vídeo para Alemania grabado en Berlín. Todo lo de otro país se adapta (Target → Lidl/Aldi/Action, $ → €, calles, matrículas, banderas). HaarZauber 48 y 52 del 04–05/12 (sección 10) todavía mencionan Target en el audio y enseñan una estrella de Mercedes-Benz.
- **Marcas de la referencia.** [suyo, 04/09, en Codex] «¿Quién te dijo que cambiaras la marca de ZARA? DEJA LA MARCA DE ZARA». Se conservan las marcas reales de la referencia salvo que él pida cambiarlas (ver 5.3).
- **Lote 63 (Codex):** Rossmann, Sephora y paño burdeos: no se exigen cambios de fondo contra la instrucción explícita de conservar la tienda y la escena.

---

## 4. Personas, caras y avatares (KlangVonDir, ReifenGlanz, HaarZauber, EisWerk, ZielAlarm)

- **Caras inventadas con IA.** [suyo, 27/11, «te lo he dicho 1000 veces»] No se generan personas desde cero con IA para las imágenes iniciales; las personas salen de referencias reales y, si faltan, él pone las fotos. Caso: KlangVonDir tarjetas 87–89 (se habían generado 2 imágenes por intento con count 2; ver sección 11).
- **País y edad de las caras (KlangVonDir 223).** [suyo, 04/12, «como 4 veces»] El nieto «hombre 2» salió con aspecto mediterráneo casi igual que el chico español de la referencia: el código aceptaba retratos sin etiqueta de país y soltaba el país en los niveles 2–3 de Pinterest. La etiqueta «alemán» de Pinterest solo dice de dónde sale la foto, no el aspecto. En productos para Alemania: personas reales alemanas, del mismo rango de edad y distintas de la referencia.
- **Público del producto (ReifenGlanz, 28/11).** [suyo] La referencia viral tenía gente atlética con ropa de ciclismo y se puso gente fuera de forma con ropa de casa: se pierde la conexión con el cliente. ReifenGlanz 22 (04–05/12) todavía sacó un cuarto hombre en primer plano en camiseta gris, sin casco ni maillot [app, revisor].
- **Genjutsu cambió la ropa de ciclismo (ReifenGlanz vídeo 5, lote 14).** [suyo] «Perfecto» tras regenerar solo el primer plano (0–4,7 s) y empalmarlo; el fallo fue solo ese plano.
- **Avatares que no se siguen (lote 39 de Codex).** Posición 1: la mujer de primer plano conservaba pelo oscuro y rasgos de la fuente en vez de la asignada (mujer 18); posición 7: pelo oscuro y cara más joven que el retrato maduro asignado (mujer 12); posición 4: personas con móvil en alto que contradicen la acción de aplaudir; lote 34 V4: bob rubio corto frente a un retrato de pelo largo. [app]
- **Cambiar una cara parecida (ZielAlarm 4, 02/09) [app].** «La persona es la mujer de la imagen 2 y solo ella» no basta si se parecen: el modelo devuelve la cara original. Funcionó al tercer intento empezando el prompt por la persona y describiendo uno a uno los rasgos que difieren (pelo, raya, cara, cejas, ojos, nariz, labios). Dos intentos seguidos fallaron.
- **Dos cuentas parecidas.** [app, 02/09] FlauschNest y HerzPfote (alemanas, productos para perros): nombre sin palabras compartidas y avatar claramente distinto o se leen como la misma marca.
- **Ropa del avatar.** [app, 01/09] Si el sujeto se sustituye por un avatar de Emmanuel se conserva la ropa del avatar; la regla de cambiar ropa solo vale cuando se mantiene el sujeto de la referencia.
- **Lo que sale en la misma toma.** HaarZauber 53 (05/12 [app]): la protagonista cambia de ropa entre tomas (top deportivo coral y pijama).
- **Cifras de personas [medido, auditoría 04/12].** 12 fallos «No se conoce el sexo/edad de <persona>» y 4 «No hay ningún avatar de <persona> en la biblioteca ni en Pinterest» en el reparto de personas; 17 preguntas «Falta una foto real para <persona>» al dueño; el lote 35 (ReifenGlanz) se paró con «Falta un avatar real distinto para cada persona»; 8 paradas «¿Qué avatar sale?».
- **Aviso de coste del reparto de personas.** [medido] La comprobación `avatar-visible-v1` hizo 5.089 llamadas (46 % de todas las llamadas a Claude); la biblioteca de avatares pasó de 19 a 104 entre el 22/11 y el 04/12 y cada combinación nueva de requisitos recorría toda la biblioteca (ver 9.2).

---

## 5. Rótulos, textos, marcas y traducción

### 5.1 Rótulos (HaarZauber, EisWerk, PlusterMaler, ReifenGlanz)
- **Resultado del 04–05/12 [app, revisor]:**
  - EisWerk 62: el rótulo principal de 0 a 7 s es el original de la referencia («Hab's meiner Freundin gekauft…»).
  - HaarZauber 51: rótulo «Tragbarer Lockenstab 2 in 1 Info im Profil», traducción literal del rizador 2 en 1 de la referencia (el producto de la referencia sobrevive en el texto).
  - HaarZauber 52: sale «Schnelles Aufheizen mit 3 Hitzestufen» que el desglose había eliminado expresamente.
  - HaarZauber 48: rótulo «…also mach ich Locken im Auto» que el desglose prohibía usar.
  - HaarZauber 49: el rótulo final «Kommentiere „HaarZauber“…» aparece ya en el segundo 9,0 sobre la toma 2.
  - HaarZauber 55: el cartel Sephora dice «Geschenkiden» en lugar de «Geschenkideen» (alemán mal escrito).
  - HaarZauber 47: cartel rojo de la pared deformado («Casurf…»).
  - PlusterMaler 16: todo el vídeo lleva «Action X Kleinkind-Mamas» y no el texto aprobado en el plan.
  - ReifenGlanz 22: debajo del rótulo de edición sigue grabado el texto original. ReifenGlanz 26: texto blanco y fino sin contorno ni caja, sin el estilo pop con alto contraste. ReifenGlanz 28: falta el emoji pedido y el texto inicial no es el pedido.
- **Rótulos por fase y escala.** [app] Los cambios de rótulo son una ficha por plano; un cambio de montaje regenera clip solo si hace falta (ver docs `cambio-montaje-*`).
- **Sin overlays ni parches opacos.** [suyo, 30/10, WichtelWitz] No copiar captions, subtítulos o emojis de la fuente en frames ni clips; no ocultar letras incrustadas con paneles negros ni aprobar un final por esa cobertura. Un prompt negativo no demuestra cumplimiento: se revisa la imagen y el vídeo. Genjutsu Nailuna lote 29 vídeo 4 [app]: sin frame inicial limpio el resultado conservó textos residuales.
- **Captions no son overlays de generación.** [app, 05/09] En el editor sí se reconstruyen captions cuando él lo pide; la regla de «sin overlays» es de generación.

### 5.2 Traducción y texto de edición (EisWerk, ZielAlarm, TargetAlarm; Codex, sept 2026)
- **Cómo debe quedar.** [suyo, 13/09] Texto lo más parecido a como lo escribiría un nativo y de significado fiel a la referencia. Ejemplo que aprobó, EisWerk C22: «Cozy Christmas nights are better with this» → «Gemütliche Weihnachtsabende sind damit schöner». Sin añadir beneficios, urgencia, promesas ni tono comercial («tono comercial» fue una suposición mía, no suya).
- **Fallos.**
  - Apple Translation: tradujo mal el hook coloquial («Target» pasó a «Ziel») y detectó indonesio al recibir la mezcla de etiquetas de caja; el aviso de idiomas no instalados era falso.
  - Un OCR leyó 21 bloques con marcas DIALTONE de las cajas como captions, o un «3» sobre un emoji como parte del hook; los emojis siguen sin reconocerse bien.
  - En la CTA se copió literalmente «ICE CREAM» en el comentario; la keyword es la de la cuenta («Eiswerk»).
  - [suyo] La CTA se adapta a la duración y a los cortes del resultado; no hay mínimo de 2 s (propuse regenerar tres vídeos por esa diferencia: error).
  - Música demasiado baja sin habla y última línea de texto más ancha que la primera (EisWerk C20–C22, 13/09).
  - Doblaje: Genjutsu escribiendo «German» en el prompt no dobla (RufZeit 015 conservó texto inglés visible y ASR en inglés); un job `completed` del proveedor no prueba que cumple.
- **Nombres de marca.** [suyo, 08/09] Deben seguir en alemán aunque la referencia sea extranjera (MerryHats era inspiración de estilo, no permiso para un nombre inglés); NoelGlow, SantaLumi y MerryLumi descartados; WeihnachtsSchein rechazado por largo; decisión final NikolausLicht. Traducir cada opción al español en el mismo mensaje porque no sabe alemán.

### 5.3 Marcas de terceros: la regla inventada que estropeó un lote
- [suyo, 24–25/11] Su queja por un rótulo con Harry Potter se convirtió, sin preguntarle, en «nunca nombrar marcas, personajes ni licencias». Efecto en el lote 10: rótulos «RENNT zu EisWerk» (en lugar de Aldi/Lidl), pantallas y peluches neutralizados, y 3 intentos perdidos en el vídeo 35. Reacción: «JAMÁS PEDÍ ESA…». Resultado: en marketing orgánico se nombran y muestran tiendas, marcas, películas y personajes; solo se cambia el producto de la referencia por el suyo. Si Higgsfield bloquea un intento concreto se reescribe ese intento sin convertirlo en regla.
- [app, 01/09 en Codex] Mismo patrón antes: se cambió una botella de Coca-Cola por un vaso de café sin marca por iniciativa del sistema; no se pidió.

---

## 6. Cortes, tiempos y acciones (PlusterMaler, HaarZauber, ReifenGlanz, KreuzKapuze, RentierGlanz, ZielAlarm, EisWerk)

- **Cortes que no caen donde manda el plan [app, resultado 04–05/12]:** HaarZauber 53 (a 1,0 s ya se ve la toma 2), PlusterMaler 12 (planes a 4,2/11,2/12,85 s; en 4,0 s ya se ve el secador), PlusterMaler 13 (9,0 s con la niña aún pintando), PlusterMaler 15 (los cachorros ya en pantalla), ReifenGlanz 27 (en el segundo 6 ya se ve la rueda y el último rótulo es el de 18 s, así que el vídeo dura menos de lo previsto), EisWerk 64 (la nevera sigue a los 3 s cuando debía cortar; falta un paso obligatorio).
- **Revelar demasiado pronto.** HaarZauber 54: mano y cepillo en el fotograma 0, caja con la solapa abierta a 4 y 5 s. PlusterMaler 11: el relieve aparece ya en el primer fotograma del plano del secador; el copo no se hincha con un secador sino con una boquilla blanca. ReifenGlanz 23: no se ve abrir la caja (a los 4 s sigue cerrada y a los 5 ya está en la rueda). [app] Lección de Codex: el frame de un clip de reveal es el instante anterior, caja cerrada y producto tapado (31/08); un frame que sale de un vídeo tiene que tener sentido con lo que pasa en la escena del vídeo (el frame de FlauschNest tenía la tela colgada delante de una pared, y en el vídeo tapaba los buzos).
- **Lote 17, vídeos 13 y 14 [suyo, 29/11].** «Tu nota manda en todas las fases» se dio por cierto cuando solo se añadía texto a los prompts: el vídeo se replicó entero, se gastó de más y no se cumplió nada de su tarjeta; perdió 12 horas y dinero. Regla: lo que se pueda calcular de forma exacta (planos, segundos, «los N últimos clips») se calcula con los cortes, sin interpretar.
- **KreuzKapuze vídeo 16 (28/11) [suyo].** Escribió «replica solo hasta que saca el buzo de la caja; del cuerpo usa solo los dos últimos clips». El fallo era que sus indicaciones no llegaban a todas las fases (el montaje no leía la adaptación) y que un LLM añadía o quitaba planos. Resultado aprobado: el clip replicado cortado en ese plano (7,6 s) y exactamente los dos últimos planos del cuerpo.
- **Acciones perdidas antes de generar (RentierGlanz C1, 08/09) [app].** El caption de Memories omitía soltar el vaso de café; el vídeo conservó el café. Hay que listar por toma sujeto, acción, objeto y resultado y comprobar el inicio original y los cambios de estado; un resumen de Memories no basta. Un análisis completo de Memories también puede ser incorrecto (pelado de adhesivo descrito como batería, cortes desplazados, dirección de barrido invertida).
- **Acciones añadidas que nadie pidió.** [suyo, 02/09] «Mujer viendo el embalaje con felicidad» no es «levanta la vista a cámara»; una mirada a cámara convierte un momento en un anuncio. [app, 09–10/09] Otras acciones o formas inventadas: NikolausLicht descrita como juguete de mano (es una lámpara colgante) y, en EisZwilling, el motor y la tapa forzados encima del helado en la degustación, el mando superior convertido en boca de llenado y la máquina montada metida en la nevera.
- **Zoom no pedido (ZielAlarm C17 clip 1, 11/09) [app].** El MP4 ya empezaba cerrado y desapareció el público; el prompt decía «no zooms» pero omitía describir al público y añadía «no extra people». Se revisaban frames, no se comparaba cada vídeo contra el encuadre aprobado.
- **Un corte detectado no es un clip.** [app, 02/09] ffmpeg mide cambio de píxeles: un giro rápido de móvil se leyó como corte y se dio por clip 2; lo tuvo que corregir Emmanuel.
- **Mínimos de duración.** [app, 04/09] Seedance exige 4 s y Kling 3 s; el clip 1 de FlauschNest C5 se perdió entero por pedir 3 s.
- **Cuenta y destape (Nailuna lote 68 V8, 23/09) [suyo].** Se escribió un destape genérico y se omitió el «1, 2, 3» que Emmanuel exigió conservar. Un ASR escaso no demuestra que no hay cuenta.
- **ZielAlarm V6.** Pidió una interacción concreta (hombre riendo, mirada breve a mujer enfadada, mirada de vuelta a cajas y solo entonces paneo rápido); no vale sustituirla por un señalamiento sostenido con paneo lento.
- **Relleno de cola (lote 63 V8) [app].** El derivado con `tpad` duplicó el fotograma vecino de otra escena (bolsa de Sephora frente a interior del coche) por un redondeo de duración; se rechazó y se pidió regenerarlo con el intervalo exacto en fotogramas.
- **«Regenerar solo el plano».** [suyo] Corregir un clip no es regenerar el concepto: el 04/09 se regeneraron tres clips cuando solo uno estaba mal (dos vídeos pagados para nada). Aprobado ReifenGlanz 5 con «PERFECTO» (28/11).
- **Preguntar no es encargar.** [app/suyo, 04/09] Una pregunta suya («¿por qué el frame del clip 3 sigue siendo el incorrecto?») se tomó como orden y costó un vídeo.

---

## 7. Realismo: «parece hecho con IA» y calidad de imagen

- **Orgánico, no publicidad.** [suyo, 02/09] Un acabado profesional delata el anuncio y el espectador lo salta; la meta es una foto que tomaría alguien con su iPhone. Bokeh cremoso, piel lisa, luz de estudio o composición de catálogo es error aunque sea bonito.
- **Nombrar el realismo no basta.** [app, 01/09] El frame del café salió con piel lisa, luz uniforme y todo centrado; hay que describir lo que tiene una foto real (poros, rojeces, pelos sueltos, luz dominante con caída, objetos desalineados).
- **Realismo orgánico es plano, no roto.** [app, 02/09] Añadir ruido, luz dura, negros aplastados o motion blur produce una foto mala, no real; lo real es luz frontal plana, contraste bajo, negros levantados, todo enfocado, imagen limpia, encuadre a altura natural. Los defectos «técnicos» se convertían en una foto peor.
- **No juzgar a ojo ni retocar.** [app, 02/09] Una firma tonal medida («abierta»: negros levantados, no negro puro) no se corrige con post-proceso: se igualó la firma de color con un script, los números cuadraban y Emmanuel la rechazó al instante porque salió AMARILLA (+34 de temperatura frente a +14 del crudo). Se aprueba el crudo del modelo; si una medida se desvía, se cambia el prompt y se regenera.
- **Prosa, no bloques en mayúsculas.** [app, 02/09] Prompts de 10.000 caracteres con bloques en mayúsculas y un NEGATIVE de 20 líneas trabajaban en contra; el párrafo narrativo de 4.000–5.000 caracteres funcionó mejor y los negativos se escriben en positivo (describir la luz fea real). [vídeo/doc oficial citado por la lección] El JSON como prompt es placebo.
- **Referencias de IA.** [app, 02/09] Una referencia de realismo generada por IA arrastra su look artificial; tiene que ser foto real. Si la única disponible es de IA se dice antes de gastar, no se culpa al prompt.
- **Piel y luz verificadas.** [suyo, 09/09] El POV de EisZwilling se rechazó por piel plástica y luz poco creíble aunque el verificador lo había aprobado; la aprobación de producto o encuadre no es aprobación de piel y luz. Se comprueba a tamaño completo y a tamaño de móvil, y no se «arregla» el crudo con filtros ni afilado.
- **Retratos que no tocan.** [suyo, 09/09] Cuarto intento del helado: se había reutilizado la imagen anterior fallida y añadido dos retratos sin función en un POV; una mujer que graba en POV queda representada por sus manos; la nueva referencia explícita de Emmanuel sustituye todas las bases rechazadas.
- **Luz de Genjutsu.** [app, 21/09] Cambiar decoración o temperatura de luz no autoriza bajar la luminosidad: KuschelGrinch salió oscuro.
- **El frame ideal.** [suyo, 02/09] La receta aprobada es el listón (frame ideal de referencia) con prosa narrativa, todo enfocado y el cuadro descuidado cuantificado.

---

## 8. Motores, filtros y proveedores (Higgsfield, Seedance, Genjutsu, Kling, Wan, Topaz, Creatomate)

- **Bloqueos por filtro [medido, auditoría 04/12].** Imágenes: 352 en lotes, 15 fallidas, 13 bloqueadas por el filtro de contenido o de marcas (4 en el lote 41). Clips: 235 en lotes, 18 fallidos, 14 bloqueados por el filtro (6 en el lote 3, 4 en el 21), 4 «no ha podido generar». Topaz: 216 enviados, ninguno fallido.
- **Gesto bloqueado.** MuffelGrün con Seedance y Genjutsu (06/12): véase 2.1; solucionado con Wan 3.0 Prime solo para este producto [suyo].
- **Genjutsu (Object Swap/Motion Transfer) y el idioma.** [app, 10–12/09] Conservó inglés, ropa y gran parte del fondo en RufZeit; los cuatro jobs de la tanda del 12/09 tenían `generate_audio:false` y el modelo `hf_mult_replace_object` solo expone la resolución, sin doblaje. No prometer traducción por escribir «German» en el prompt.
- **Genjutsu sin salida (lote 54, 22/09).** [app] Dos Object Swap quedaron en `failed` sin URL y no se reintentaron pese a la autorización; faltaba conectar la recuperación al motor.
- **Frame de apertura.** [app, 29/09] Sin frame inicial limpio Genjutsu conservó textos de la fuente (Nailuna lote 29 V4). Una regla general («no generar frames por rutina») se aplicó contra una orden específica.
- **Seedance con caras.** [app, 11/09] Cualquier rostro visible pasa a 720p nativo sin upscale; Seedance largo con referencia contextual puede forzar un comienzo no deseado (start_image automática).
- **Kling.** Solo `start_image`/`end_image`; el producto va como elemento (ver 2.2). [app] Tres clips Kling fallaron en silencio porque se pasaban referencias de imagen.
- **Topaz.** [medido, auditoría] Hasta el 02/12 tardaba 1,3–1,9 min de mediana; el 04/12, 14 de 21 pasaron de 10 min (mediana 16,9, máximo 41,5). Causa no determinable con los datos de la app (la petición fue idéntica); lo puso Higgsfield ese día. Agravante propio: el vídeo 233 (5 tomas) hizo sus 5 Topaz en serie, 13+31+30+27+34 min.
- **Creatomate (Codex, sept 2026).** [app] Un 403 con `error code 1010` de Cloudflare se convirtió sin comprobar en «La clave no tiene acceso a este proyecto»; con un User-Agent descriptivo el mismo GET pasó a 401. La tipografía se eligió por parecido visual (Arial), no desde un nombre confirmado de CapCut (la ficha de CapCut Classic declara TikTok Display Medium); `emoji_style` por defecto es facebook, hay que fijar `apple`; Classic de CapCut tamaño 15 no es 15 px de Creatomate.
- **Doblaje de Higgsfield.** [suyo, 27/11, KreuzKapuze vídeo 83] El doblaje de Higgsfield se repetía en cada comprobación fallida: 3 doblajes y 198 créditos por 21 s. Desde entonces el doblaje del diálogo va por ElevenLabs y `submitDubbing` de Higgsfield está bloqueado. [medido, auditoría] Los 158 registros de la tabla `dubs` (1.419 créditos en hechos y 1.197 en fallidos hasta el 01/12) no se pudieron separar entre Higgsfield y ElevenLabs.
- **Gasto en la API por un Mac sin sesión.** [suyo, 01/12] `macFallback: apagado` pasó desapercibido: 294 llamadas (8,94 $) por la API desde el 24/11; su respuesta: «nunca en la puta vida dejes pasar estas cosas». [medido, auditoría 04/12] 74 avisos «Claude Code no tiene sesión» y 367 «Codex no tiene sesión» en el registro del agente.
- **Un enlace temporal que se rompe (colaboradores).** [app, 30/09] El túnel trycloudflare de Sebastián dejó de resolver; el publicador devolvía el enlace antiguo porque solo miraba PID. Un enlace temporal no es un dominio.

---

## Fuentes no leídas o parciales (ver también 2/2)
- docs/resultado-lotes-0412-0512.md: las columnas «Lo principal» vienen truncadas con «…»; no se pudo leer el segundo hallazgo completo de cada vídeo. Las causas de la sección 10 son un recuento de lo visible.
- "/Volumes/T7/AUTOMATIZACION SEGA/AnalisisLote{34,39,52,57,63}": son sobre todo json de preflight, recibos y revisiones; leí los resúmenes de las revisiones visuales y las peticiones humanas (lote 34 V2–V8, lote 39, lote 52 r2–r4, lote 57 y 63). No se leyeron los json de 100–440 KB (preflight-eiswerk-gelatovivo, clip-source-review, edit-text-analysis, manual-body-*), ni las decisiones línea a línea de lote 57; los veredictos finales del lote 57 y 63 sobre vídeos no están en lo leído.
- No se encontró un resultado de ventas por vídeo o lote; la parte de «productos» depende de lo que ya contienen `productos.md` y `diario.md`.
- Las lecciones antiguas de Codex (ago–oct 2026) usan cuentas (EisMeister, EisZwilling, GelatoVivo, FlauschNest, RentierGlanz, NikolausLicht, KuschelGrinch, Nailuna, RufZeit, WärmeNest) que no están en la lista de productos de hoy; se citan como caso real de causas, no como estado actual.
