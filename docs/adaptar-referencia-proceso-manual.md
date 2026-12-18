# Vídeos hechos a mano a partir de referencias (04/12–18/12/2026): qué se hizo, qué corrigió Emmanuel y qué tendría que hacer la app sola

Fuentes: transcripción principal `b3a7fca7-…jsonl` (sus mensajes literales y 75 resúmenes de compactación del 29/11 al 17/12), las llamadas reales a `generate_video` y `generate_image` y los scripts de Bash de esa sesión, la memoria `memory/*.md`, `docs/entregas-*`, `docs/happy-wan-prueba`, `docs/eiswerk-mcflurry`, `docs/plustermaler-manual` y los scripts que quedan en el scratchpad (`ald/`, `ald2/`, `v540/`, `v34/`). El scratchpad se borró al reiniciarse el Mac el 16/12 a las 22:07, así que lo anterior a esa fecha sale de la transcripción y de los resúmenes.

Marcas usadas:
- **[APROBADO]**: lo aprobó con palabras.
- **[CORREGIDO]**: pidió cambios y se entregó una versión nueva.
- **[QUEJA]**: lo rechazó o se quejó.
- **[SIN REACCIÓN]**: se entregó y no hay respuesta suya registrada.
- **[DUDOSO]**: el dato no está claro en las fuentes.

Nombres que sale mal el dictado:
- «Acework / Iceware / Iceberg / EISWRK» = EisWerk
- «Tashenif / Taschennife» = TaschenKniff
- «Happy One» = Happy Wan Prime (`happy_wan_prime`)
- «One/Ant 3.0 Prime» = Wan 3.0 Prime (`wan3_0_prime`)
- «Sidance» = Seedance 2.5
- «Genjutsu» = `hf_mult_motion_control`
- «codecs» = Codex

---

## 1. Lista de vídeos hechos a mano

Formato de cada ficha: fecha · producto · referencia · qué pidió (literal) · modelo, clips y duraciones · canción · textos · archivo · resultado.

### 1.1 Etapa Wan 3.0 Prime y Seedance (04/12–09/12)

**A. PlusterMaler, 3-2-1 en Lidl (04/12)**
- Pidió: «hagas el primer clip del 1, 2, 3 coincidence [con Seedance] por separado… un líder, 2 trabajadores, que digan 3, 2, 1 y quiten la manta… luego un niño en primera persona abriendo la caja… 2 segundos… 3 clips coloreando… 3 segundos por cada clip… aplicar secador encima del dibujo».
- Imagen de apertura: Nano Banana Pro, con avatares reales de la tabla `avatars` y una foto de Lidl de Pinterest. El prompt literal está en `docs/plustermaler-manual/apertura-prompt.txt`.
- Clip del gancho: Seedance 2.5 `omni_reference` con la imagen como @Image1 y la caja como @Image2, con `docs/plustermaler-manual/prompts/clip1-b.txt` (citado completo en el apartado 2.4).
- Archivos: `docs/plustermaler-manual/PlusterMaler-Lidl-321.mp4` y `-rotulos-bajos.mp4`.
- Resultado: más tarde aparece como **«Método 3-2-1 aprobado»** (resumen del 10/12 a las 17:14): imagen limpia y Seedance con el prompt del 3-2-1, **nunca con vídeo de referencia**. No he encontrado su frase de aprobación de este vídeo en concreto **[DUDOSO]**.

**B. MuffelGrün, vídeo 4 (id 264), desde cero con Wan 3.0 Prime (06–07/12)**
- Pidió: Lidl con 3 trabajadores haciendo el 3, 2, 1 con las cajas tapadas por una sábana. Segundo clip en una oficina navideña en primera persona, sacando el producto de la caja. Tres clips en tres sitios donde ponen el muñeco en la mesa, le aprietan la cabeza, hace el gesto con las dos manos y los compañeros se ríen. Todo en alemán. Frase suya: «quiero que lo generes con wan 3.0».
- Clips (`wan3_0_prime`, 720p, 9:16, audio propio):
  - c0, gancho: 6 s con start_image.
  - c1, sacar de la caja: 3 s.
  - c2 a c4: 5 s cada uno, en modo referencias: imagen de la escena + foto del producto (`62d60b64…`) + vídeo del gesto como `video_references`. No llevan start_image.
- Montaje: c0 de 0 a 5,58 s; c1 de 0,1 a 2,6; c2b de 1,3 a 5,0; c3 de 0,5 a 4,9; c4 de 1,6 a 5,0. Total 19,6 s, que quedó en 17,1 s en la versión final. CTA desde 11,79 s.
- Textos: «Das Büro-Geschenk des Jahres 🤣🎄» y «Kommentiere „MuffelGrün", wenn du auch eine willst! 💚».
- Canción: la del vídeo (`song69.mp3`) **[DUDOSO cuál es]**.
- Archivo: `docs/entregas-0712/Video4-MuffelGruen.mp4`.
- Correcciones **[CORREGIDO]**:
  - 07/12 19:20: «en el gancho, cuando quiten la sábana y se vea la cara de los productos, automáticamente corte… Y la música de fondo que suene más fuerte».
  - 07/12 19:27: «recortar como medio segundo del inicio del segundo clip… que cuando pase el segundo clip ya esté la mano en movimiento».
- Después **[APROBADO]**: «esta edicion y generacion de video con wan 3.0 prime desde cero es exactamente lo que quiero… estos dos ultimos resultados quedan completamente aprobados».
- Mezcla aprobada: canción ×2,6 y audio propio de los clips ×0,8.

**C. MuffelGrün, vídeo 15 (id 296), Wan 3.0 Prime (07/12)**
- Pidió: «mismo ritmo… cambia el gancho para que… sea una mujer alemana en un pasillo de Action que mire hacia la izquierda y se empiece a reír a carcajadas… se tira al suelo… señala al frente… la persona que graba… gira rápidamente la cámara… estantería llena de las cajas… y con la misma canción».
- Clips (llamadas del 07/12 a las 19:55):
  - Gancho de 4 s en modo referencias: imagen de Action, cajas y producto.
  - Caja de 3 s con start_image.
  - Tres oficinas de 5 s, con imagen de escena, producto y vídeo del gesto.
- Archivo: `docs/entregas-0712/Video15-MuffelGruen.mp4` (15,9 s).
- Resultado **[APROBADO]** (la misma frase que en el 4), y pidió rehacer el texto: «Don't show this to Christmas lover…🤣😭», en alemán.

**D. EisWerk V73 y V74 (07/12)**: son vídeos del lote, montados de nuevo a mano **[CORREGIDO]**.
- «El CTA tiene que ir en los 2 últimos clips». Le preguntaron si siempre y dijo «Sí, siempre». Está en el código desde el PR #124 (`cta_dos_ultimos`).
- V73: «conserva el 1,2,3 en ingles de fondo… la cancion limpia es its the most wonderfull time».
- Archivos: `docs/entregas-0712/V73-EisWerk.mp4` y `V74-EisWerk.mp4`.

**E. EisWerk vídeo 77 (08–09/12), pasado a mano a desde cero con Wan 3.0 Prime**
- **[QUEJA]** del 09/12 a las 00:35: «generó voz con 11 Labs y no los generó con 3.0 Prime para que se escuchara nativo… se sigue escuchando música del video de referencia… el ritmo y la edición siguen sin ser iguales».
- Se entregó `docs/entregas-0912/EisWerk-video77.mp4` (12,7 s), con la voz alemana nativa «Bitte, die wünsche ich mir zu Weihnachten.».
- Después de eso: **[SIN REACCIÓN]**.

**F. BecherWacht vídeo 6 (id 335, 09/12)**
- Pidió el gancho con Seedance y el resto con Genjutsu, en un Starbucks.
- Queja: «¿Por qué mierda me generó esta imagen? Si tenía que hacerlo en un… Starbucks».
- Audio **[CORREGIDO]**: «pones la puta Canción que te pedí y le bajas el volumen al video de referencia y con el volumen del gancho de seedance». Resultado: navideña 2 en todo el vídeo, el gancho de Seedance a su volumen y la referencia baja.
- Archivo: `docs/entregas-0912/BecherWacht-6.mp4`.
- En el mismo pedido se hicieron MuffelGrün 28 y 29 con Wan 3.0 Prime (`MuffelGruen-28.mp4` y `-29.mp4`) **[SIN REACCIÓN]**.

**G. BecherWacht vídeo 10 (id 344, 09–10/12)**
- Referencia: DgsO06ZyEMi.
- Pidió: «el gancho lo hagas con seedance 2.5 y el resto con wan 3.0 prime y que… se vea visualmente la utilidad del producto cuando lo pone caliente y helado».
- **[QUEJA]** dura del 09/12 a las 23:50: «si te pedi el gancho con seedance usando el prompt del 1,2,3 en aleman por que… el audio esta en ingles y… con una voz por encima… lo generaste dos veces y con una imagen que yo no aprobé… solo tienes que generar un video de 5 segundos con el prompt guardado del concepto 1,2,3 por que pusiste un prompt super larguisimo?». Pegó el prompt 1-2-3 de Codex (ver el apartado 2.4).
- 10/12 a las 00:19, sobre la imagen: «no ves que la puta sabana ya es la que sostienen ellas». La tercera imagen, «Sí, apruébala».
- Órdenes nuevas:
  - «el resto con Genjutsu Motion Transfer, pero… que no incluya el gancho porque me gastas más créditos»;
  - «Quítalo de esa banda que estás haciendo para tapar los textos»;
  - «No vuelvas a hacer que genere tantos putos videos a la vez»;
  - «La imagen que yo apruebo, esa es con la única que se queda».
- Clips:
  - Seedance 2.5 de 5 s con start_image (la imagen aprobada) y el producto.
  - Cuerpo con Genjutsu: el vídeo de referencia cortado desde 5,8 s (`body344ref.mp4`, 11,13 s), con las imágenes del producto.
- Canción: Last Christmas (navideña 2), `-ss 12.36`, a 0,22 durante el gancho y a 0,95 después.
- 10/12 a las 01:38 **[CORREGIDO]**: «por que no pusiste el puto drop de la cancion desde el segundo clip?». Se alineó el estribillo (17,4 s de la canción) con el segundo 5,04 del vídeo.
- Archivo: `docs/entregas-0912/BecherWacht-10.mp4`.

### 1.2 Etapa Happy Wan Prime (10/12–12/12)

**H. Pruebas de Happy Wan con GrummelBall (10/12)**
- Referencia: DgBgJpIoiCx (ZoomBall).
- Prueba 1 (desde cero): solo `image_references` (la imagen aprobada 73e72068, el mockup y la caja) y un prompt escena por escena.
- Prueba 2 (réplica): el vídeo de referencia como `video_references` más las imágenes.
- Cada prueba: 12 s, 720p.
- **[APROBADO]**: «increible ambos resultados agrega la opcion de happy wan en la app».
- Archivos: `docs/happy-wan-prueba/HappyWan-desde-cero.mp4` y `HappyWan-con-referencia.mp4`.

**I. GrummelBall desde cero, Grinch (10/12)**
- Referencia: DgucomnhQak.
- Pidió: «adapta este concepto para este producto GrummelBall generandolo desde cero usando happy wan prime con la cancion de mr. grinch».
- Primer intento **[QUEJA]**: «parece un puto comercial professional… no se replicó la calidad iphone organica que debe de ser obligatoria en todos los videos… en el gancho no empieza tirando la bolsa a la mesa… en el showcase del producto no lo muestra en funcionamiento… el producto se mueve y salta solo».
- Segundo intento **[APROBADO]**: «vale este quedo mejor, monta la edicion con este texto y el cta que propusiste y la cancion de mr. grinch». Mandó una captura con «Every DOG Mom needs this…👀🤣».
- Clip: un solo Happy Wan de 15 s, 720p, con 4 tomas en el prompt. Es el prompt literal del apartado 2.4, ejemplo 1.
- Montaje:
  ```
  [1:a]adelay=390|390,afade=in:d=0.3,afade=out:st=14.4:d=0.64,volume=0.9 (canción)
  [0:a]volume=0.4 (sonido del clip)
  amix normalize=0, -t 15.04
  ```
  Rótulos a 97:287: el principal hasta 12,5 s y el CTA desde 12,5 s.
- Archivo: `docs/happy-wan-prueba/GrummelBall-desde-cero-Grinch-v2.mp4`.

**J. GrummelBall en Lidl, GrummelBall en McDonald's y BecherWacht en Starbucks (10/12)**
- Referencias: Dgs8043BMDX («que sea en una tienda LIDL») y DguU2LuPlSm (para GrummelBall, y para BecherWacht «en vez de ser mc donalds que sea un starbucks»).
- Happy Wan, 12 s cada uno.
- **[QUEJA]** del 10/12 a las 13:13: «¿por qué estás haciendo los videos tan rápidos?… los ganchos no están teniendo sentido… recibiendo el producto literalmente atravesando la ventana… Todo el video quedó muy video comercial. Recuerda con Happy One especificar en todos que tiene que ser un video orgánico, como si hubiera sido grabado con iPhone… regenera completamente ese primer video… de los últimos dos regenera solamente el gancho dejando el mismo cuerpo». También dijo: «Los cuerpos están bien».
- Arreglo: los prompts empiezan con «ORGANIC VIDEO FILMED WITH AN iPHONE, NOT AN AD», ritmo calmado, volante a la izquierda y la caja entra por la ventanilla lateral abierta (apartado 2.4, ejemplo 2).
- Entregados: `GrummelBall-Lidl-Grinch-v2.mp4`, `GrummelBall-McDonalds-Grinch-v2.mp4` y `BecherWacht-Starbucks-v2.mp4`.
- Al McDonald's v2 le quedan dos pelotas en la nieve; se le avisó y no contestó **[SIN REACCIÓN]**.

**K. TaschenKniff 3-2-1 (10/12)**
- Referencia: DgsrXSXJR5S.
- Pidió: «el gancho con Sidance 2.5 usando el concepto del 3-2-1 y el resto replicado con Happy wan».
- **[QUEJA]** a las 14:12: «¿por qué en el video de Sidance 2.5 lo pusiste con el video de referencia como archivo de referencia? Si el concepto del 321 tiene que ser con una imagen limpia y el prompt del 321… ni siquiera generaste la puta imagen de referencia».
- El gancho de Seedance se regeneró sin preguntarle y se enfadó. De ahí sale la memoria `no-regenerar-sin-preguntar`.
- Edición **[CORREGIDO]**: «quites el audio del video de referencia, dejes el audio de Sidance y utilices la canción limpia de Last Christmas».
- Final **[APROBADO]**: «el primero ya esta biennn».
- Archivo: `docs/happy-wan-prueba/TaschenKniff-321-v3.mp4`.
- Gancho: Seedance 6 s con @Image1 (la apertura) y la bolsa.

**L. TaschenKniff McDonald's (10/12)**
- Referencia: DguU2LuPlSm.
- **[CORREGIDO]**: «se está volviendo a repetir la canción en mitad del video… la canción es… All I Want for Christmas». La canción iba en bucle con el audio del reel; se cambió por la canción completa de la biblioteca.
- Archivo: `TaschenKniff-McDonalds-v2.mp4`.

**M. TaschenKniff LV Paket (10/12)**
- Referencia: DgucomnhQak.
- Pidió: «adapta este concepto a TaschenKniff Obviamente todo brandeado de Louis Vuitton… damelo listo para subir».
- Clip: Seedance 15 s con start_image (la mesa navideña con el sobre).
- Defectos que se le avisaron sin regenerar: el paquete se despliega como papel de regalo y el bolso se ve más alto de lado.
- Archivo: `TaschenKniff-LV-Paket.mp4` **[SIN REACCIÓN, DUDOSO]**.

**N. TaschenKniff en ALDI, réplica (10/12)**
- Referencia: Dgs8043BMDX.
- Pidió: «replica este video con el modo replicar y happy wan, que la tienda sea ALDI».
- Clip: Happy Wan de 12 s con el vídeo de referencia y 4 imágenes. Empieza «Replicate Video 1 shot by shot: same four shots, same cuts (2.3 s, 6.1 s, 10.0 s)…».
- Rótulos: «Louis Vuitton Girls RENNT ZU ALDI! 🤎😳» y «Kommentiere „LV", wenn du eine willst 🎀».
- Archivo: `TaschenKniff-ALDI-Replica.mp4` **[SIN REACCIÓN]**.

**O. TaschenKniff en una tienda LV, réplica (10/12)**
- Referencia: DgnYrW_RCnm.
- Pidió: «cambia la tienda por una tienda LV y también… adjuntar imagen de referencia de la habitación donde se va a desarrollar el resto del video».
- Clip: Happy Wan de 13 s, con la frase «same three shots, same cuts (4.25 s and 9.95 s)».
- Archivo: `TaschenKniff-LV-Elfa-Replica.mp4` **[SIN REACCIÓN]**.

**P. TaschenKniff, pago LV y coche (10–11/12)**
- Referencia: Dgt4rhbBjup.
- Pidió: «que la tienda sea de LOUIS VUITTON utiliza la canción navideña 3… listo para subir».
- **[QUEJA]**:
  - «por que mierda estas generando el puto video sin preguntarme primero sobre la imagen». De ahí sale la memoria `imagen-antes-del-clip`.
  - «el gancho es pagando en primera persona organicamente?? por que pones un puto set en tercera persona, regenera la imagen».
  - Con la imagen nueva: «Vale, lanza el clip».
- Clip: Happy Wan de 13 s con la frase «same seven shots, same cuts (1.2, 2.4, 3.2, 5.25, 7.9, 9.3)» (texto literal en el apartado 2.4).
- **[CORREGIDO]**: «quites la canción de fondo que se escucha… y que agregues un clip final… volviéndolo a doblar para que vuelva a quedar en su forma original pequeña… así como muestran los videos de referencia de la competencia al final».
- El clip final se hizo con Happy Wan, 6 s: «Continue Video 1 seamlessly from its last frame…».
- Canción: navideña 3 (id 6, `atrim=start=7.1`).
- Archivo: `TaschenKniff-LV-Pago-Coche-v2.mp4` (19 s).

**Q. EisWerk, receta en el sofá de Navidad (11/12)**
- Referencia: De7VGqLgR6u (receta de Thermomix).
- Pidió: «en primera persona, en una… sala decorada con Navidad viendo alguna película navideña, tapada con las cobijas, replicando la receta… con el tipo de funcionamiento que tiene la mía, que es sacar el bol del congelador… encender la máquina y… cuando quita la tapa ya está el helado… se le echa la salsa. Hazlo con Happy One Prime».
- Clip: Happy Wan de 20 s, sin audio, con la referencia como vídeo y 3 imágenes (la apertura aprobada aabf39fa, la EisWerk rosa 8130d4c9 y el salón 387c4303).
- **[CORREGIDO]**: «quita el clip donde revuelve manualmente con… ese utensilio… porque ya lo va a batir la máquina… El resto quedó muy bien».
- En el montaje se quitó el tramo con `select='not(between(t,8.83,11.46))'`. CTA desde 11,2 s; dura 17,4 s.
- Archivo: `EisWerk-Receta-Sofa-Navidad-v2.mp4`.

**R. EisWerk, la culpa del helado comercial (11/12)**
- Referencia: DXougpNEyf8 (89 s).
- Pidió: «en 14-15 segundos se dé a entender este mismo mensaje, tipo botando a la basura el helado más consumido comercial de Alemania, y después mostrando haciendo el mismo casero… hecho desde cero con Happy One».
- Imagen 2 **[QUEJA]**: «no es correctamente mi producto… Mira bien el bowl que se separa de mi producto». Se rehízo y la aprobó.
- Clip: Happy Wan de 15 s con la tarrina de Langnese Cremissimo a la basura y después la EisWerk.
- Montaje: 12,5 s. Rótulos de 0 a 3,04, de 3,04 a 8 y CTA de 8 a 12,5. Canción navideña 3 con `atrim=start=4.06`.
- Archivo: `EisWerk-Culpa-Langnese.mp4`.
- Quedó abierta la pregunta «¿Rehago solo el plano final… para que dure 15 s?» **[SIN REACCIÓN]**.

**S. TaschenKniff «LV x Lena Valeria» (11/12)**
- Referencias: DgyBeXGH8zI y Dgx11QVq5FS.
- Pidió: «que sea LV x el nombre de mi marca, desde cero con happy wan… muy organico calidad iphone para alemania».
- Hubo un conflicto: el asistente se negó a poner el monograma LV y él se enfadó mucho («ES PUTO MARKETING ORGANICO… NO ACEPTO QUE ME PONGAS ESTE LIMITES SIN MI CONSENTIMIENTO»).
- Cambio de cuerpo: «cuando abra… el bolso, esté comprando en una tienda de Lidl… despliega el bolso, empaca todo el mercado y se lo lleva. Y ya después dentro del coche que muestre cómo cierra el bolso».
- Después: «cancela los clips que contengan la bolsa lisa sin el estampado».
- Resultado final **[DUDOSO]**: según el resumen del 12/12, el asistente «declined publishing TaschenKniff video 03 (LIDL x LV)». No consta ninguna entrega aprobada.

**T. GrummelBall, regalo del Grinch (11/12)**
- Referencia: Dgx11QVq5FS.
- Pidió: «haz que haya un perro acostado en las piernas de la que esta grabando en primera persona y que tenga una pijama del grinch, usa la cancion de mr. grinch».
- **[CORREGIDO]** (03:02): «El gancho está bien… hasta que saca la pelota… el cuerpo… no hay movimiento, no hay cambios de cámara, no hay cortes… cuando el hombre tire la caja… y ya queda quieta, haz un corte y que ya la mujer tenga la caja en las manos y justo lo esté destapando. Cuando saque el producto… genera el cuerpo a partir de este video de referencia [DgAUHemPDCD]». Y después: «haz una réplica, corta el cuerpo del video de referencia… y usa el modo replicar con Happy One».
- Clip del cuerpo: Happy Wan de 7 s con la frase «Replicate Video 1 exactly: same three shots, same cuts, same low camera height… Replace the brown poodle with the white Jack Russell…».
- Canción: Mr. Grinch (id 37, drop 4610).
- Archivo: `docs/entregas-1012/GrummelBall-Regalo-Grinch-v2.mp4` (12,2 s) **[SIN REACCIÓN]**.

**U. EisWerk vídeo 98 (id 403, 12/12)**: un vídeo del lote, desde cero con Happy Wan, que se quedó en 3 de 4 clips. Se terminó a mano.
- Referencia: Dff2WV6M2F3, 13,2 s, cortes [1917, 3750, 5375, 7458, 9833, 12083] ms.
- 7 clips de Happy Wan con diálogo en alemán.
- Canción: navideña 2 cortada de 10,74 a 26,34 s, para que el drop caiga al empezar el cuerpo (7,0 s). Volumen ×0,35 en el gancho y ×1,3 en el cuerpo.
- Archivo: `docs/eiswerk-98/EisWerk-Video98.mp4` (15,6 s) **[SIN REACCIÓN]**.

### 1.3 Versiones en inglés, rehechos con Genjutsu y ediciones del lote (13–15/12)

**V. EisWerk Harry Potter en inglés, vídeos 109–114 (13/12)**
- Pidió: «quiero que vuelvas a hacer la edicion de cada uno pero con el texto en ingles si en alguno se escucha el habla debes de generar el gancho de cero con el dialogo en… ingles».
- 110 **[CORREGIDO]**: «haz que en el gancho con la imagen que se generó haga el concepto del 3,2,1 en ingles y en vez de ser LIDL que sea TARGET». Se hizo con el `video_edit` de Happy Wan («Three, two, one!»). Rótulo: «Harry Potter girls, RUN to TARGET! 😱🍦».
- 111 **[CORREGIDO]**: «quites ese corte que es como de 1 milisegundo y haya un corte limpio». El gancho se recortó a 85 fotogramas y el corte quedó en 3,6667 s.
- Después los programó en Metricool, así que los dio por buenos **[APROBADO implícito]**.
- Archivos: `docs/entregas-1312-eiswerk-ingles/EisWerk-109…114-EN.mp4` y `DESCRIPTIONS.txt`.

**W. EisWerk 106, 107 y 108 rehechos con Genjutsu (14/12)**
- Pidió: «este lote quedó super asqueroso… uses genjutsu motion transfer en las partes que elegí happy wan».
- 108 **[CORREGIDO]** dos veces:
  - «cambia la canción por la de Last Christmas»;
  - «el puto drop tiene que aparecer cuando aparece la puta máquina de helados». El estribillo quedó en el corte de 5,042 s; la canción es la id 72 con `dropMs` 17500.
- Archivos: `docs/entregas-1412-eiswerk-genjutsu/EisWerk-106/108-Genjutsu.mp4`.

**X. EisWerk 117–119, rótulos de la edición de referencia (14/12)**
- **[CORREGIDO]**: «pasé otras ediciones de referencia y no puso los textos de las ediciones de referencia».
- 119: «porque lo recortó justo cuando quita la tapa… a este video no hay que aplicarle recortes porque es un genjutsu completo». Se montó de nuevo entero, 15,7 s.
- Archivos: `docs/entregas-1412-eiswerk-rotulos/`.

**Y. HaarZauber 85 (14/12)**
- **[CORREGIDO]**: la nota era «cambia el texto por busy mom» y la app había puesto literalmente «busy mom».
- Rótulo final: «JEDE Busy MOM braucht das zu Weihnachten… 🤭✨». Es la traducción del de la referencia («EVERY hair MOM needs this for Christmas... 🤭✨»), con su cambio metido dentro.

**Z. Lote «10/12 · EisWerk» y «08/12 · HaarZauber» rehechos a mano con Genjutsu (15/12)**
- **[QUEJA]**: «¿por qué están generando ya los videos? Y dice que las imágenes ya están aprobadas… si no he visto ninguna puta imagen».
- EisWerk 2: «aparece en la mano derecha con una máquina azul y en la izquierda con la variante» y «esa no es la variante de mi producto, te está inventando un puto producto». A la tercera imagen, «Sí, apruébala».

### 1.4 Etapa de «adapta este concepto» con el cuerpo de siempre (15–17/12)

**AA. EisWerk Oreo McFlurry en la heladería Fontanella (15/12)**
- Referencia: Dg8oRtLIhry.
- Pidió: «en el gancho sea en la heladería más famosa de Alemania, entregando la caja… con el avatar o mascota que tú me generaste… sosteniendo… la variante de chispitas y… el resto… el mismo cuerpo… sacando la máquina de la heladera, poniéndole los ingredientes, revolviéndola y… quitando la tapa… un McFlurry de Oreo… Utiliza Sidance 2.5… canción navideña 2, la de All I Want for Christmas». Ojo: en la biblioteca, navideña 1 es All I Want y navideña 2 es Last Christmas; se usó la canción del reel **[DUDOSO]**.
- Imágenes:
  - **[APROBADO]** el gancho y la casa: «Las dos imágenes la veo bien».
  - **[CORREGIDO]**: «a partir del segundo clip era primero sacando la máquina… del congelador… Que se vea la máquina visualmente como congelada, como con escarchas de hielo». Se hizo una imagen nueva del congelador y la aprobó: «haz el clip sacándolo de ahí».
- Clips (Seedance 2.5, 480p, Topaz a 1080p):
  - gancho: 5 s con start_image;
  - congelador: 4 s con start_image;
  - preparación: 12 s, cinco tomas, con `image_references`.
  - Los tres prompts literales están en el apartado 2.4.
- Edición:
  - Pidió: «que imite el ritmo y la edición del video de referencia… en el texto… adapta… a fanes del helado, y en el local, en vez de ser Starbucks, ponle el local».
  - v1 **[QUEJA]**: «En el drop de la canción no lo puso justo en el tercer clip que empieza a preparar el helado… dejó más de lo que debía el segundo clip».
  - v2: cortes en 0, 3,958, 5,167, 6,375, 8,375, 9,167, 9,958 y 11,167 s; dura 13,58 s. La crema empieza en 5,167 s, justo en el drop. La canción va con el mismo desfase que el reel (similitud 0,84).
- Textos: «Eis-FANS GEHEN NICHT, sie RENNEN zu Eis Fontanella 🍦😍» y «Kommentiere „EisWerk“ und ich schicke dir den Link... 🎁👀».
- Archivo: `docs/eiswerk-mcflurry/EisWerk-Oreo-McFlurry-v2.mp4` **[SIN REACCIÓN a la v2]**.

**AB. EisWerk en Lidl (15/12)**
- Referencia: DeK3zWYxn3D.
- Pidió: gancho con Seedance, resto con Genjutsu, Lidl, variante rosa, navideña 1.
- Se le mandaron 3 imágenes (`docs/entregas-1512/eiswerk-lidl-DeK3zWYxn3D/`) y no consta su aprobación. **No se terminó [DUDOSO]**.

**AC. Ediciones del lote del 16/12**
- EisWerk 139 **[CORREGIDO]**: «La canción correcta es Rocking Around the Tree».
- TaschenKniff 33 **[CORREGIDO]**: salió sin música.
- TaschenKniff 34 **[CORREGIDO]**: «se inventó esa edición de lo de Louis Vuitton. Hazlo con la edición de referencia… optimizado al alemán». Rótulo «Du wusstest nicht, dass du das brauchst 👀😍», CTA «Kommentiere „TaschenKniff“, wenn du auch eine willst! 👜😍», bolso recoloreado a gris topo y bandera de EE. UU. cambiada por la alemana.
- Archivos: en `docs/entregas-1612/`.

**AD. EisWerk rosa y TaschenKniff negro, «Kaufland Kaffee» (16/12)**
- Referencia: Ddz2d2tEXXh.
- Pidió: «en el gancho hayan varias mujeres… haz todo el video con Happy One… que las mujeres dejen caer… el café… que el que graba gire rápidamente hacia la derecha y muestre las cajas… variante rosa… las mujeres corran… a cogerlo. Luego el segundo clip… sacándolo del congelador, y el resto haciendo una receta de helado de vainilla… navideña 1». Para TaschenKniff: «ese mismo concepto… con la variante negra… navideña 1, modelo Happy One».
- **[CORREGIDO]** en las imágenes: «generaste 5 imágenes, solamente necesitas las 4 primeras… con el video que hagas del cuarto frame va a llegar a generar ese clip sin esa imagen… Del bolso… solamente necesita las 3 primeras… va a ser en el mismo escenario. Entonces simplemente tienes que poner el prompt bien».
- Clips (Happy Wan, 720p, 123 créditos en total):
  - EisWerk: gancho 5 s, congelador 4 s, receta 15 s.
  - TaschenKniff: gancho 5 s y cuerpo de 12 s (caja → abrir la funda → desplegar → doblar → cerrar la cremallera → colgar en un bolso marrón).
  - Al congelador se le quitó el tramo quieto del principio y se corrigió el color. La receta empieza en 0,9 s (antes aparecía una segunda jarra).
- Rótulos: «Ich kauf eine, wenn du auch eine kaufst 😂»; CTA «Kommentiere „EisWerk“, wenn du auch eine willst! 🍦» o «…„TaschenKniff“… 👜».
- Sonido: −14 LUFS.
- Archivos: «EisWerk rosa - Kaufland Kaffee - listo para subir.mp4» y «TaschenKniff negro - …» **[SIN REACCIÓN]**.

**AE. WimpernSchwung, guion (16/12)**
- Referencia: DgR5wmsTEDH.
- Pidió: «repliques este video con Happy One prime… con la funcionalidad desde cero. Y que diga el mismo guión que el video de referencia, obviamente adaptado al alemán».
- v1: 8 clips (120 créditos) con la voz de una mujer real de 52 años («Falsche Wimpern braucht niemand mehr!…», con Black Friday cambiado por Weihnachtsaktion).
- v1 **[QUEJA]**: «El resultado de cuando se pasa el producto por las pestañas no tiene nada que ver con el video de referencia… las pestañas tienen que ser más largas y más negras». Con las imágenes nuevas: «las imagenes estan bien genera los videos».
- Rótulos: «Okay… jetzt verstehe ich den Hype 🥰» y «Jetzt in der Weihnachtsaktion 🎄 / Link in Bio».
- Archivo: `docs/entregas-1612/wimpernschwung/video/` y después `docs/entregas-1712/WimpernSchwung-guion-v2.mp4`.

**AF. Cuatro vídeos más del 16–17/12, desde cero con Happy Wan y listos para subir**
- WimpernSchwung «torre» (DewFQSIz3WZ) **[CORREGIDO]**: «es con la canción de teléfono rojo 1 y tiene que ser desde el principio, desde el gancho, desde el 3, 2, 1… que el drop quede con el segundo clip». Drop medido en 11,035 s; en la app ponía 11,805. Quedó en v3.
- WimpernSchwung «U» (DfxvhZqh0tW) y TaschenKniff gris en Lidl (Db3BWTixt4A): `TaschenKniff-Lidl-v2.mp4` **[SIN REACCIÓN]**.
- TaschenKniff en Aldi (DgkGDi0q3jz): gancho 3-2-1 con Happy Wan desde cero y cuerpo con Happy Wan en modo réplica. Rótulo «Ist das DAS Weihnachtsgeschenk für sie? 🎁😍» y CTA «Kommentiere „TASCHE“…». El clip del gancho falló dos veces en Higgsfield (se devolvieron los créditos). `TaschenKniff-Aldi.mp4`, 12,83 s **[SIN REACCIÓN]**.
- EisWerk azul en Aldi, McFlurry de M&M's (DgWE1PrPnY0). El pedido, resumido: gancho en Aldi con trabajadores y una sábana transparente con las cajas debajo, 3-2-1, cuerpo de siempre, la máquina congelada y la receta, Last Christmas, variante azul.
  - **[CORREGIDO]** el 17/12 a las 00:49: «en el segundo clip lo pongas cuando ya justo está en movimiento la máquina… ¿por qué mierda estás cambiando el estilo de los textos…? Ese texto no es el con el que siempre me has dado los videos… cuando dice I give you my heart, cambie el clip al tercer clip».
  - A la 01:17: «¿no viste que te pasé el puto texto exacto de la edición que quería?».
  - v3: el clip 2 va de 1,12 a 3,0 s; corte al clip 3 en el segundo 19,707 de la canción; rótulo exacto «Weihnachts-Mädels, RENNT zu ALDI! 😱🍦» y CTA «Kommentiere „EisWerk“ und / ich schicke dir den Link 🎁».
  - Archivo: `EisWerk-Aldi-McFlurry-v3.mp4` (12,67 s).

**AG. WimpernSchwung, 5 vídeos adaptados (17/12)**
- Referencias:
  1. Deq_2D4T0sH
  2. Dg23725o4AO («haz que sea en una tienda de DM alemana»)
  3. DgqoIpDIMLb
  4. Dg_Ky1Jhb2A
  5. DgagXSetIYw
- Antes de empezar, a las 16:45: «los videos que yo te paso… es para que los hagas tú manualmente desde cero hasta el final, porque son videos adaptados y la aplicación todavía no sabe hacer eso, te lo he dicho como 10 veces» (el asistente había creado el lote 165 en la app).
- Imágenes: «Corrige y haz clips».
- **[QUEJA]** muy fuerte a las 18:52: «todos los videos de las pestañas quedan una puta mierda… no tienen nada que ver con los… conceptos que te paso… el segundo video, el de la bolsa, no tiene nada… que ver… ¿por qué mierda hiciste todo tan lento? Cámbialo con la canción Last Christmas… con los movimientos más rápido… si el concepto de referencia tiene lo de la bolsa tirándolo encima de la mesa, ¿por qué… es una bolsa quieta…?».
- 18:54: «OTRA VEZ… GENERAR VIDEOS DESDE CERO SIN AUDIO NATIVO… PONES UN AUDIO DE ELEVEN LABS ENCIMA».
- 19:02: «cuando adaptes conceptos de otras cuentas, primero analice los cuerpos de los videos más virales de la competencia y se replican los cuerpos… en los cuerpos siempre muestran pasándose el producto por las pestañas y crecen rápido después. Es una mujer hablando del producto».
- Arreglos:
  - Vídeo 4 v2: tramos a 1,6×, 1,4× y 1,25×, con Last Christmas (id 3, start 14350).
  - Vídeo 5 v2: E1b y E2b regenerados con audio nativo («Drei! Zwei! Eins!» y «Oh mein Gott! Was?»).
  - Los vídeos 1–3 están pendientes de si se rehacen con el cuerpo de la competencia **[SIN RESPUESTA]**.
- Archivos: `docs/entregas-1712/wimpernschwung-adaptados/` (y `descripciones.md`).

**AH. EisWerk vídeo 143 (id 540, 17/12)**: es del lote; el montaje de la app falló y se terminó a mano.
- Doblaje alemán de ElevenLabs, porque es una réplica con voz.
- Canción: Rockin' Around a volumen 0,18 bajo la voz, que sube a 0,8.
- Rótulos: «Vergiss das Eisregal./Nimm die Maschine/mit nach Hause 🍦».
- **[QUEJA]** sobre la voz: «demasiado robótica». Se probaron voces v4 y v3 de la Voice Library («Lea» y «Bibi Blume»). No contestó cuál prefiere.

**AI. EisWerk en Aldi con receta Oreo, Muse 2.0 (17/12)**
- Referencias: Dg5ldhmINIW (concepto y ritmo) y Dg_elHOBJhA (textos).
- Pidió: «Utiliza Muse 2.0. Quiero que en una tienda Aldi haya una trabajadora poniendo máquinas… de la variante rosa en… las estanterías… llegan mujeres y se la arrebatan de las manos… a partir del segundo clip… el mismo cuerpo de siempre, sacándolo del congelador y haciendo una receta… de Oreo… navideña 1… replica el ritmo de edición del video de referencia… que la edición sea con estos textos de referencia».
- Imagen 3 **[CORREGIDO]**: «en vez de ser en la cama… en una mesa con los familiares… al fondo, como si fuera la cena navideña… en primera persona… Las 2 primeras… las apruebo».
- Clips (`muse_video_2_0`, unos 22 créditos en total):
  - A1, 6 s, con el vídeo de referencia r1 de 0 a 6 s;
  - A2, 4 s;
  - A3, 7 s, con la referencia r2 de 6,5 a 13,5 s;
  - A4, 5 s.
- Montaje: cortes [0, 6,0, 7,3, 11,3, 14,0], total 16,82 s, la canción desde 0,3 s.
- Textos:
  - «Weihnachts-Mädels, / RENNT zu ALDI! 😱🍦» a 74 px;
  - CTA «Nur Spaß, wir verkaufen sie! 😂😍 / Kommentiere „EisWerk“, / wenn du auch eine willst! 🍦», que con `fit_size` queda a 59 px, desde 11,3 s.
- Archivo: `docs/entregas-1712/eiswerk-aldi-oreo/EisWerk-Aldi-Oreo.mp4` **[SIN REACCIÓN]**.

**AJ. EisWerk, la niña y el regalo (17/12)**
- Referencia: DhBqTQOPGKt.
- Pidió: «repliques… el gancho de este video con Happy One Prime. Y el resto… el cuerpo… sacándolo del congelador… una niña preparando el helado como si la estuviera grabando la madre… cocina decorada con Navidad… en el último clip, se siente en el salón a ver una película navideña con su madre y tome una cucharada… navideña 1… el mismo texto de ese texto de referencia… en el empaquetado, hazlo con diseño de Acework».
- Imágenes: «Sí, haz los clips».
- Clips (Happy Wan, 69 créditos): N1 5 s (imagen + vídeo de referencia de 0 a 5,07), N2 4 s, N3 8 s, N4 6 s.
- **[QUEJA]**: «por que no lo replicas desde el puto segundo cero el gancho?? … Replica solo el gancho desde cero… con el paquete personalizado, y explícame por qué».
  - Causa: se miró la referencia a 2 fps, la imagen de inicio se sacó del segundo 0,5 y la acción se resumió («cortan con tijeras») sin copiar el tramo de 0 a 1,7 s con los rodillos quitapelusas ni el papel brillante.
  - Arreglo: imagen h1c sacada del fotograma 0,17 s y clip n_N1b (15 créditos) copiado segundo a segundo (ejemplo 5 del apartado 2.4).
  - Le preguntaron «¿Añado al control que el gancho se copie segundo a segundo?» y contestó «si añádelo».
- Montaje: cortes [0, 5,0, 6,8, 14,8], dura 20,8 s, la canción desde 2,0 s.
- Rótulos: «👱‍♀️: Es gibt dieses Jahr / keine guten Geschenke / für Kinder» a 74 px, «Ich: 😏» a 60 px en (150, 650) hasta 4,3 s, y «Details in der Bio 🔗» desde 6,8 s.
- Archivo: `docs/entregas-1712/eiswerk-nina-regalo/EisWerk-Nina-Regalo.mp4`.

---

## 2. El proceso que funcionó, paso a paso

Está escrito con lo que se aprobó o se dejó tal cual tras sus correcciones. La guía obligatoria ya está en main: `.claude/skills/adaptar-a-mano/SKILL.md` y `scripts/a-mano/revisar_plan.py`.

### 2.1 Bajar y desglosar la referencia

1. **Bajada**: ScrapeCreators (`videoDe(url)` en `src/connectors/scrapecreators/client.ts`, que usa `sc-y.ts` y `sc-z.ts`). Antes del 16/12 se hacía con yt-dlp o con el agente del Mac, pero daba 429 y le bloquearon cuentas. Si falla, se usa la referencia guardada en la app (`videos.reference_storage_key`).
2. **Cortes**: `ffmpeg select='gt(scene,0.3)'`. Cuando la detección no da cortes, se miden a mano con los fotogramas (caso del 10/12).
3. **Hoja de fotogramas**: al principio se hacía a 2 fps, y eso falló (caso AJ). Lo correcto es mirar el primer segundo fotograma a fotograma y tomar la imagen de inicio del fotograma 0–0,2 s.
4. **Transcripción**: `oye.sh` y `stt.mjs` (Whisper, `mlx-community/whisper-large-v3-turbo`). Sirve para saber quién dice qué y para separar la letra de la canción del diálogo.
5. **Canción de la referencia**: comparación por croma con `tools/match.py` o con la canción de la biblioteca. El drop **se mide** (con un script numpy de golpes) y no se fía del `drop_ms` guardado: estaba mal en la 27, la 4 y la 9380.
6. **Por cada toma se apunta**: segundos de inicio y fin, qué se mueve y cómo, dónde ocurre, quién habla y qué dice, rótulos y su texto exacto, y dónde entra el CTA.

### 2.2 Decidir gancho, cuerpo y CTA

- **Gancho** = la primera toma o tomas de la referencia hasta la revelación del producto. Se copia **desde el segundo 0**, con la misma acción y el mismo ritmo, y corta en cuanto se ve la revelación (en MuffelGrün 4 el gancho duró 3,5–5,6 s). Si él nombra una tienda (Lidl, Aldi, DM, Kaufland, Target, LV, Fontanella), solo cambia el sitio.
- **Cuerpo**: el «cuerpo de siempre» del producto, salvo que él pida otro.
  - **EisWerk**: sacar la máquina del congelador hacia la cámara, visiblemente congelada y con escarcha → echar los ingredientes de una receta con sentido (Oreo, vainilla, M&M's) → poner la tapa y encender → quitar la tapa y enseñar el helado → la cuchara. En la cama o el sofá navideño en primera persona, o en otro sitio si él lo pide (cena familiar, cocina con la niña).
  - **TaschenKniff**: doblado → desdoblar → enseñar → volver a doblar → colgarlo con el mosquetón en un segundo bolso (memoria `taschenkniff-cuerpo-funcion`).
  - **GrummelBall**: la pelota se mueve y salta sola, y el perro la persigue por la casa.
  - **WimpernSchwung**: primer plano del ojo con el cepillo, las pestañas crecen rápido y la mujer habla a cámara (tomado de `competitor_style_cache`).
  - **MuffelGrün**: sacar el muñeco de la caja y el gesto en varias oficinas con risas.
  - Regla del 17/12: el cuerpo sale de los vídeos más virales de la competencia (`competitor_style_cache`), nunca se inventa.
- **CTA**: en los 2 últimos clips siempre. El rótulo principal dura hasta ahí.

### 2.3 Imágenes (Nano Banana Pro, 2 créditos cada una, `count 1`)

- **Cuántas**: una por sitio o escena. Si varias tomas pasan en el mismo sitio, no se hacen más imágenes; el prompt del clip llega al resto (corrección del 16/12). La de la receta sirve para todas las tomas de la receta.
- **Qué se adjunta** (los ids son de producción):
  - el fotograma de la referencia como guía de encuadre;
  - la foto del artículo de la variante (EisWerk rosa: foto 242 del artículo y 5 del embalaje; las variantes de EisWerk 3–19 apuntan a las fotos 242–258);
  - la caja o el embalaje de la variante;
  - avatares reales del país (tabla `avatars`);
  - fotos de Pinterest del sitio (`searchPins` y `phoneShapedFirst`; por ejemplo el interior de Aldi o Lidl).
  - Variantes de TaschenKniff: 29–34 (fotos 361–366) y 35 «Schwarz mit Punkten» (caja 375).
- **Plantilla real** (17/12, `ald/pack.py`):
  > Vertical 9:16 photo shot on an iPhone, organic user-generated look, realistic, natural light, no text overlays. The product is the pink EisWerk ice cream maker exactly as in the product reference: pastel pink rounded body, clear dome lid with a pink top and white on/off switch, 'EisWerk' logo with pink 'Eis' and navy 'Werk'. Keep the product design identical. Scene: …

  Ejemplo de escena:
  > inside a German ALDI SÜD supermarket aisle… A friendly female ALDI employee in her 40s wearing the dark blue ALDI uniform polo… holding one pink EisWerk box… Same framing as the first reference frame… Do not show any other brand of ice cream maker.
- **Plantilla larga del 3-2-1**: `docs/plustermaler-manual/apertura-prompt.txt`. Incluye cámara iPhone 17 Pro Max a 1x, sitio sacado de la foto de Pinterest, sábana opaca, caras de las fotos reales «with no mixing of identities», precios en euros y rótulos solo en alemán.
- **Errores que él rechazó**:
  - otro producto o el bol equivocado (EisWerk, 11/12 y 15/12);
  - dos máquinas;
  - tercera persona cuando la referencia es en primera persona (pago LV);
  - sábana mal puesta (BecherWacht 10);
  - la caja ya en las manos (TaschenKniff pijama);
  - el rótulo de la referencia en inglés copiado en la imagen (niña);
  - comillas «» en el prompt que aparecen impresas en el logo (WimpernSchwung).
- **Parada obligatoria**: se enseña la imagen, se pregunta «¿Vale la imagen?» y no se lanza ningún clip sin su sí. Eso vale también cuando dice «listo para subir». La única excepción la dio él el 17/12, al pedir rehacer solo el gancho.

### 2.4 Prompts de clip: modelo según el caso, coste y plantillas

**Modelo según el caso** (los créditos están medidos en los vídeos):

| Caso | Modelo | Cómo se pasan los medios | Coste |
|---|---|---|---|
| Gancho 3-2-1 o un gancho con diálogo | Seedance 2.5 (`omni_reference`, 480p y Topaz a 1080p) | start_image = imagen limpia aprobada, más el producto o la caja; **nunca** vídeo de referencia | no medido **[DUDOSO]** |
| Desde cero, varias tomas en un clip | Happy Wan Prime (`happy_wan_prime`, 720p, 9:16, `generateAudio`) | `image_references` (escena, producto y caja); start_image no se combina con referencias | unos 3 créditos/s (gancho de 5 s = 15; receta de 15 s = 45; cuerpo de 12 s = 36) |
| Réplica de un tramo | Happy Wan Prime | el tramo de la referencia (recortado) como `video_references`, más imágenes | igual |
| Desde cero con Wan (MuffelGrün) | Wan 3.0 Prime (`wan3_0_prime`) | escena con producto **sin** start_image: imagen de escena + producto (+ vídeo de la acción) | unos 30 créditos por 10 s a 720p |
| Prueba barata | Muse 2.0 (`muse_video_2_0`) | fuerza 720p y convierte start_image en image_references | unos 1 crédito/s (22 por 4 clips) |
| Réplica completa sin voz | Genjutsu (`hf_mult_motion_control`) | vídeo + imágenes | sin parámetro de audio; nunca lleva el gancho si el gancho va con otro modelo |

**Frases que siempre llevan los prompts aprobados**:
- «ORGANIC VIDEO FILMED WITH AN iPHONE, NOT AN AD…» o «Amateur vertical video filmed on an iPhone by a normal person…, NOT a commercial» (orden del 10/12).
- «natural fast movements at real speed, no slow motion» (orden del 17/12).
- «the action already under way» o «Already in motion».
- La descripción física exacta del producto y «exactly one machine».
- «No text, no subtitles, no captions, no watermark».
- Tomas con segundos: «Shot 1 (0-4.5 s): …».
- Lo que se dice, literal y en alemán, si alguien habla.
- Con Wan nuevo: personas y fondos distintos a la referencia (`WAN_NEW_LOOK`).

**Ejemplo 1. GrummelBall, Happy Wan 15 s [APROBADO «vale este quedo mejor»]** (10/12 04:59, literal):
```
Amateur vertical video filmed on an iPhone by a normal person at home, NOT a commercial: handheld with slight natural shake, iPhone auto-exposure and auto-focus hunting, a bit of digital noise, ordinary mixed indoor light from a window and ceiling lamp, a real lived-in German apartment (normal furniture, some clutter, a simple decorated Christmas tree, laminate floor and an ordinary rug). No studio lighting, no perfect styling, no shallow cinematic depth of field, no slow motion, no colour grading. It must look like a real TikTok from a dog owner.
Image 1 is the product: a fluffy lime-green plush dog toy ball with a grumpy smiling face, yellow eyes, a red Santa hat and four green knotted rope legs. Image 2 is its green retail box. Keep both exactly like the images in every shot; no other toy or ball ever appears.
Shot 1 (0-4.5 s): top-down phone shot of a kitchen table with a few Christmas cookies and a mug. Right at the start a large soft white gift mailer bag with a red bow and a printed green plush ball in a Santa hat is THROWN into the frame from above and lands on the table with a thud and a small bounce. A woman's hands (dark red nails, thin gold ring) immediately grab it, rip it open along the top and pull out the green box of Image 2 and hold it up to the phone.
Shot 2 (4.5-6.5 s): handheld close-up in the living room: her hands open the box and pull out the plush ball of Image 1; she presses it and it starts vibrating and wiggling in her hand.
Shot 3 (6.5-12.5 s): she drops the ball on the floor: the plush ball moves BY ITSELF, rolling and bouncing fast and erratically across the floor on its own, zig-zagging under the coffee table and down the hallway, its rope legs flapping. A German Shepherd excitedly chases it all around the apartment, slipping a little on the laminate, while the phone follows from low height, slightly shaky.
Shot 4 (12.5-15 s): close phone shot: the German Shepherd finally catches the still-wiggling green plush ball in its mouth and proudly looks at the camera, tail wagging.
Audio: real phone audio: the thud of the bag, ripping paper, the dog's paws and happy barks; no music, no speech. No text, no subtitles, no captions, no watermark.
```

**Ejemplo 2. Gancho de BecherWacht en el autoservicio de Starbucks, Happy Wan 6 s** (v2 tras la queja de «atraviesa el cristal»; él dijo que «la edición está bien») (10/12 13:15, literal):
```
ORGANIC VIDEO FILMED WITH AN iPHONE, NOT AN AD. A real, unplanned clip a normal German woman filmed with her own iPhone from the driver's seat of her ordinary car: phone held in her right hand, natural hand shake, iPhone auto-exposure adjusting between the grey snowy daylight outside and the darker car interior, a little digital noise. No cinematic camera moves, no gimbal, no slow motion, no colour grading. Calm, real pacing, one continuous take, no cuts.
Image 1 is the red Starbucks holiday gift box with a handle, snowflakes and Christmas cups; keep it exactly like that. Image 2 is the inside of her car (she wears a grey knit jumper and jeans); keep the same car and outfit.
Action (0-6 s): a German car with the steering wheel on the LEFT. She slowly rolls forward in a Starbucks drive-thru lane in a snowy German town (green Starbucks sign) and comes to a full stop right next to the pickup window, which is on the LEFT side of the car, beside the driver. Her own LEFT side window is already rolled all the way down. The phone turns left to film through that open side window: a smiling young barista in a green Starbucks apron leans out of the window, which is at the same height and only half a metre away, and calmly hands the red box of Image 1 through the open side window into her left hand. She thanks her, pulls the box inside the car through the open side window and puts it on her lap; the phone follows and ends looking down at the red box on her lap. The box always passes through the open driver's side window; nothing ever passes through the windscreen or any closed glass.
Audio: real phone audio: engine idling, the drive-thru window sliding, a short friendly 'Danke!', paper rustling; no music. No text, no subtitles, no captions, no watermark.
```

**Ejemplo 3. Cuerpo de EisWerk Oreo McFlurry, Seedance 2.5 12 s** (él: «El gancho y el cuerpo están bien») (15/12 14:36, literal):
```
@Image1 is the contextual reference for every shot: same first-person view on the lap, same cream fluffy blanket, wooden tray, burgundy knit sleeves, short dark red nails, living room with the lit fir tree and the television switched on with the snowy Christmas house. @Image2 is only the exact design of the ice cream machine, do not use its grey background.

Vertical handheld iPhone video, first-person, fast and decisive real-life speed, hard cuts, every action already under way when the shot begins. The machine always stands on the tray in the centre with its 'EisWerk' sticker facing the camera and its single white handle on the right.

Shot 1, 0.0-2.2 s: the lid with its motor is off and out of frame. The machine is an open mug with a frosty silver inner bowl and one white mixing paddle standing in its centre. The left hand holds the body, the right hand pours thick white cream from the plain glass jug into the bowl in one quick stream.
Shot 2, 2.2-5.0 s: same view, bowl half full of cream. The right hand tips the open blue OREO packet over the bowl and shakes it: the whole packet empties, dark cookies and broken cookie pieces tumble out and drop into the cream with small splashes. The packet ends up empty.
Shot 3, 5.0-7.6 s: both hands press the lid onto the rim: transparent angular sides and white motor top with coloured sprinkles. The right index finger presses the cream oval switch. Through the transparent sides the paddle turns and the white cream thickens into ice cream speckled with black cookie crumbs.
Shot 4, 7.6-9.6 s: slightly closer. The right hand lifts the whole lid straight up and out of frame, revealing the bowl full to the rim of thick, creamy white soft ice cream swirled with black OREO crumbs and cookie chunks, two OREO cookies on top, like an Oreo McFlurry.
Shot 5, 9.6-12.0 s: the right hand pushes the metal spoon into the ice cream, scoops a big creamy spoonful with cookie pieces and lifts it up close to the camera; the full machine stays sharp behind it.

The sprinkles design, the sticker, the handle and the size of the machine stay identical in all shots. The ice cream stays inside the machine. One pair of hands, five fingers each, nothing passes through fingers. Sound: cream pouring, packet rustling, cookies dropping, motor hum, spoon. No speech, no music, no captions, no on-screen text.
```

El clip del congelador de ese mismo vídeo (4 s, start_image, aprobado) dice: «0.0-1.5 s: both hands grip the frosted ice cream machine… pull it quickly off the glass shelf straight out of the freezer towards the camera; loose ice crystals fall off and cold white mist rolls out… 1.5-4.0 s: the hands bring the machine close to the camera until it fills the centre of the frame… The machine is visibly frozen the whole time: white frost and fine ice crystals…».

**Ejemplo 4. Gancho 3-2-1, Seedance** (`docs/plustermaler-manual/prompts/clip1-b.txt`, método aprobado; extracto literal):
```
@Image1 is the exact first frame: the two supermarket employees, the grey blanket covering the pile and the shop aisle are already in the image and stay exactly as they are… Describe only what happens from there. @Image2 is the exact retail box that is hidden under the blanket…
One single continuous handheld phone shot, no cuts…
0–4 s: Both employees look into the lens… and say together, in German… exactly once: "Drei, zwei, eins… mal sehen, wie es rauskommt!" On each of the three numbers… they give the blanket one small playful tug upwards…; the blanket stays on and still hides everything.
4–6 s: Immediately after the last word, both lift the blanket up high and whip it away backwards in one fast movement… Underneath appears a neat block of many identical @Image2 boxes… it reaches only up to the employees' waists…
Audio: only their two voices saying that one German sentence once at the beginning, then the soft rustle of the fleece… They do not repeat the sentence… No music.
```

La versión «guardada de Codex» que él pegó el 09/12 (de BecherWacht 10, con 5 s) cambia esto:
- «Eins…» / «Zwei…» / «Drei…» los dicen las empleadas por turnos, y la sábana sube y baja en cada número;
- después, «Mal sehen, wie es geworden ist.», y entonces se quita la sábana;
- lleva «IMPORTANT: Every spoken line must be in perfectly fluent native German… No English at any point».

**Ejemplo 5. Réplica segundo a segundo de un gancho, Happy Wan 5 s** (17/12, n_N1b, con `image_references` h1c del fotograma 0,17 s y `video_references` de la referencia de 0 a 5 s):
```
Keep the pink EisWerk design exactly as in the image (shiny pink metallic foil gift wrap with the EisWerk logo; inside, the pink EisWerk ice cream maker with clear dome lid). Realistic iPhone footage, top-down, natural fast movements at real speed, no slow motion, no text, nobody speaks. Use the image as the very first frame and copy the reference video second by second from second 0: 0-1.7 s: two hands quickly roll pink lint rollers back and forth over the shiny pink gift…; 1.7-3.7 s: a hand with orange scissors cuts the foil diagonally corner to corner, making a big X across the top; 3.7-4.3 s: four hands grab the four flaps in the center and pull them open outward at once; 4.3-5 s: the flaps fold back and reveal a black gift box with a square cut-out window, and inside the window the pink EisWerk ice cream maker; the hands hold the corners.
```

**Réplica con Happy Wan, encabezado aprobado** (TaschenKniff pago y coche, 10/12):
```
Adapt Video 1 shot by shot: same seven shots, same cuts (1.2 s, 2.4 s, 3.2 s, 5.25 s, 7.9 s, 9.3 s), same first-person handheld camera, angles, framing and pacing. Change only what is listed; take nothing else from Video 1's places, people or products.
```
Le siguen el producto (Image 2 y la caja, Image 3) y una línea por toma: «Shot 1 (0-1.2 s): starts exactly on Image 1…».

**Formato del control** antes de lanzar (`plan.json` → `scripts/a-mano/revisar_plan.py`). Cada clip lleva:
- `papel` (gancho, cuerpo o cta);
- `accion_referencia` (segundos y acción);
- `dice` (lista de frases traducidas, literales también en el prompt);
- `generate_audio` (true si alguien habla);
- `fuente_cuerpo` (en los cuerpos, una URL de `cuerpo_competencia`).

El lanzador `lanzar_clips2.py plan.json clips.json` no lanza nada si el control falla. Formato de un trabajo:
```
{"name","model","prompt","dur","medias":[[role,file]]}
```

### 2.5 Montaje (ffmpeg y `montador/texto06b.py`)

- **Salida**: 1080×1920, 24 o 30 fps, libx264 crf 18, AAC 192k, `-movflags +faststart` (sin faststart el móvil no lo abría).
- **Clips**:
  - Se escalan con lanczos; si hace falta, Topaz a 1080p.
  - Cada tramo se recorta a la acción: **entra ya en movimiento**, nunca con la mano quieta (MuffelGrün 4: medio segundo fuera; Aldi McFlurry: el clip 2 desde 1,12 s).
  - Cada toma dura lo mismo que en la referencia o menos.
  - Los clips lentos se aceleran entre 1,25× y 1,7×.
  - Un Genjutsu completo va entero, sin recortes (119).
  - El script `ald/m.py` monta cada tramo como `(clip, inicio, fin, velocidad)` con `trim` + `setpts=(PTS-STARTPTS)/vel` + `concat`.
- **Rótulos**:
  - `T.Fuente(TikTok-Display-Medium.ttf)` y `T.render(FONT, líneas, 74)` dan un PNG de 886×318.
  - Overlay centrado en y=287 (x=97, o `(W-w)/2`).
  - Saltos de línea puestos a mano. Si una línea pasa de unos 866 px, `T.fit_size`.
  - **Nunca** un dibujo propio en Pillow: su queja del 17/12 fue por la letra de 62 px con trazo gordo.
  - Texto: el de la referencia de edición, **exacto** si él pasa una captura; si no, traducido y adaptado al alemán con su marca, conservando la estructura y los emojis que encajan.
  - Rótulo principal hasta el corte del penúltimo clip, y CTA en los 2 últimos.
  - Ejemplos de CTA: «Kommentiere „EisWerk“, wenn du auch eine willst! 🍦», «Kommentiere „EisWerk“ und ich schicke dir den Link 🎁» y «Details in der Bio 🔗».
- **Canción**:
  - Sale de la tabla `songs` (columna `data`):
    - id 1 = navideña 1, All I Want for Christmas;
    - id 3 y 27 = navideña 2, Last Christmas (drop medido en 17,4–17,74 s);
    - id 6 = navideña 3 (start 4750, drop 7100);
    - id 4 = teléfono rojo 1 (drop real 11,035 s);
    - id 5 = Rockin' Around;
    - id 37 = Mr. Grinch (drop 4610);
    - id 72 = Last Christmas, versión oficial (drop 17500).
  - **El drop cae en el corte donde aparece el producto o empieza la preparación**. Ejemplos: el segundo clip en BecherWacht 10, la aparición de la máquina en 108 y el tercer clip en McFlurry. Se consigue arrancando la canción en `drop − instante_del_corte`.
  - Si él lo pide, el cambio de clip va con un verso concreto («I gave you my heart», al segundo 19,707 de la canción).
  - Nunca en bucle; se usa la canción completa.
- **Audio**:
  - Si nadie habla, solo la canción y sin el sonido de la referencia (TaschenKniff pago y coche).
  - Si hablan en el clip, el audio nativo del clip va tal cual (×0,8–1) y la canción por debajo (0,18–0,35), subiendo cuando dejan de hablar.
  - En la etapa de Wan (MuffelGrün): canción ×2,6 y audio propio ×0,8.
  - En la de Happy Wan: canción a 0,9 y clip a 0,4–0,5 con `amix normalize=0`.
  - Final: `loudnorm=I=-14:TP=-1.5` y `aformat=channel_layouts=stereo`, más un fundido de 0,5 s al final.
- **Revisión antes de entregar**:
  - hoja de fotogramas del montaje al lado de la de la referencia;
  - transcripción del resultado (que las frases salgan en alemán y en su momento);
  - medir el drop y la sonoridad.

### 2.6 Descripción

- Va en un `descripcion.txt` al lado del vídeo, en alemán: una frase de gancho con emojis, otra de beneficio y el CTA de comentario.
- Lleva hashtags del producto, la temporada y la tienda. Ejemplo:
  > Weihnachts-Mädels, aufgepasst 🎄🍦 Selbstgemachtes Oreo-Eis zum Weihnachtsessen – in nur 20 Minuten mit der EisWerk… Kommentiere „EisWerk“, wenn du auch eine willst! 🍦 #eiswerk #eismaschine #oreoeis #weihnachten #weihnachtsessen #dessert #selbstgemacht #aldi
- Las de la cuenta que él usaba:
  - EisWerk: «Kommentiere „SANTA“ (o „EisWerk“) für mehr Infos 😍🍨❄️🎄#deutschland #icecream #geschenk #weihnachten».
  - HaarZauber: «Kommentiere „Haar“ für mehr Infos 😍🔗#haare #pflege #locken».
  - Inglés (IceMagia): «Comment “IceMagia” for more information 😍⚡🍨 #harrypotter…».

---

## 3. Correcciones y reglas que dio, con su caso de origen

| # | Regla (literal o casi) | Caso de origen |
|---|---|---|
| 1 | El gancho se replica **desde el segundo 0**, segundo a segundo; se añade al control («si añádelo») | EisWerk niña, 17/12 |
| 2 | Cada toma copia la acción y el ritmo de la referencia: «si… tiene lo de la bolsa tirándolo encima de la mesa», se tira; nada quieto ni a cámara lenta (acelerar 1,3–1,6×) | WimpernSchwung 4, 17/12; GrummelBall «tirando la bolsa a la mesa», 10/12 |
| 3 | El cuerpo se copia de los vídeos más virales de la competencia (`competitor_style_cache`), nunca se inventa | WimpernSchwung, 17/12 |
| 4 | Voz nativa en el clip («si es un video desde cero que controlas tú… pones el audio de una vez»); nunca ElevenLabs encima | WimpernSchwung 5, 17/12; EisWerk 77, 09/12 |
| 5 | Diálogo en el idioma del país, generado de nuevo como clip, no doblado | TaschenKniff FR/IT/EN, 11/12; EisWerk 110 «3,2,1 en inglés», 13/12 |
| 6 | El producto enseña su función: GrummelBall se mueve solo; TaschenKniff doblar → desdoblar → doblar → colgar en un segundo bolso | GrummelBall 10/12; TaschenKniff pago y coche 11/12 y 3-2-1 LV |
| 7 | La variante elegida en todo el vídeo; nunca inventar el producto (bol, máquina azul) | EisWerk culpa 11/12; EisWerk 2, 15/12 |
| 8 | Localización a Alemania: tienda pedida con sus logos y bolsas, banderas, € y matrículas | Happy Wan con Target y Costco, 10/12; TaschenKniff 34, bandera de EE. UU. |
| 9 | Calidad iPhone orgánica obligatoria; con Happy Wan decirlo en el prompt; «NOT AN AD» | GrummelBall y Lidl, 10/12 |
| 10 | Ganchos con sentido físico (la caja por la ventanilla lateral, nunca por el cristal) y no demasiado rápidos | McDonald's y Starbucks, 10/12 |
| 11 | 3-2-1 = imagen limpia y prompt guardado de Seedance, **nunca** con vídeo de referencia; prompt corto (unos 5 s) | TaschenKniff 3-2-1 y BecherWacht 10, 09–10/12 |
| 12 | Imagen antes del clip, siempre, también en «listo para subir» | TaschenKniff pago LV, 10/12 |
| 13 | La imagen aprobada es la única; no se generan más sin permiso. Un intento por generación; si hay un defecto, se pregunta antes de regenerar | BecherWacht 10 y TaschenKniff 3-2-1, 10/12 |
| 14 | Una imagen por sitio; no generar imágenes para tomas del mismo escenario | Café, 16/12 |
| 15 | Si usa la cámara en primera persona en la referencia (pagar), la imagen también va en primera persona | Pago LV, 10/12 |
| 16 | Drop de la canción en el corte donde aparece el producto o empieza la preparación; medirlo, no fiarse del guardado | BecherWacht 10, 108, McFlurry, torre |
| 17 | Canción desde el principio del gancho cuando él lo pide; nunca en bucle; solo su canción (quitar la de fondo de la referencia) | Torre 17/12; McDonald's 10/12; pago LV 11/12; 73 «canción limpia» |
| 18 | Con el gancho de Seedance hablado: su canción, la referencia baja y el gancho a su volumen | BecherWacht 6, 09/12 |
| 19 | Al cortar al destapar, pasar ya al siguiente clip; los clips entran en movimiento (unos 0,5 s fuera) | MuffelGrün 4, 07/12; Aldi McFlurry, 17/12 |
| 20 | CTA en los 2 últimos clips («Sí, siempre») | V74, 07/12 |
| 21 | Letra de siempre (`texto06b`, 74 px); si pasa una captura de texto, ese **texto exacto** | Aldi McFlurry v2 y v3, 17/12 |
| 22 | Rótulos de la edición de referencia, traducidos; nunca inventar «MARCA × PRODUCTO» | 117–119, 14/12; TaschenKniff 34, 16/12 |
| 23 | Un Genjutsu completo no se recorta | 119, 14/12 |
| 24 | Nada de bandas difuminadas que tapen media referencia | 09–10/12 |
| 25 | Quitar del montaje tomas sin sentido para el producto (batir a mano si la máquina bate) | Receta sofá, 11/12 |
| 26 | Duración pedida (14–15 s), no la de la referencia | Culpa, 11/12 |
| 27 | Marcas de terceros permitidas en orgánico (Lidl, Aldi, Starbucks, Grinch, LV) | Choque LV, 11/12 (ver nota) |
| 28 | Lo de enlaces pegados en el chat se hace a mano de principio a fin, no como lote | WimpernSchwung, 17/12 |
| 29 | Las réplicas con Wan nuevo llevan siempre fondos y personas distintos | 06/12 (`WAN_NEW_LOOK`) |
| 30 | Voz de ElevenLabs menos robótica (v4 o v3 con voces de la biblioteca) | 143, 17/12 (sin decidir) |

Nota sobre la regla 27: con el monograma LV en su bolso, el asistente se negó a generarlo por ser una marca registrada, y él lo rechazó con mucha furia. Es un punto que la app tendrá que resolver con él **[DUDOSO]**.

---

## 4. Decisiones que el asistente tomaba «a criterio» y que la app tendría que tomar sola

1. **Qué parte de la referencia es el gancho.**
   - Desde 0 s hasta la revelación del producto o el primer gran corte de escena. BecherWacht 10: gancho de 0 a 5,8 s, cuerpo desde 5,8 s. Niña: de 0 a 5,07 s.
   - Criterio aprobado: se copia entero desde 0 s. El error del 17/12 fue resumirlo.
2. **Cómo adaptar una referencia que no tiene nada que ver con el producto.**
   - Se conserva el **mecanismo** del gancho: soltar el café y girar la cámara a las cajas; pagar y recibir la caja; envolver y desenvolver un regalo; 3-2-1 con sábana; alguien entrega la caja; arrebatar el producto de las manos; tirar el helado comercial a la basura.
   - Se cambia el **objeto** por la caja o el producto suyo con su variante, y el **sitio** por el equivalente alemán (o la tienda que él nombre).
   - Detrás va el **cuerpo de siempre** del producto, no el de la referencia.
   - Ejemplos aprobados:
     - una receta de Thermomix → la receta con la EisWerk en el sofá;
     - el regalo de un vinilo → el regalo de la EisWerk con papel brillante de EisWerk;
     - un vaso Starbucks → BecherWacht en Starbucks;
     - un reel de bolsos de McDonald's → GrummelBall en el autoservicio.
3. **Qué receta o acción concreta.** Si él no la dice, una coherente con el producto y la temporada (vainilla casera con huevos y azúcar, Oreo, M&M's). Los ingredientes tienen que «tener sentido con un helado de vainilla casero para una máquina de helados».
4. **Cuántas tomas y cuánto dura cada una.**
   - Las de la referencia, con sus mismos segundos.
   - En desde cero, un clip de Happy Wan con 4–5 tomas descritas por segundos (12–15 s), o un clip por sitio.
   - Duración total: la de la referencia o la que él pida.
5. **Qué modelo** cuando él no lo dice:
   - 3-2-1 → Seedance;
   - desde cero → Happy Wan (desde el 10/12) o Wan 3.0 (MuffelGrün);
   - réplica sin voz → Genjutsu;
   - prueba barata → Muse 2.0.
   - start_image solo si el producto ya está tal cual en la imagen; si no, modo referencias.
6. **Qué imágenes generar y qué se adjunta a cada una.** Una por sitio: el fotograma de la referencia, la foto de la variante y su caja, avatares reales del país y fotos de Pinterest del sitio.
7. **Personas.**
   - Reales y del país, según el papel: trabajadoras de Aldi de 40 años, madre con niña de unos 9 años, mujer de 52 con canas para las pestañas.
   - Ropa y mano de la persona que graba: uñas rojo oscuro, mangas de punto.
   - Primera persona cuando la referencia lo es.
8. **Ambientación de temporada.** Navidad: árbol, luces, la tele encendida con «Kevin – Allein zu Haus» o el Grinch, cena con ganso.
9. **Qué texto y CTA poner.**
   - Traducir y adaptar el de la referencia (o de su referencia de edición) al alemán con su marca, con la palabra clave de comentario: «EisWerk», «TASCHE», «WIMPERN», «BALL».
   - Solo inventar si no hay texto.
   - Ejemplos aprobados de adaptación:
     - «Eis-FANS GEHEN NICHT, sie RENNEN zu Eis Fontanella» (desde «… RUN to Starbucks»);
     - «Weihnachts-Mädels, RENNT zu ALDI!»;
     - «JEDE Busy MOM braucht das zu Weihnachten…».
10. **Dónde arranca la canción y dónde caen los cortes.**
    - Drop medido en el corte del producto o de la preparación.
    - Cortes en los golpes (tempo de unos 150 en All I Want).
    - Volumen bajo en el gancho con voz y fuerte en el cuerpo.
11. **Qué recortar de cada clip.** El tramo quieto del principio, los fotogramas con defectos (una caja deformada al final o una jarra que aparece) y las tomas sin sentido.
12. **Arreglos sin regenerar.**
    - Recortar o encuadrar para tapar una segunda máscara o una tercera mano.
    - Recolorear (bolso marrón → gris topo; congelador salmón → rosa).
    - Cambiar una bandera.
    - Siempre se le dice el defecto y nunca se regenera sin su sí.
13. **Elegir la variante cuando no la dice** (por ejemplo, el gris en TaschenKniff Aldi). Es una suposición y hay que decírsela **[DUDOSO que él lo quiera así; mejor preguntar una vez]**.

---

### Puntos abiertos que afectan a la app

- WimpernSchwung 1–3: ¿se rehacen con el cuerpo de la competencia?
- Voz v4 o v3 de ElevenLabs para doblajes.
- El drop guardado está mal en varias canciones (4, 27 y 9380).
- EisWerk en Lidl (DeK3zWYxn3D): sin terminar.
- Cómo tratar el monograma LV.
- El control del «gancho segundo a segundo desde 0 s»: dijo «si añádelo». No he comprobado si ya está en main **[DUDOSO]**.
