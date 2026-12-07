---
name: aprobacion-imagenes
description: Qué imágenes iniciales (Nano Banana) aprobaría Emmanuel y cómo corregir las malas. Úsala al revisar o explicar una imagen de apertura antes de enseñársela, cuando la rechace sin texto o pregunte por qué una imagen no vale, o para redactar la corrección de «¿Qué corrijo?» en una línea. Es conocimiento, no aprobación automática.
---

<!-- Copia de cerebro-productos/aprobacion-imagenes.md (lo que sirve Muse con leer_cerebro). Si cambias una, cambia la otra. -->

# Aprobación de imágenes iniciales: qué aprobaría Emmanuel y qué corregir

Conocimiento sacado de **todas** las imágenes iniciales (Nano Banana) que Emmanuel ha aprobado y rechazado en PRINCIPAL
hasta el 07/12/2026. Se han revisado mirando las imágenes, no solo los textos. Sirve para anticipar si una imagen
pasaría su revisión y, si no, para escribir la corrección como la escribiría él en «¿Qué corrijo?».

**Es conocimiento y ayuda, no una regla nueva.** No cambia el flujo: la imagen la sigue aprobando él (regla 6 del
`CLAUDE.md`, «rechazar es corregir»). Nada de aquí autoriza a aprobar ni a rechazar imágenes de forma automática.
Para eso haría falta su orden expresa.

## Datos de partida (producción, solo lectura, 07/12/2026)

- 471 generaciones de imagen terminadas (`generations.kind` `frame` y `frame:N`) en 14 productos.
- 304 imágenes aprobadas por él (`videos.approved_frame_result_id` y `tramo_approvals`).
- 79 rechazos con motivo que no es del sistema (sin `Corrección automática: `). De ellos, unos 60 los escribió él. El
  resto son textos de los chats («Rehacer con las mismas indicaciones…», «Higgsfield bloqueó…», «Sistema: …»): se
  cuentan, pero no se toman como su voz.
- De 222 vídeos con imagen de apertura aprobada, **156 (70 %) se aprobaron a la primera**. El 30 % necesitó una o más
  correcciones.
- Tipos de rechazo (clasificación de `rejection_types`): producto 20, fondo 18, otro 18 (casi siempre «se ve
  falsa/IA»), avatar 9, encuadre 4, luz 4, bloqueo de Higgsfield 3, manos 1, rótulos 1, movimiento 1.
- Productos: EisWerk 144 generaciones, HaarZauber 82, ReifenGlanz 70, MuffelGrün 36, FalterPfote 34, KreuzKapuze 32,
  PlusterMaler 32, LamellenWandel 15, KlangVonDir 13 y otros con menos de 6.

## Lo que tienen en común las que aprueba

1. **Parece una foto real de iPhone de una persona normal**, no un anuncio: luz natural o de tienda, algo de ruido,
   encuadre de móvil, sin brillo «plástico» ni colores saturados. Las aprueba aunque no sean bonitas.
2. **Su producto, exacto y reconocible**: la misma forma y el mismo color de la variante elegida, y la caja real de su
   marca (EisWerk, PlusterMaler, HaarZauber, KinnRuhe…) con su logo legible. Nunca la caja de la competencia ni una
   caja de cartón marrón.
3. **La misma acción y composición que la referencia**: misma pose, distancia, número de personas y sitio de cada
   mano. Cambia el decorado, no la toma.
4. **Un sitio alemán con sentido y de la marca que pidió**: Lidl, Aldi, Action, dm, Sephora, Kaufland, calles de
   Berlín, una iglesia alemana, una oficina alemana. Limpio, ordenado y con decoración de Navidad en diciembre.
5. **Personas creíbles para su papel**: alemanas, del rango de edad de la referencia, con la ropa del oficio
   (dependiente de Lidl con su polo, oficinistas con ropa de oficina, monja con hábito) y, si la tarjeta lo pide, con
   el perfil exacto que pidió (mujer negra, hombres musulmanes…).
6. **En el salón navideño, la tele encendida** con una película o escena de Navidad, y su luz en la habitación.
7. **La nota de la tarjeta, cumplida a la letra** (es la causa de rechazo más fácil de evitar).

## Lista de revisión: ¿la aprobaría?

Contesta sí o no a cada punto. Con un solo «no» en los puntos 1 a 6, lo más probable es que la rechace.

1. **Producto**: ¿es su producto exacto (forma, piezas, asa, tapa, botón) y de la **variante elegida**, sin mezclarlo
   con el de la referencia? ¿Se ve bien iluminado y entero donde la referencia lo enseña?
2. **Caja y marca**: si sale una caja, una bolsa, un expositor, un camión o un cartel, ¿lleva su caja real y su logo
   (no el de la competencia, ni cartón marrón liso, ni un nombre inventado)?
3. **Nota de la tarjeta**: ¿se ha hecho todo lo que pide la nota (tienda concreta, tipo de persona, objetos, colores,
   «que lleve la capucha puesta»…)? Repasar frase por frase.
4. **Realismo**: ¿pasaría por una foto de iPhone? Fuera: aspecto de IA, de Photoshop o de Canva, piel o colores
   plásticos, objetos pegados encima sin integrar la luz, perspectivas imposibles (camas en el techo, calles
   deformes), producto flotando.
5. **Sitio**: ¿es el mismo TIPO de sitio que la toma de la referencia (nevera → nevera, encimera → encimera,
   escaleras → escaleras), localizado en Alemania y de la tienda que se pidió? ¿Es un súper limpio y luminoso, no un
   bazar chino sucio y amarillento? ¿Tiene decoración de Navidad si la referencia o la temporada la piden?
6. **Personas**: ¿mismo número y misma colocación que la referencia? ¿Son alemanas y de la edad adecuada? ¿Visten
   según su papel? ¿Están bien apoyadas en el suelo, con las manos y los dedos bien formados y sin manos de más?
   ¿Son personas y fondo distintos a los de la referencia (cuando se replica no se copian las caras)?
7. **Composición**: ¿mismo encuadre y distancia que la referencia (ni demasiado lejos ni demasiado cerca)? ¿Están las
   personas en la misma fila u orden, y el producto en el mismo sitio (debajo del regalo, bajo el árbol…)?
8. **Salón navideño**: si hay tele, ¿está encendida con El Grinch, Solo en casa o una escena navideña? (Si se teme un
   bloqueo de Higgsfield: escena navideña sin personas.)
9. **Lo que él subió**: si subió una imagen de entorno, ¿se ve que el fondo es su imagen, con todos sus objetos (el
   peluche, la pantalla…)?
10. **Riesgo de bloqueo**: ¿hay cuadros, pósters o pantallas con una persona o una figura reconocible que puedan hacer
    que Higgsfield bloquee el clip? (Ha pasado 3 veces.)
11. **Rótulos y logos del sitio**: los de tiendas y marcas de terceros (Aldi, Lidl, Action) se conservan y se ven
    (orden del 25/11/2026). Solo se cambia la marca del producto que se vende.

## Fallo → corrección (escrita como él, en una línea, para «¿Qué corrijo?»)

| Fallo que se ve | Corrección para «¿Qué corrijo?» |
| --- | --- |
| El aparato no es su producto o se parece a otro | El aparato tiene que ser exactamente el de la foto de mi producto: misma forma, asa, tapa y botón, nada inventado. |
| Sale otra variante o el color de la referencia | El producto tiene que ser de la variante que elegí (p. ej., azul turquesa) en toda la imagen; ni el color ni el producto de la referencia. |
| La caja es de la competencia, inventada o de cartón marrón | Las cajas tienen que ser la caja real de mi producto de la foto de embalaje, con el logo de <MARCA> bien legible; nunca cartón marrón liso ni otra marca. |
| Se conserva el logo de la competencia (Puff Draw…) | Quita el logo de la competencia y pon el de <MARCA> en el mismo sitio. |
| Un objeto clave sin marca (camión, bolsa, manta, expositor) | Pon el logo de <MARCA> grande en el <objeto>, con diseño de la marca y que tenga que ver con el producto. |
| Aspecto de IA, de Photoshop o plástico | Que parezca una foto orgánica hecha con un iPhone, natural y real como la referencia; nada de colores saturados ni aspecto de IA. |
| Luz mal integrada u oscura | Más luz natural; el producto bien iluminado e integrado con la luz de la escena. |
| Tienda equivocada o genérica | El fondo tiene que ser el interior real de <Lidl/Aldi/Action/dm/Sephora> en Alemania, no un supermercado cualquiera. |
| Bazar chino, sucio o amarillento | Un supermercado limpio y luminoso por dentro con decoración navideña bonita, nunca un bazar chino. |
| Cambió el tipo de sitio de la toma | Tiene que pasar en el mismo sitio que la referencia: <en la encimera de una cocina / bajo el árbol / bajando unas escaleras>. |
| Fondo o personas iguales a la referencia | Cambia los avatares y el fondo por otros distintos a la referencia, conservando la pose y la acción. |
| Sin ambiente navideño | El fondo tiene que tener decoración navideña. |
| Tele apagada o con chimenea en el salón navideño | La tele tiene que estar encendida con El Grinch (o una escena navideña sin personas). |
| Personas que no son alemanas o de otra edad | Cambia los avatares por personas alemanas del mismo rango de edad que la referencia. |
| No se cumplió el perfil pedido | Las personas tienen que ser <lo que pide la nota: una mujer negra / tres hombres musulmanes>, tal como dice la tarjeta. |
| Ropa sin sentido para el papel | Que tengan sentido: <oficinistas con ropa de oficina>, nadie con <casco o maillot>. |
| Persona demasiado lejos o mal colocada | Acerca a <la dependienta> como en la referencia / ponlas en fila como en la referencia. |
| Mano deforme, manos de más o mal apoyada | Rehaz la imagen con las manos bien formadas (cinco dedos) y la persona bien apoyada en el suelo; ninguna mano de más. |
| El producto no está donde en la referencia | El producto tiene que estar <debajo del regalo / bajo el árbol> como en la imagen de referencia. |
| Calles o edificios deformes, perspectiva imposible | Que tenga sentido: calles de Berlín reales y rectas y la ropa bien puesta (capucha puesta). |
| Se perdió algo que él pidió antes | Conserva <las banderas LGTBQ+ del fondo> que ya te pedí, y además <lo nuevo>. |
| No se usó la imagen de entorno que subió | Usa mi imagen de referencia tal cual, con todos sus objetos; no busques en Pinterest. |
| Riesgo de bloqueo por cuadro o persona en pantalla | Ningún cuadro ni foto con personas; la tele con una escena navideña sin personas. |
| Datáfono, tarjeta u objetos que no parecen reales | El datáfono y la tarjeta tienen que tener forma real; que no se vea falsa. |

## Ejemplos reales (rechazada → aprobada)

Enlaces a las imágenes en el almacén de Higgsfield. «L» es el lote y «r» la ronda.

### Producto y caja

- **EisWerk v224 (L41)**: r2 [rechazada](https://d8j0ntlcm91z4.cloudfront.net/user_3MnYeEfs4zvaEvsE7EcpSx2JtF3/hf_20261204_071245_81e36617-1533-450f-be7a-3fca0233a5da.png): su caja, pero en cartón kraft con el aparato en dibujo («se ve
  asquerosamente falso»). r3 [aprobada](https://d8j0ntlcm91z4.cloudfront.net/user_3MnYeEfs4zvaEvsE7EcpSx2JtF3/hf_20261204_074941_614ca935-9a75-409e-ad7b-c8ed1f1362cb.png): la caja real a color con la máquina turquesa, en un estante de tienda.
- **EisWerk v165 (L18)**: r1 [rechazada](https://d8j0ntlcm91z4.cloudfront.net/user_3MnYeEfs4zvaEvsE7EcpSx2JtF3/hf_20261129_221950_5a4d1e86-e1ef-4577-9bf6-4f4139b372e1.png): parece Photoshop y la caja no es la suya. r2 [rechazada](https://d8j0ntlcm91z4.cloudfront.net/user_3MnYeEfs4zvaEvsE7EcpSx2JtF3/hf_20261129_222629_d86a3fe5-7613-486a-9334-cf0babdc1c6b.png): la
  caja ya está bien, pero la tienda es amarilla y apagada («bazar chino»). r3 [aprobada](https://d8j0ntlcm91z4.cloudfront.net/user_3MnYeEfs4zvaEvsE7EcpSx2JtF3/hf_20261129_223130_871e5609-2eac-48de-86d1-838c1c7db4de.png): pirámide de cajas
  EisWerk en un súper limpio con Navidad.
- **EisWerk v167 (L20)**: r1 [rechazada](https://d8j0ntlcm91z4.cloudfront.net/user_3MnYeEfs4zvaEvsE7EcpSx2JtF3/hf_20261130_092515_76d81f04-e48a-4f9c-a312-f89b73f61b0b.png): se conservó el expositor de la competencia («PUFF DRAW») en un súper
  sucio. r2 [aprobada](https://d8j0ntlcm91z4.cloudfront.net/user_3MnYeEfs4zvaEvsE7EcpSx2JtF3/hf_20261130_102547_1f9a55c9-3a3d-4463-a17a-8d182ba77b53.png): mismo palé con «EisWerk» y sus cajas, en Action.
- **EisWerk v243 (L43)**: r1 [rechazada](https://d8j0ntlcm91z4.cloudfront.net/user_3MnYeEfs4zvaEvsE7EcpSx2JtF3/hf_20261205_002643_5ce6b4a1-9d08-4394-9c31-e4729dcdb9c8.png): cajas de cartón marrón en el carro. r2 [aprobada](https://d8j0ntlcm91z4.cloudfront.net/user_3MnYeEfs4zvaEvsE7EcpSx2JtF3/hf_20261205_011837_05a04b0b-3c61-47f5-8b78-e805e485ee36.png): la caja
  blanca a color con la máquina turquesa, en un pasillo navideño.
- **PlusterMaler v257 (L47)**: r1 [rechazada](https://d8j0ntlcm91z4.cloudfront.net/user_3MnYeEfs4zvaEvsE7EcpSx2JtF3/hf_20261205_035016_d5fb6bac-1571-4ad5-b197-180afed56364.png): caja kraft con un «PlusterMaler» inventado. r2
  [aprobada](https://d8j0ntlcm91z4.cloudfront.net/user_3MnYeEfs4zvaEvsE7EcpSx2JtF3/hf_20261205_040318_08ad566a-0737-4786-918b-a108b16596f9.png): la caja crema con el logo redondo de nubes de colores.
- **PlusterMaler v213 (L39)**: r1 [rechazada](https://d8j0ntlcm91z4.cloudfront.net/user_3MnYeEfs4zvaEvsE7EcpSx2JtF3/hf_20261203_175039_bd903c30-48a0-42df-bfe6-233a8ef8ce12.png): cajas blancas genéricas. r2 [rechazada](https://d8j0ntlcm91z4.cloudfront.net/user_3MnYeEfs4zvaEvsE7EcpSx2JtF3/hf_20261203_212835_bdc0daac-0558-4bad-8e75-8b2f366f4055.png): cajas con un
  diseño inventado («las cajas tienen que ser las de PlusterMaler»).
- **HaarZauber v171 (L21)**: r2 [rechazada](https://d8j0ntlcm91z4.cloudfront.net/user_3MnYeEfs4zvaEvsE7EcpSx2JtF3/hf_20261130_125548_71d707fe-5aa8-42c3-b359-c78fa5e4adfb.png): caja de la competencia («Sleeka»). r3 [aprobada](https://d8j0ntlcm91z4.cloudfront.net/user_3MnYeEfs4zvaEvsE7EcpSx2JtF3/hf_20261130_170835_a34b61ae-fbe4-4d33-bad3-972223130da8.png): caja
  HaarZauber.
- **EisWerk v283 (L55)**: r1 [rechazada](https://d8j0ntlcm91z4.cloudfront.net/user_3MnYeEfs4zvaEvsE7EcpSx2JtF3/hf_20261207_001837_a7b1bcf8-bcdf-4922-a794-bef324f09030.png): bolsa roja genérica con un logo pequeño. r2 [aprobada](https://d8j0ntlcm91z4.cloudfront.net/user_3MnYeEfs4zvaEvsE7EcpSx2JtF3/hf_20261207_014519_a0bbe51b-ba11-4a51-b51f-4ee400911cb3.png):
  bolsa entera con la marca EisWerk y dibujos de helado.
- **EisWerk v284 (L55)**: r1 [rechazada](https://d8j0ntlcm91z4.cloudfront.net/user_3MnYeEfs4zvaEvsE7EcpSx2JtF3/hf_20261207_001006_e69276db-d0c9-4d61-bca8-49fe830096a2.png): camión rosa sin marca. r2 [aprobada](https://d8j0ntlcm91z4.cloudfront.net/user_3MnYeEfs4zvaEvsE7EcpSx2JtF3/hf_20261207_014615_40372651-16c4-495c-9e87-a58b54743e81.png): el mismo camión con el
  logo de EisWerk.
- **EisWerk v39 (L10)** y **v71 (L12)**: r1 [rechazada](https://d8j0ntlcm91z4.cloudfront.net/user_3K2PXlowqZBlWpF8Twpyltbd8YU/hf_20261125_042956_0a5631b5-7afc-48cd-9f1d-7eda21b2772f.png): un bol cualquiera, no la máquina. r2
  [aprobada](https://d8j0ntlcm91z4.cloudfront.net/user_3K2PXlowqZBlWpF8Twpyltbd8YU/hf_20261125_144100_abd904c6-2f85-469c-959a-ec240b0182c4.png). En v71, r1 [rechazada](https://d8j0ntlcm91z4.cloudfront.net/user_3K2PXlowqZBlWpF8Twpyltbd8YU/hf_20261126_211019_715bbd0d-34a0-46cd-9967-bbd8bd76c983.png) era la máquina rosa con la variante azul elegida y no estaba bajo el
  regalo; r3 [aprobada](https://d8j0ntlcm91z4.cloudfront.net/user_3K2PXlowqZBlWpF8Twpyltbd8YU/hf_20261126_212334_96f2b268-d947-44fa-aca4-c793dff0db8b.png): la máquina azul junto a los regalos, con la tele encendida.
- **EisWerk v187 (L32)**: r1 [rechazada](https://d8j0ntlcm91z4.cloudfront.net/user_3MnYeEfs4zvaEvsE7EcpSx2JtF3/hf_20261201_001154_35aacde5-ddea-4307-af69-6b06dc5019de.png): faltaba la manta que tapa el producto. r2 [rechazada](https://d8j0ntlcm91z4.cloudfront.net/user_3MnYeEfs4zvaEvsE7EcpSx2JtF3/hf_20261201_002028_03a9ad3c-f8da-4d8a-87b9-ad419354865c.png): una
  manta de monstruos sin relación con la marca («el diseño de la manta tiene que ver con EisWerk»).

### Realismo («se ve falsa»)

- **EisWerk v91 (L14)**: r1 [rechazada](https://d8j0ntlcm91z4.cloudfront.net/user_3K2PXlowqZBlWpF8Twpyltbd8YU/hf_20261128_043659_74bc8fc0-276f-425f-a3fd-d5bd7d40ab34.png): cocina de catálogo, demasiado perfecta. r3 [aprobada](https://d8j0ntlcm91z4.cloudfront.net/user_3K2PXlowqZBlWpF8Twpyltbd8YU/hf_20261128_050748_5edfec87-145c-462e-b431-7e307de590bc.png):
  primer plano del bol lleno, cocina normal, aspecto de iPhone.
- **EisWerk v41 (L10)**: r1 [rechazada](https://d8j0ntlcm91z4.cloudfront.net/user_3K2PXlowqZBlWpF8Twpyltbd8YU/hf_20261125_043007_fcc5ef7c-37a3-4931-81e1-d5f4c355f489.png): la máquina pegada encima, sin integrar la luz. r2 [rechazada](https://d8j0ntlcm91z4.cloudfront.net/user_3K2PXlowqZBlWpF8Twpyltbd8YU/hf_20261125_144135_1d7fc161-01a8-4a8a-b53c-495433397364.png):
  «parece hecha en Canva».
- **EisWerk v184 (L32)**: r1 [rechazada](https://d8j0ntlcm91z4.cloudfront.net/user_3MnYeEfs4zvaEvsE7EcpSx2JtF3/hf_20261201_001133_dce4270c-0f5d-4eb9-a742-0c398e15f68d.png): nevera de anuncio americano. r2 [aprobada](https://d8j0ntlcm91z4.cloudfront.net/user_3MnYeEfs4zvaEvsE7EcpSx2JtF3/hf_20261201_002137_caee5eb0-7451-48d2-a9db-39972dbb72e0.png): nevera alemana
  real (Vitafit, huevos), con la mano sujetando el bol.
- **EisWerk v195 (L36)**: r1 [rechazada](https://d8j0ntlcm91z4.cloudfront.net/user_3MnYeEfs4zvaEvsE7EcpSx2JtF3/hf_20261201_204528_dada5a08-f522-4637-a61c-5fbc994075a8.png): colores saturados y plásticos. r2 [aprobada](https://d8j0ntlcm91z4.cloudfront.net/user_3MnYeEfs4zvaEvsE7EcpSx2JtF3/hf_20261201_205116_798fc313-1412-4735-a1a9-fb714905e526.png): Lidl natural,
  la manta tapando el expositor.
- **HaarZauber v74 (L12)**: r1 [rechazada](https://d8j0ntlcm91z4.cloudfront.net/user_3K2PXlowqZBlWpF8Twpyltbd8YU/hf_20261126_211047_76a34594-37f6-4118-be7b-160836795e24.png): datáfono y tarjeta irreales. r2 [aprobada](https://d8j0ntlcm91z4.cloudfront.net/user_3K2PXlowqZBlWpF8Twpyltbd8YU/hf_20261126_211755_57fec567-752d-4de9-bffa-198d94c28ed1.png): Sephora real,
  datáfono de verdad.

### Sitio y tienda

- **EisWerk v183 (L32)**: r1 [rechazada](https://d8j0ntlcm91z4.cloudfront.net/user_3MnYeEfs4zvaEvsE7EcpSx2JtF3/hf_20261201_001126_16aa5b08-4d65-4aa0-9b42-cca8fb022b74.png): Kaufland con Capri-Sun, sin Navidad. r2 [rechazada](https://d8j0ntlcm91z4.cloudfront.net/user_3MnYeEfs4zvaEvsE7EcpSx2JtF3/hf_20261201_002130_69b0b4c5-a31c-411d-9565-cf0db0651a41.png): bazar.
  r3 [aprobada](https://d8j0ntlcm91z4.cloudfront.net/user_3MnYeEfs4zvaEvsE7EcpSx2JtF3/hf_20261201_011927_554fabab-7f9e-4fbf-82ef-2fb757032a2c.png): Action con decoración navideña y las cajas EisWerk.
- **HaarZauber v15 (L6)**: r1 [rechazada](https://d8j0ntlcm91z4.cloudfront.net/user_3K2PXlowqZBlWpF8Twpyltbd8YU/hf_20261124_014415_b358ca1d-a73b-4718-b801-aa4da8caf6e2.png): almacén mayorista cualquiera. r2 [aprobada](https://d8j0ntlcm91z4.cloudfront.net/user_3K2PXlowqZBlWpF8Twpyltbd8YU/hf_20261124_021629_50b9759f-72e0-431c-bda8-7f92181fe8bf.png): pasillo de
  belleza de un súper alemán («Schönheit & Pflege»).
- **EisWerk v42 (L10)**: r1 [rechazada](https://d8j0ntlcm91z4.cloudfront.net/user_3K2PXlowqZBlWpF8Twpyltbd8YU/hf_20261125_043011_5f17e4f3-cd88-4528-bddd-17ec7adb6748.png): delante de la nevera, cuando la referencia era la encimera. r2
  [aprobada](https://d8j0ntlcm91z4.cloudfront.net/user_3K2PXlowqZBlWpF8Twpyltbd8YU/hf_20261125_144315_65c3c31c-46fd-4f4a-8dcc-d70a27a75412.png): encimera de cocina con luz de ventana.
- **KreuzKapuze v83 (L13)**: r1 [rechazada](https://d8j0ntlcm91z4.cloudfront.net/user_3K2PXlowqZBlWpF8Twpyltbd8YU/hf_20261126_220415_ab2a6e57-e045-40af-92cd-1d8e2f41fb5d.png): sin escaleras. r2 [rechazada](https://d8j0ntlcm91z4.cloudfront.net/user_3K2PXlowqZBlWpF8Twpyltbd8YU/hf_20261126_221016_df71e5f0-a78d-4b24-bda3-490c28a083f8.png): escaleras en una calle sin
  iglesia. r3 [aprobada](https://d8j0ntlcm91z4.cloudfront.net/user_3K2PXlowqZBlWpF8Twpyltbd8YU/hf_20261126_231223_d198990b-899c-4110-af3a-9e111954583a.png): bajando las escaleras de una iglesia alemana de ladrillo.
- **PlusterMaler v207 (L38)**: r1 [rechazada](https://d8j0ntlcm91z4.cloudfront.net/user_3MnYeEfs4zvaEvsE7EcpSx2JtF3/hf_20261201_211525_dac1da85-fb3f-4a55-a1d9-8ffd7ca41b61.png): la mujer no está bien apoyada al agacharse. r2
  [aprobada](https://d8j0ntlcm91z4.cloudfront.net/user_3MnYeEfs4zvaEvsE7EcpSx2JtF3/hf_20261201_212829_358077e9-8b04-4ee6-8033-b5594797c404.png): agachada de verdad en un pasillo navideño de Action.
- **EisWerk v37 (L10)**: r1 [rechazada](https://d8j0ntlcm91z4.cloudfront.net/user_3K2PXlowqZBlWpF8Twpyltbd8YU/hf_20261125_042944_0e4e92a7-0887-470c-a9d2-9185d3256b8d.png): perdió el logo de Aldi del fondo. r2 [aprobada](https://d8j0ntlcm91z4.cloudfront.net/user_3K2PXlowqZBlWpF8Twpyltbd8YU/hf_20261125_144632_7daa0125-5e0f-45f9-9172-3a53445255bc.png): Aldi visible.

### Personas y composición

- **HaarZauber v116 (L15)**: la nota pedía «avatar negra». r1 [rechazada](https://d8j0ntlcm91z4.cloudfront.net/user_3K2PXlowqZBlWpF8Twpyltbd8YU/hf_20261129_085049_2f1177c7-18fa-4596-82cb-afa2ee4bc5c6.png): mujer blanca. r2 [aprobada](https://d8j0ntlcm91z4.cloudfront.net/user_3K2PXlowqZBlWpF8Twpyltbd8YU/hf_20261129_110522_dbc3fb3e-671b-4555-982f-fb2297afebc6.png).
- **KreuzKapuze v122 (L15)**: la nota pedía que los 3 hombres fueran musulmanes. r1 [rechazada](https://d8j0ntlcm91z4.cloudfront.net/user_3K2PXlowqZBlWpF8Twpyltbd8YU/hf_20261129_085120_1b1bf021-4ff1-42de-9df2-332e19bad0b3.png).
- **KlangVonDir v223**: r1 [rechazada](https://d8j0ntlcm91z4.cloudfront.net/user_3MnYeEfs4zvaEvsE7EcpSx2JtF3/hf_20261204_030823_a2643040-fcda-44db-ad8c-b6822f32df43.png): avatares no alemanes. r2 [aprobada](https://d8j0ntlcm91z4.cloudfront.net/user_3MnYeEfs4zvaEvsE7EcpSx2JtF3/hf_20261204_050023_945c2e70-5602-4065-883e-a5f24808012f.png): alemanes de la misma edad.
- **MuffelGrün v277 (L53)**: r3 [rechazada](https://d8j0ntlcm91z4.cloudfront.net/user_3MnYeEfs4zvaEvsE7EcpSx2JtF3/hf_20261206_042014_a21de9f7-e31b-4107-b050-cbaaa0d18fe1.png): oficina genérica. r5 [aprobada](https://d8j0ntlcm91z4.cloudfront.net/user_3MnYeEfs4zvaEvsE7EcpSx2JtF3/hf_20261207_010712_5236de70-d748-498e-8b26-96d145948893.png): oficina alemana con
  decoración navideña y oficinistas con ropa de oficina.
- **EisWerk v115 (L15)**: r1 [rechazada](https://d8j0ntlcm91z4.cloudfront.net/user_3K2PXlowqZBlWpF8Twpyltbd8YU/hf_20261129_085044_19db3626-5ec9-4c36-9d40-b9cf1d8bf5dc.png) y r4 [rechazada](https://d8j0ntlcm91z4.cloudfront.net/user_3K2PXlowqZBlWpF8Twpyltbd8YU/hf_20261129_113838_d4b00cc6-34c4-4516-b153-e3ab2acb80f1.png): mismas personas y mismo almacén que la
  referencia («cambia los avatares y el fondo»).
- **KreuzKapuze v54 (L10)**: r1 [rechazada](https://d8j0ntlcm91z4.cloudfront.net/user_3K2PXlowqZBlWpF8Twpyltbd8YU/hf_20261125_043624_d485308a-3160-40c1-9b7d-5c7e6172ade0.png), r2 [rechazada](https://d8j0ntlcm91z4.cloudfront.net/user_3K2PXlowqZBlWpF8Twpyltbd8YU/hf_20261125_045135_934b8ec2-0034-4266-b3e1-a60f5110cb49.png) y r3 [rechazada](https://d8j0ntlcm91z4.cloudfront.net/user_3K2PXlowqZBlWpF8Twpyltbd8YU/hf_20261125_143422_f99c2604-e080-4940-96ff-34ebb8e853af.png): capucha quitada,
  calles deformes y las banderas que pidió perdidas en la ronda siguiente.
- **PlusterMaler v258 (L47)**: r1 [rechazada](https://d8j0ntlcm91z4.cloudfront.net/user_3MnYeEfs4zvaEvsE7EcpSx2JtF3/hf_20261205_012638_d52b51d6-bf32-4fac-ab12-152f5b618e6b.png): mano deforme. r2 [aprobada](https://d8j0ntlcm91z4.cloudfront.net/user_3MnYeEfs4zvaEvsE7EcpSx2JtF3/hf_20261205_031512_17542356-a99a-438b-95a9-7508c8bb43a8.png).
- **EisWerk v113 (L15)**: r1 [rechazada](https://d8j0ntlcm91z4.cloudfront.net/user_3K2PXlowqZBlWpF8Twpyltbd8YU/hf_20261129_085037_2e09cd36-77bd-4d3e-a47b-3871fc5524d9.png): dos manos de más y el fondo sin cambiar.

### Salón navideño y lo que él subió

- **EisWerk v60 (L11)**: r1 [rechazada](https://d8j0ntlcm91z4.cloudfront.net/user_3K2PXlowqZBlWpF8Twpyltbd8YU/hf_20261126_000838_b5c3613c-0b41-48b2-a75d-b7bf2b8ad43b.png): tele con chimenea y la variante mal. r2 [aprobada](https://d8j0ntlcm91z4.cloudfront.net/user_3K2PXlowqZBlWpF8Twpyltbd8YU/hf_20261126_002432_97403716-eacc-4371-9c67-7e26d579f4ff.png): El Grinch
  en la tele y la máquina correcta.
- **PlusterMaler v241 (L42)**: r2 [rechazada](https://d8j0ntlcm91z4.cloudfront.net/user_3MnYeEfs4zvaEvsE7EcpSx2JtF3/hf_20261205_204425_1eeed80a-2197-40f5-95bc-f9b619cdc0a1.png): persona en la tele (riesgo de bloqueo). r3
  [aprobada](https://d8j0ntlcm91z4.cloudfront.net/user_3MnYeEfs4zvaEvsE7EcpSx2JtF3/hf_20261205_205226_2a1976d6-fa58-420f-9b46-d4b07e15058c.png): pueblo nevado sin personas en la tele, caja PlusterMaler y bandera alemana.
- **EisWerk v35 (L10)**: r1 [rechazada](https://d8j0ntlcm91z4.cloudfront.net/user_3K2PXlowqZBlWpF8Twpyltbd8YU/hf_20261125_042931_a757bacd-70c3-42e1-b449-5a7da9a35f1f.png): no usó su imagen de entorno. r3 [rechazada](https://d8j0ntlcm91z4.cloudfront.net/user_3K2PXlowqZBlWpF8Twpyltbd8YU/hf_20261125_142553_762a7d7a-ebee-4a1a-8d6d-bab36dcd692d.png): sin el peluche.
  r4 [aprobada](https://d8j0ntlcm91z4.cloudfront.net/user_3K2PXlowqZBlWpF8Twpyltbd8YU/hf_20261125_151733_2d2a857f-79af-4d61-8167-8b2b5e0cf0e1.png): su salón con todos sus objetos.
- **FalterPfote v6 (L4)**: r1 [rechazada](https://d8j0ntlcm91z4.cloudfront.net/user_3K2PXlowqZBlWpF8Twpyltbd8YU/hf_20261123_163612_f4d0cda8-4ba7-4fe8-9168-7fee27ae185a.png): alas de fuego, no su producto. r6 [aprobada](https://d8j0ntlcm91z4.cloudfront.net/user_3K2PXlowqZBlWpF8Twpyltbd8YU/hf_20261123_171720_a0cf828e-aac8-498e-ba40-7cf395bfd6b0.png): sus alas de
  mariposa luminosas.

### Aprobadas a la primera (muestra por producto)

- EisWerk: [v12](https://d8j0ntlcm91z4.cloudfront.net/user_3K2PXlowqZBlWpF8Twpyltbd8YU/hf_20261124_014350_09642f2f-b763-49ee-b9c4-a4ff0a1b2f89.png), [v14](https://d8j0ntlcm91z4.cloudfront.net/user_3K2PXlowqZBlWpF8Twpyltbd8YU/hf_20261124_014406_7b8f94a3-d7ed-4f79-92cf-2f315769406b.png), [v227](https://d8j0ntlcm91z4.cloudfront.net/user_3MnYeEfs4zvaEvsE7EcpSx2JtF3/hf_20261204_085341_e64247c9-a9c0-41f6-92f1-fa8c28e23a50.png), [v228](https://d8j0ntlcm91z4.cloudfront.net/user_3MnYeEfs4zvaEvsE7EcpSx2JtF3/hf_20261204_140426_92cbe9f0-95a6-4ff0-9da7-58cc3392b56b.png), [v38](https://d8j0ntlcm91z4.cloudfront.net/user_3K2PXlowqZBlWpF8Twpyltbd8YU/hf_20261125_042951_fe79704c-ed3c-4953-8af2-63fc56690bfc.png).
- HaarZauber: [v275 dm](https://d8j0ntlcm91z4.cloudfront.net/user_3MnYeEfs4zvaEvsE7EcpSx2JtF3/hf_20261206_034418_74cfba2f-333a-4a8b-a8b8-d70122b29573.png), [v201 dm](https://d8j0ntlcm91z4.cloudfront.net/user_3MnYeEfs4zvaEvsE7EcpSx2JtF3/hf_20261201_215027_cbf041d1-44ac-4e16-8c25-4f07cf60b6fb.png), [v170 Action](https://d8j0ntlcm91z4.cloudfront.net/user_3MnYeEfs4zvaEvsE7EcpSx2JtF3/hf_20261130_095022_b70ddbee-f593-4b89-b130-f850fdf8c387.png).
- ReifenGlanz: [v107](https://d8j0ntlcm91z4.cloudfront.net/user_3K2PXlowqZBlWpF8Twpyltbd8YU/hf_20261128_043908_948f5c1d-bd2f-4d88-9c77-9ac770728a1f.png), [v125](https://d8j0ntlcm91z4.cloudfront.net/user_3K2PXlowqZBlWpF8Twpyltbd8YU/hf_20261129_085228_c3d98301-0122-4f67-bf21-f4399cc1e455.png), [v253](https://d8j0ntlcm91z4.cloudfront.net/user_3MnYeEfs4zvaEvsE7EcpSx2JtF3/hf_20261205_005731_1004ee26-408f-4b90-be3d-6823e4556c6b.png).
- KreuzKapuze: [v121](https://d8j0ntlcm91z4.cloudfront.net/user_3K2PXlowqZBlWpF8Twpyltbd8YU/hf_20261129_085115_86f56fae-fd7f-468a-bb93-cfc99e70e4fa.png), [v23](https://d8j0ntlcm91z4.cloudfront.net/user_3K2PXlowqZBlWpF8Twpyltbd8YU/hf_20261124_141214_4d3af67d-8afa-4673-ac6b-1bccfb280c37.png).
- MuffelGrün: [v276](https://d8j0ntlcm91z4.cloudfront.net/user_3MnYeEfs4zvaEvsE7EcpSx2JtF3/hf_20261206_034525_d47c1a09-9d3a-4ec6-88b9-4092bae4c465.png), [v278](https://d8j0ntlcm91z4.cloudfront.net/user_3MnYeEfs4zvaEvsE7EcpSx2JtF3/hf_20261206_034716_aa8657aa-da86-43d5-9df7-5f2bb4cfd7c1.png).
- PlusterMaler: [v214](https://d8j0ntlcm91z4.cloudfront.net/user_3MnYeEfs4zvaEvsE7EcpSx2JtF3/hf_20261203_054445_bfd5f1e8-a4c9-48e2-9533-c512bc769986.png), [v235](https://d8j0ntlcm91z4.cloudfront.net/user_3MnYeEfs4zvaEvsE7EcpSx2JtF3/hf_20261204_071637_262f31e5-2b79-4e14-a09d-38a827d53270.png), [v260 Action](https://d8j0ntlcm91z4.cloudfront.net/user_3MnYeEfs4zvaEvsE7EcpSx2JtF3/hf_20261205_012942_b37e6480-9e90-4143-9369-81b695859253.png).
- KinnRuhe: [v128](https://d8j0ntlcm91z4.cloudfront.net/user_3K2PXlowqZBlWpF8Twpyltbd8YU/hf_20261129_085244_56475934-aaec-4f11-80c9-f9b1f9159fe4.png), [v130](https://d8j0ntlcm91z4.cloudfront.net/user_3K2PXlowqZBlWpF8Twpyltbd8YU/hf_20261129_085253_bb55eede-0960-4aaf-a655-6c66915b88ac.png), [v132](https://d8j0ntlcm91z4.cloudfront.net/user_3K2PXlowqZBlWpF8Twpyltbd8YU/hf_20261129_085334_cd7decc3-b0c5-41ff-9517-bcff43a3427f.png).
- BeifahrerBär: [v279](https://d8j0ntlcm91z4.cloudfront.net/user_3M4VtyYjDylk8WgowfZYCZ1pgpF/hf_20261206_162631_0ee6cf07-7139-441b-9692-d5cf8971feed.png), [v281](https://d8j0ntlcm91z4.cloudfront.net/user_3M4VtyYjDylk8WgowfZYCZ1pgpF/hf_20261206_162546_772a06be-3264-4c3e-bf00-4bd5bb132d8d.png).
- LamellenWandel: [v26 Hagebaumarkt](https://d8j0ntlcm91z4.cloudfront.net/user_3K2PXlowqZBlWpF8Twpyltbd8YU/hf_20261124_171958_eccf0536-6b7b-43d1-8bbb-300028145260.png). FalterPfote: [v20](https://d8j0ntlcm91z4.cloudfront.net/user_3K2PXlowqZBlWpF8Twpyltbd8YU/hf_20261124_020508_f64af706-4544-409e-9e58-cc926c5d2225.png).

## Diferencias por producto

| Producto | Lo que más le hizo rechazar | Lo que aprueba |
| --- | --- | --- |
| **EisWerk** (máquina de helados, variantes de color) | Variante o color equivocados; caja kraft o de la competencia; tienda tipo bazar; aspecto de IA; tele apagada. | La variante exacta, con tapa y botón; cajas a color EisWerk; Action, Lidl o Aldi navideños; salones con El Grinch; bol lleno en primer plano. |
| **HaarZauber** (cepillo alisador) | Tienda genérica en vez de dm o Sephora; caja de la competencia; perfil de persona de la nota. | dm, Sephora o Aldi reales; la caja morada HaarZauber; peluquería o baño. |
| **PlusterMaler** (rotuladores que se inflan) | Caja de cartón marrón o inventada; manos o postura mal hechas; persona en la tele. | La caja crema con el logo de nubes; mesas de salón navideño; niños pintando. |
| **KreuzKapuze** (sudadera) | Calles deformes; capucha quitada; perfiles pedidos (musulmanes, banderas) que no salen o se pierden. | Calles de Berlín, iglesias alemanas de ladrillo, bandera alemana; personas con su papel claro (monja, cura). |
| **MuffelGrün** (figura del Grinch) | Ropa sin sentido (ciclistas en una oficina), bandera de EE. UU., oficina genérica. | Oficina o súper alemán con decoración navideña; la figura en primer plano. |
| **ReifenGlanz** (spray de ruedas) | Rehechos por cambios de criterio de los chats, no por él. | Fotos nocturnas de bici en ciudad alemana; spray y rueda de verdad. |
| **FalterPfote** | El producto no era el suyo (alas de otra forma). | Alas de mariposa luminosas en calles alemanas nevadas. |
| **KinnRuhe, BeifahrerBär, LamellenWandel** | Casi sin rechazos. | Dormitorios navideños con la caja; cafeterías o tiendas alemanas; Hagebaumarkt y supermercados. |

## Para usarlo (Claude o Muse)

- Antes de enseñarle una imagen, o al explicar por qué podría rechazarla: pasa la lista de revisión y nombra los
  puntos que fallan.
- Si él ya la ha rechazado sin texto, propón la corrección de la tabla que encaja, en una línea.
- No escribas tú la corrección en la app ni regeneres nada por tu cuenta: la escribe y la manda él.
- Si se ve un patrón nuevo, apúntalo en `cerebro-productos/diario.md` (o con `apuntar_en_cerebro`) con fecha y el id
  del vídeo. Si parece que debería ser una regla del motor, pregúntaselo antes en una frase.
