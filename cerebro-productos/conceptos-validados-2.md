# Conceptos validados con datos (2/2)

Fuentes: /Volumes/T7/PRINCIPAL-APP/reglas/biblioteca-conceptos.json (explorado con python3: 704 versiones, 399 de registro, 40 maestras, 1.206 fuentes, 27 omisiones) · /Volumes/T7/PRINCIPAL-APP/reglas/adaptacion-de-conceptos.md · /Volumes/T7/PRINCIPAL-APP/docs/reglas-origen/raiz/CONCEPTOS.md · /Volumes/T7/PRINCIPAL-APP/docs/reglas-origen/raiz/ADAPTACIONES_PROMPT.md · /Volumes/T7/PRINCIPAL-APP/docs/reglas-origen/raiz/AGENTS.md (solo líneas de ganchos y cuerpos) · /Volumes/T7/PRINCIPAL-APP/docs/reglas-origen/memory-context/conceptos-video-terminado.md · /Volumes/T7/PRINCIPAL-APP/docs/reglas-origen/skills-codex/adaptacion-de-conceptos/ (SKILL.md, references/ejemplos-reales.md, references/idea-a-prompt.md) · /Volumes/T7/PRINCIPAL-APP/docs/reglas-origen/skills-codex/generacion-de-videos-por-idea/ (SKILL.md, references/archivo.md) · /Volumes/T7/PRINCIPAL-APP/docs/investigaciones/adaptacion-original.md · /Volumes/T7/PRINCIPAL-APP/docs/biblioteca-conceptos.md, ejemplos-aprobados.md, adaptacion-entre-cuentas.md, adaptacion-entre-cuentas-resultado.md (apoyo) · "/Volumes/T7/AUTOMATIZACION SEGA/ConceptosVisuales-20261110/" (behavior-review.md, verification.json, prompts-aprobados.json) · "/Volumes/T7/AUTOMATIZACION SEGA/AdaptacionConceptoApp-20261109/" (install-plan.json, deployment-receipt.json, borrador-activacion.json) · memoria del dueño (replicar-con-mi-producto, valores-por-defecto-lotes, muffelgruen-wan-prime, regenerar-solo-el-plano, ordenes-tal-cual, personas-reales-no-ia, una-imagen-por-intento) · cerebro-productos/arquetipos.md, productos.md, metodo.md, diario.md (para no repetirlos: aquí se remite a ellos).

Cómo leer este documento: es un catálogo de conceptos de vídeo (la «mecánica» que se repite entre productos) con lo que sabemos de cada uno. Complementa `arquetipos.md` (la razón de negocio por la que funciona un producto) y `productos.md` (cifras por producto): aquí se habla del **formato del vídeo**, no del producto. Marcas: [medido] cifra real con su origen · [suyo] lo dijo o decidió Emmanuel · [vídeo] lo dice un curso o vídeo · [app] cómo lo hace hoy la app o lo hacía Codex · [supuesto] deducción sin prueba. Este archivo continúa `conceptos-validados-1.md` (secciones 1–9: qué significa «validado», estructura, inventario por cuenta y familias 1,2,3 / café y giro / pareja / reacción hablada / tienda / desembalaje).

## 10. Familia receta / «Proceso»: helado casero en la máquina rosa (EisWerk, EisZwilling, GelatoVivo, EisMeister, y la adaptación a WinterTasse)

- **En qué consiste:** secuencia de receta hablada o ASMR en 10–12 s con cortes duros: sacar el helado del congelador, leche, toppings (caramelo, galletas Oreo, M&M, chocolate, menta), montar y activar, probar. Variantes: caramelo, galletas, M&M; receta M&M en cocina (C3, «validado ✅» documental), receta galleta POV (C8), receta M&M en pareja con dos cucharas (C16, «perfecto» [suyo]), «Oreo y caramelo — método B, Memories completo» (C19, 12 s), navideñas de trocitos rosas y nueces (C21, C22), receta con niño (GelatoVivo C9, EisWerk «APP49 EISWERK CHOCOLATE NINO 9S»).
- **Por qué funciona:** [medido] «Los Proceso con receta» son lo que vende en EisWerk, sobre todo en verano (`productos.md`: mejor reel 896 mil, «Proceso» de verano). [suyo] Efecto wow: helado en minutos en casa, regalo y plan en familia o pareja.
- **Datos:** [medido] «RECETA 1 CARAMELO» 3 versiones; «RECETA 2 GALLETAS» 5; «RECETA 3 MMS» 4; todas `specialized`: el prompt dice «exclusivamente para la función de heladera acreditada». [medido] EisWerk concepto 1 llegó a tener «recetas con variaciones» (caramelo, galletas, M&M) con un solo frame y solo cambia el topping.
- **Fallos reales (enseñan):** EisZwilling C5 clip 2 «omite la toma inicial del postre»; C6 clip 3 «introduce el topping por el mando superior y muestra la máquina montada en la nevera»; C8 «la receta vierte toppings sobre el motor»; C7 receta retenida porque «no extrae los recipientes desde la nevera». Son fallos de **función**, no de estética.
- **Cómo se adapta:** a otro producto de helado (EisZwilling) el prompt se reescribe con la regla de producto: dos cubetas con asa, tapa común, motor horizontal, selector superior, dos cucharas (`adaptacion-original.md` §6.3). A un producto no heladero (WinterTasse) solo viaja el ritual (POV de capricho en momento acogedor), no la receta (ver §14). [supuesto] Para otros productos de cocina solo es válido si la acción es físicamente equivalente.

## 11. Concepto del teléfono retro «Zeig das niemals einem 80er-Kind» (RufZeit)

- **En qué consiste:** sorpresa en MediaMarkt/tienda de electrónica → coger la caja del expositor → desembalar el auricular rojo → conectarlo al móvil con cable en espiral → llamada (hablada) en el sofá. Variantes: pareja con carrito, dos amigas, madre e hija en Lidl que llama a Steffi, almacén con dos mujeres, pago en caja, bandeja con conteo, reveal «Drei, zwei, eins».
- **Por qué funciona:** [supuesto] nostalgia («80er-Kind») + objeto nunca visto como accesorio de móvil. No hay cifras de reels de RufZeit en la app (`productos.md`, «sin cifras de redes»).
- **Estado:** [medido] C12 y C13 (vídeos 6 y 7 del lote 120) en Seedance 11 s, «recortes puntuales aceptados por Emmanuel para esta primera prueba». C7, C8 y C9 retenidos o no entregados: frase adicional en el audio, año distinto del pedido, segunda interlocutora demasiado parecida a la primera. C4 y C5: Memories transcribe 1958 en lugar de 1985 y 1978 en lugar de 1987, «no se puede distinguir error de reconocimiento de error de generación». La prueba Genjutsu de C4 fracasó (mantuvo el inglés «Three, two, one» y «Dave, I'm watching the game on a phone from 1985»; la reconstrucción con Seedance fue la buena).
- **Lectura:** [supuesto] cuando el audio hablado incluye cifras (años), hay que validar la transcripción real; Seedance puede cambiar el número.

## 12. Conceptos de mascota: «día entero con el perro en el bolsillo» (FlauschNest), peluche con latido (HerzPfote), atuendos (WeihnachtsPfote)

- **FlauschNest** (buzo con gran bolsillo diagonal para perros pequeños): «DEL PERCHERO A CASA CON EL PERRO» (una mano saca el buzo del perchero y lo gira para enseñar el bolsillo; luego, en casa, una mujer sube al perro y lo mete en el bolsillo; paseo por la calle, espejo) y «DIA ENTERO CON EL PERRO EN EL BOLSILLO» (escenas de 2–2,5 s: casa, cafetería, tren, cocina, escritorio de noche; sonido ASMR sin música). Duración 9–14 s. Cinco conceptos entre 3 y 11 s. [medido] Fue un método híbrido: clip 1 aparte (gancho de tienda) y del clip 2 al final de una vez. [supuesto] La estructura «mismo personaje a lo largo del día en varios sitios» sirve para cualquier producto de uso diario portátil con mascota o niño.
- **HerzPfote** (peluche de perezoso con corazón rojo que simula el latido): «DESENVOLVER + CORAZÓN + PERRO DUERME» (11 s, ASMR): abrir el sobre, sacar el peluche, meter el corazón en el bolsillo de la espalda, el perro se acerca, huele, se acomoda a dormir. Sin conceptos entregados en CONCEPTOS.md. [suyo] En `arquetipos.md`, peluche que respira: el personaje decide el resultado (Grinch en DE 6 %, Jesús en TikTok 12 M y 400 €).
- **WeihnachtsPfote** (atuendo navideño para perros y gatos): 5 conceptos, dos Genjutsu con cachorro y habitación elegidos y tres ganchos Seedance (cuenta, 2, pareja).
- **Por qué funciona:** [supuesto] la reacción del animal prueba el beneficio (idea de `archivo.md`: «en mascotas, la reacción del animal prueba el beneficio; el papel del humano es iniciar la acción»; ejemplos de Goldpfötchen y FlitzPfote).
- **Cómo se adapta:** cada escena lleva una sola acción física clara, el mismo avatar y la misma mascota en todas las escenas; el producto debe verse siempre exactamente igual.

## 13. Réplicas con Motion Transfer / Genjutsu, Object Swap y Wan (NailUna, WärmeNest, ZweigGlanz, RentierGlanz, KuschelGrinch, PistenGrins, BrauForm, GlasLiebe, KaffeeBild, NikolausLicht, MuffelGrün, ReifenGlanz, KreuzKapuze)

- **Qué es:** [app] réplica del reel de otra cuenta con el producto de Emmanuel: el vídeo fuente entero dirige el movimiento y se cambian avatar, ropa, fondos, embalajes y artículo. [medido] Es la forma de 72 de los 411 clips registrados (Genjutsu, media 13,3 s, hasta 18 s), concentrados en NailUna (≈22 de 34 conceptos), WärmeNest, ZweigGlanz y KuschelGrinch. [suyo] Por defecto: diálogo traducido al idioma del país y réplica con Genjutsu Motion Transfer (`valores-por-defecto-lotes`); «replicar = con mi producto» (`replicar-con-mi-producto`).
- **Cuándo funciona:** [app] cuando la acción original sigue siendo válida con el nuevo producto (Motion Transfer conserva la secuencia). Cuando hay que reconstruir el funcionamiento, se usa generación dirigida con Seedance (regla R9 de la skill).
- **Fallos reales documentados [medido]:**
  - NikolausLicht C6 (Genjutsu, prototipo que cae): «conserva overlays ingleses, cambia también el prototipo y deja otros modelos de lámpara en algunas tomas». No escalado.
  - RufZeit C4 (Genjutsu): idioma sin traducir, caja y overlay cambiados pero avatar, ropa y fondos a medias.
  - RentierGlanz C4 (Genjutsu con Hombre 2): en procesamiento; cambio de artículo con escala.
  - [suyo] MuffelGrün: Seedance 2.5 y Genjutsu bloqueaban siempre el gesto (dos dedos medios) y la figura grande (`nsfw` / `ip_detected`). **Wan 3.0 Prime** pasó el filtro: réplica 1 a 1 con el vídeo entero + imagen aprobada + caras reales + 2 fotos del producto (máximo 10 imágenes), 720p, audio propio; aprobada el 06/12/2026 («de este producto haré los vídeos de esta manera»). Solo para MuffelGrün; no generalizado.
  - [suyo] En Wan nuevo, fondos y personas **siempre distintos** a la referencia (06/12/2026, tarde), porque salían demasiado parecidos a la cuenta de origen.
- **Corrección parcial aprobada [suyo]:** ReifenGlanz 5: solo el primer plano estaba mal (Genjutsu cambió la ropa de ciclismo por ropa de casa); se recortó la referencia a ese plano (0–4,7 s), se regeneró solo ese tramo, se empalmó con el resto y se volvió a montar. «PERFECTO». KreuzKapuze 16: «replica solo hasta que saca el buzo de la caja; del cuerpo usa solo los dos últimos clips» se cumplió tal cual con los cortes calculados, sin interpretar.
- **Cómo se adapta:** Genjutsu conserva el producto del vídeo salvo referencia exacta; avatar propio, ropa y fondos cambian; si la persona o el fondo del original vuelven a aparecer, es fallo. [suyo] Nunca caras inventadas con IA; las personas salen de fotos reales (`personas-reales-no-ia`).

## 14. Casos de adaptación de un concepto a otro producto, con su evidencia (HaarZauber, WinterTasse, EisZwilling, concepto de cortina)

Casos de razonamiento y producción, no de ventas (los dice la propia skill). Se presenta qué se conservó, qué cambió y qué se observó.

### 14.1 Almohada de viaje → HaarZauber (contraste simultáneo)
- [suyo] Entrada del 09/11/2026: en un tren, quien tiene la almohada está cómodo delante y otra persona incómoda sin ella detrás. Pide trasladar la lógica al cepillo HaarZauber.
- **Concepto:** misma situación, dos personas, dos soluciones; el contraste hace visible la ventaja sin explicación.
- **Conservado:** viaje en tren, composición delante/detrás, la persona del fondo sigue con el problema. **Cambiado:** el problema (incomodidad → pelo despeinado con peine normal), la acción (cepillo exacto por secciones, lados y largos posteriores), el resultado (melena completa suave con ondas).
- **Evidencia [medido]:** tres intentos. 1.º solo trabajó dos mechones frontales; 2.º mejoró pasadas pero dejó parte del pelo fibroso; 3.º dedicó menos tiempo a sacar/guardar el cepillo y más al acabado, y la revisión visual observó toda la melena suave. El 3.º se entregó y revisó técnicamente; **no** se le atribuye aprobación humana ni ventas. Corte del modelo hacia los 5,8 s.
- **Contraejemplo:** cambiar almohada por cepillo y mantener a la persona durmiendo, o terminar con ambas despeinadas.

### 14.2 EisWerk → WinterTasse (ritual de snack con funcionamiento distinto)
- [suyo] Entrada: estructura y ambiente de EisWerk (POV preparando un snack mientras se ve una película) para WinterTasse (taza calentadora). Corrección: la taza empieza con chocolate **sólido** (Milka Alpenmilch en Alemania), pulsar el botón triangular de la base (indicador naranja según la ficha), remover breve, ver el chocolate fundido, mojar el marshmallow o el snack. «Quedó bien»; pidió menos tiempo removiendo.
- **Conservado:** ritmo, ambiente POV, textos compatibles («regalo para tu novia»). **Cambiado:** el mecanismo entero (fuera nevera, leche, pala; «helado» pasa a «chocolate/snack» en los textos). [app] Un solo frame inicial y un solo clip Seedance largo con varias tomas en un prompt (corrección del 08/11).
- **Contraejemplo:** verter líquido ya preparado, girar la taza como una heladera, pasar de sólido a líquido sin proceso, dedicar casi todo el vídeo a remover.

### 14.3 EisWerk C9 → EisZwilling C3 (mismo concepto, otro producto de helado)
- **Qué se copió y qué se reescribió (diff de prompts guardados):** clip 1 (1,2,3 con empleados): **mismo frame** y casi el mismo prompt; cambió el elemento (referencia del embalaje EisWerk → «the exact EisZwilling retail packaging supplied in the packaging reference»), «white sheet» → «grey sheet»; frases alemanas, mecánica y negativos idénticos. Clip 2 (coger caja): cambió el color del arte («pink» → «pale-blue») y el elemento. Clip 3 (receta): **reescrito** de una persona en cama con bol rosa a una mujer POV con pareja a su derecha, dos cubetas con asa, tapa común, motor horizontal, dos porciones, dos cucharas.
- **Conclusión [app]:** los clips de mecánica (reveal, coger caja) se adaptan con cambios mínimos; el clip que demuestra el funcionamiento se reescribe. [medido] La luz «warm muted» pasó a «neutral direct-phone-flash look of the start image».

### 14.4 Despliegue de cortina (concepto de «dos personas se separan y revelan el producto entero»)
- [medido] En un lote real el frame V3 aprobado tenía dos mujeres juntas sujetando una cortina recogida. El primer prompt de vídeo incluía «without changing positions» y el resultado solo estiraba los brazos. La corrección ordenó pasos laterales de **ambos cuerpos** a extremos opuestos, ancho completo visible y pausa de resultado; la revisión visual verificó el despliegue. Es evidencia visual de esa acción, no garantía para otras escenas. Lección: un negativo heredado puede anular el movimiento pedido.

### 14.5 Propuesta sin probar: HaarZauber «ya llego tarde»
- [supuesto] Plano propuesto en `archivo.md`: mujer sale con prisa, en el coche baja el parasol, ve el mechón rebelde en el espejo, se peina con una pasada visible y sale con el pelo caído. Sin evidencia de producción ni cifras. Sirve de ejemplo de idea propia (no replica) para otro producto.

## 15. Lecciones de producción de conceptos (EisWerk, EisZwilling, ZielAlarm, RentierGlanz, RufZeit, NikolausLicht, HaarZauber)

Qué aprendió la producción en 2026-08 a 2026-12 sobre los conceptos, como conocimiento y no como orden:

1. [app] **Adaptar es declarar la escena**: personas, lugar, objeto. Con `personas=1` no debe aparecer «both|employees|two people»; con `lugar=dormitorio` no «store|shelving|the cart|warehouse»; con un objeto único no «stacked|pile|display|pallet|boxes» (lección L-0901-a de Codex).
2. [app] **Se adaptan todos los clips de la última versión**, incluidas las reutilizaciones (L-0901-b), y el prompt de cada clip es el texto guardado del clip origen, nunca un nombre de biblioteca (L-0904-a).
3. [app] **Las personas son las de la escena nueva** y no puede quedar ninguna palabra de las anteriores (L-0904-b); **el elemento del prompt es el de la cuenta destino**, nunca un `<<<id>>>` ajeno (L-0904-c).
4. [app] **Traducir un idioma no es cambiar la palabra** (L-0904-d): un prompt que exige y prohíbe a la vez el mismo idioma es contradicción.
5. [medido] El **tamaño del artículo** se desvía: RentierGlanz (reno demasiado grande), ZielAlarm C15 (frame de escala corregida antes de entregar), EisZwilling C2 («tamaño corregido» del desembalaje).
6. [medido] **El producto/embalaje equivocado aparece**: cae una lata en lugar de un vaso (RufZeit C5); el embalaje de otra cuenta; «white sheet» frente a «grey sheet» en la misma línea (EisZwilling C3).
7. [medido] **La función se rompe en recetas** (EisZwilling C5–C8, ver §10) y en demostraciones (NikolausLicht C6).
8. [medido] **El audio con cifras o frases largas** falla en Seedance (RufZeit C4, C5, C6, C9; ZielAlarm C16 giro antes de acabar la frase).
9. [app] **Un frame ya aprobado puede ser trampa** si ya contiene la acción terminada o un negativo que impide el movimiento (cortina, §14.4).
10. [app] **Auditoría del 29/11** de la app actual: contradicciones de roles de imagen (una referencia usada como avatar y como fondo), referencias no adjuntas que se mencionan, y montaje que da por «hecho» sin autocomprobación. [medido] 22 fallos documentados, todos convertidos en pruebas (`adaptacion-original.md` §7).
11. [app] **Los textos van en edición**: imágenes y clips sin overlays; el texto se sincroniza con la acción, no al revés.

## 16. Método de adaptación: cómo se lleva un concepto a otro producto (EisWerk, HaarZauber, EisZwilling, WinterTasse, ZielAlarm y cualquier producto nuevo)

Esto describe cómo lo hace la app hoy y cómo lo hacía Codex ([app]); los pasos salen de la skill `adaptacion-de-conceptos`, de `reglas/adaptacion-de-conceptos.md` y de `docs/adaptacion-entre-cuentas.md`. No es una orden: es el método con el que los conceptos de este catálogo salieron.

### 16.1 Las cuatro operaciones (`operacionDeAdaptacion`)
1. **Misma cuenta, otro mercado** (EisWerk → GelatoVivo, Discomagia → PlattenZauber): mismo producto y variante; no se generan frames nuevos; cambian identidad comercial, idioma, textos y lugares. Ejemplo: GelatoVivo C2 es «duplicado de EisWerk C2» en italiano.
2. **Otra variante del mismo producto:** artículo y embalaje exactos de la variante elegida en **todas** las apariciones (mano, expositor, desembalaje, demostración); nunca recolorear por prompt una caja genérica.
3. **Otro producto, mismo concepto** (almohada → HaarZauber, EisWerk → EisZwilling/ZielAlarm/WinterTasse): se conserva la **función narrativa** y se reconstruye la demostración con el funcionamiento real del producto de destino.
4. **Idea nueva:** se conservan las partes pedidas y las instrucciones nuevas se convierten en acciones visibles.

### 16.2 Pasos
1. **Entender el producto de destino** (ficha, variante, mercado, público, uso, fotos, límites). No inventar funciones, tiempos ni eficacia a partir de una generación anterior.
2. **Estudiar el vídeo de referencia completo** (todos los fotogramas en orden, texto visible, acciones y cierre). [app] La app no entrega el audio: no afirmar que se escuchó.
3. **Escribir en una frase por qué el concepto se entiende y atrae** («En la misma situación, una persona sufre el problema y otra lo resuelve con el producto»). Separar ese mecanismo de lo incidental (color de asiento, almohada, ropa, país).
4. **Listar lo imprescindible conservar:** papeles de los personajes, contraste, simultaneidad o secuencia, gesto inicial, revelado, relación causa → resultado, ritmo y cierre.
5. **Mapa por toma** (`origen → función → equivalente destino → estado inicial → acción → resultado visible`) y bloque `mecanica` del desglose (`atencion`, `expectativa`, `problema`, `quienProblema`, `quienSolucion`, `oculto`, `accionRevelado`, `resultadoVisible`, `ordenImprescindible`, `simultaneidad`, `circunstancial[]`). Cada requisito lleva su procedencia: `expreso` (cita literal de Emmanuel) o `inferido`.
6. **Prueba de ocultar el texto:** «si ocultamos el texto, ¿se entiende el mismo concepto con este otro producto? ¿Se ve cómo funciona y por qué interesa?». Si solo funciona leyendo una promesa, falta una demostración visual.
7. **Escena y referencias:** primero producto y propósito de la toma; después fondo real coherente con el país y la situación. [suyo] Fotos reales de Pinterest como referencia de entorno, personas de fotos reales (nunca caras inventadas con IA), localización al país de destino (USA → Berlín, Target → Action/Kaufland/Lidl, $ → €). Una referencia de entorno vale solo para tomas del mismo tipo de sitio.
8. **Elegir motor por la acción:** Motion Transfer cuando la acción original sigue siendo válida con el nuevo producto; generación dirigida (Seedance) cuando hay que reconstruir el funcionamiento. Wan 3.0 Prime donde los otros bloquean (solo MuffelGrün por ahora).
9. **Dos prompts distintos:** imagen inicial (composición exacta de apertura, personajes y posiciones iniciales, producto y escala, fondo real, luz, piel natural; **el estado ANTES de la acción**) y vídeo (identidades de la imagen aprobada, trayectoria y progresión temporal, manipulación física, resultado final legible; declarar aparte qué permanece fijo, p. ej. cámara, y qué se mueve, p. ej. personas). «Cámara fija» no es «personas inmóviles».
10. **Contraste antes de generar:** cotejar cada requisito con prompt, referencias e imagen inicial: ninguno omitido, ninguna contradicción, acción realizable y resultado visible en plano. Atención a negativos heredados como «no cambiar posiciones».
11. **Revisar el vídeo real** contra referencia + instrucciones + funcionamiento, no contra el prompt. Preguntas de revisión: ¿se conserva la lógica?, ¿cada personaje mantiene su papel?, ¿se ve el producto exacto con escala, contacto y manejo coherentes?, ¿el beneficio completo se ve y se mantiene hasta el cierre?, ¿hay cortes o cambios de forma que rompan la demostración?, ¿texto y CTA cumplen el mercado?

### 16.3 Qué se conserva y qué cambia según el tipo de clip
- **Clips de mecánica** (reveal 1,2,3, café y giro, coger caja, retirar burbujas): cambios mínimos de nombre, color, elemento, idioma y avatar (§14.3).
- **Clips que demuestran la función** (receta, peinado, taza): se reescriben desde la ficha del producto. Mostrar el beneficio completo: toda la melena, no dos mechones; chocolate sólido que se funde, no líquido de entrada.
- **Texto, guion y CTA:** solo cambia lo que cambie producto, función, marca, mercado o sentido; se conserva el gancho que siga siendo pertinente («regalo para tu novia» se mantiene; «helado» pasa a «chocolate»).

### 16.4 Compatibilidad: `general` frente a `specialized`
- [medido] `general` (31 versiones): mecánica independiente de la función del producto (coger/mostrar caja, café y giro, sacar producto, botella cae, estantes). `specialized` (20): receta de heladera y «disco nevera»: «solo productos con esa función acreditada». `unreviewed` (653): sin revisar; se trata como no transferible hasta comprobar.
- [app] Cada familia lleva `referenceRequirements` (producto y variante exactos, embalaje, identidad elegida, entorno real, y para 1,2,3 «apertura con tela opaca completamente cubriente» y «cajas exactas para el revelado»).

### 16.5 Reglas del dueño que afectan a la adaptación (como contexto, [suyo])
- Replicar es siempre con su producto (23/11); diálogo traducido al idioma del país por defecto (24/11); los ejemplos aprobados guían, no se convierten en reglas sin su consentimiento (25/11 y 29/11). Todo lo que escribe en la tarjeta se cumple tal cual en imagen, clip y montaje y se calcula (planos, segundos, «los N últimos clips»), no se interpreta.
- [app] Cada aprobación o rechazo se guarda como **ejemplo** (`approved_examples`, 29/11): el desglose de un vídeo parecido recibe hasta 2 aprobados y 3 rechazos como guía de nivel de detalle, nunca para copiar personas ni marcas. Un montaje aprobado queda como «caso propuesto» en `casos-aprobados/`. Esto es lo único que hoy convierte un resultado en aprendizaje reutilizable; todavía no se cruza con ventas.

## 17. Qué conceptos viajan a qué productos (EisWerk, ZielAlarm, HaarZauber, NailUna, WärmeNest, FlauschNest, MuffelGrün y nuevos)

Todo [supuesto] salvo cuando se indica; sirve de guía de primera pasada, no de prueba.

| Concepto | Viaja bien a… | No viaja a… | Razón |
| --- | --- | --- | --- |
| 1,2,3 tapar-destapar | Cualquier producto con caja que se ve (ZielAlarm, EisZwilling, NagelKlar, BrauForm, WärmeNest, KaffeeBild; hecho en 9+ cuentas) | Productos sin envase atractivo o de uso por persona (cepillo) salvo ocultar el artículo | El reveal enseña la caja o la pila; no demuestra función |
| Café/botella y giro al estante | Producto expuesto en cantidad (ZielAlarm, EisWerk, FlauschNest con buzos) | Producto que se enseña solo en uso (peinado) | Depende de un expositor donde mirar |
| Pareja que se desmaya o dice «Nimm es einfach» | Producto de impulso/regalo con precio razonable (ZielAlarm, EisWerk, EisZwilling) | Productos de compra pensada (LamellenWandel, bata, edredón) | Se basa en deseo repentino |
| Escanear en caja / carrito / coger caja | Casi todos los de tienda (hecho con NailUna, EisWerk, EisZwilling, FlauschNest) | Productos solo de marca propia sin retail | El sitio es una tienda real; ¿Aldi/Lidl/ACTION/Kaufland? |
| Receta de helado | Solo máquinas de helado o equivalentes físicos | Todo lo demás | La demostración es específica de función (`specialized`) |
| Ritual POV de capricho (película + snack) | Productos de capricho caliente/frío en casa (WinterTasse, fondue, tazas, bandejas) | Productos de exterior o de aseo | Conserva ambiente; la función se reconstruye |
| Contraste simultáneo (uno sufre, otro lo resuelve) | Productos que resuelven un problema visible (HaarZauber, antiarrugas, asiento calefactor WärmePlatz, bolsa desecante WinterDurchblick) | Productos de broma o de capricho | Necesita un problema visible y un resultado visible |
| Día entero en varias escenas | Productos de uso diario portátil (buzo con bolsillo, bolso plegable FaltLiebling, bolso FastLuxus) | Producto estático | Una acción por escena, mismo avatar |
| Réplica con Motion Transfer | Casi todos si la acción de la referencia vale | Los que bloquean filtros de Seedance/Genjutsu (MuffelGrün → Wan) | Elegir motor por bloqueo y acción |

[suyo] Conexión con arquetipos: el catálogo de conceptos de este documento es la «piel» (cómo se ve); el arquetipo (`arquetipos.md`) es el «por qué» del producto. Un concepto puede viajar entre productos si el arquetipo es el mismo (regalo, broma, nicho) y la acción es físicamente posible con el nuevo producto.

## 18. Qué falta medir de los conceptos (todas las cuentas)

- [medido, hueco] Vistas, comentarios y pedidos **por reel y por concepto**; sin `utm_content` por reel no se sabe qué formato vende.
- [medido, hueco] Si una versión «validada» (1,2,3 Discomagia, receta M&M C3) tuvo mejores resultados que sus variantes: no hay dato.
- [medido, hueco] 653 versiones `unreviewed` de compatibilidad y 497 «grupos» que no son familias semánticas revisadas: el agrupamiento transversal del histórico sigue pendiente (`docs/biblioteca-conceptos.md`). 27 registros se omitieron por no tener texto literal.
- [medido, hueco] Los ejemplos históricos importados no tienen archivo reproducible accesible; el selector no inventa miniaturas.
- [supuesto] Para comparar formatos con honestidad: mismo producto, misma cuenta, misma semana y un solo cambio (por ejemplo gancho café frente a gancho 1,2,3) con `utm_content` distinto; leer vistas a las 24 h y a las 72 h.

## Fuentes no leídas

- No se leyó entero `reglas/biblioteca-conceptos.json` (4,9 MB, 1.206 fuentes): solo estructura, estadísticas, mecánicas, nombres de concepto y los textos iniciales de las familias principales.
- No se abrieron vídeos, imágenes ni zips (los ejemplos históricos de la biblioteca no son accesibles) ni los prompts completos de cada versión.
- De `adaptacion-original.md` (52 KB) se leyeron el resumen, los capítulos 1–4, 6, 7 y 8; no el capítulo 5 (plantillas ya cubiertas por ADAPTACIONES_PROMPT.md) ni el 9 completo.
- De `docs/reglas-origen/raiz/CONCEPTOS.md` (35 KB) se leyó casi todo; las partes intermedias de EisWerk/ZielAlarm se resumieron por patrones, no concepto a concepto.
- De `AdaptacionConceptoApp-20261109` solo se leyeron los recibos y la política de gancho por enlace (código de panel); no hay documento de conceptos en esa carpeta. `ConceptosVisuales-20261110/prompts-aprobados.json` se leyó solo por estadísticas y cabeceras.
- No existen cifras de rendimiento por concepto en ninguna de las fuentes (ver §1).
