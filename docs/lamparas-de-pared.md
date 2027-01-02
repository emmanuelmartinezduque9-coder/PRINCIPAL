# Lámparas de pared (30/12/2026)

Petición de Emmanuel: que la aplicación sepa hacer vídeos de cualquier lámpara de pared con su producto y su sombra, no con los de la referencia.

**Qué falló (vídeo 626, lote 217, Muse Video 2.0).** Las primeras tomas llevaban la lámpara nueva; en las dos últimas (dormitorio y salón) salió la sombra de la lámpara del vídeo de referencia. El texto describía bien la nueva, pero el vídeo fuente iba entero como referencia y mandó sobre el texto. Además el texto rozaba el límite de 20 000 caracteres.

**Qué se hace ahora** (`src/server/videos/lampara-pared.ts`):
- Se reconoce el producto por su nombre, su resumen y su punto de montaje. No cuenta la referencia.
- Muse y Wan van sin el vídeo fuente: imagen aprobada, fotos del producto y las tomas escritas con sus segundos, como en los vídeos aprobados hechos a mano. Genjutsu necesita el vídeo, así que lo conserva con la orden de sustituir lámpara y sombra.
- La lámpara y la sombra van al principio del texto. La sombra es la de la foto encendida.
- El desglose recibe `reglas/lamparas-de-pared.md`, editable en la página de reglas.
- La imagen inicial y «Desde cero» llevan la misma orden.

**Coste del cambio.** Sin el vídeo, el movimiento sale del guion y puede no calcar cada gesto del original.

Pruebas: `tests/lampara-pared.test.ts` y `tests/video-clip.test.ts`.

## Dos modos: apagado y encendido (30/12/2026)

Petición de Emmanuel: «corrígelo para que la aplicación sepa diferenciar cuando un producto está como en dos modos».

**Qué falló.** El alta de WappenSchatten guardó como «Artículo» tanto la foto encendida, con su sombra, como la apagada. La app las trataba como dos vistas de lo mismo.

**Qué se hace** (`src/server/videos/modos-producto.ts`):
- Con dos o más fotos de artículo y ninguna encendida, Claude las mira una vez y la encendida pasa a «Encendido / funcionando». Se hace al crear el producto, antes de cada desglose y, para las lámparas ya creadas, al arrancar.
- Nunca deja el producto sin foto de artículo, no toca las fotos de las variantes y respeta los cambios hechos a mano.
- La imagen, el clip y «Desde cero» dicen con su número qué foto es la apagada y cuál la encendida.
- En la ficha, pestaña «Fotos», «Cómo funciona» permite elegir: normal, dos modos o lámpara de pared con sombra (`physical_facts.workMode`). Lo elegido manda sobre lo que deduzca la app.

Pruebas: `tests/modos-producto.test.ts`.

## La foto que sube la persona manda (30/12/2026)

Orden de Emmanuel: «organiza la aplicación» tras el alta de RautenLicht, donde el dibujo salió mal y su diseño subido a mano no sirvió de nada.

- **Al dibujar el producto** (`mockupReferences` en `product-intake.ts`) van todas las fotos que subió, no solo la elegida, y si pide «como el último producto», también las de ese producto (`productoEjemplo`). `disenoPedido` ya no puede añadir piezas que nadie pidió.
- **Al subir una foto de artículo o encendida** (`foto-subida.ts`, trabajo `producto.foto-subida`) Claude la mira una vez. Si el dibujo que hizo la app tiene otro diseño, pasa a «Otro»; la caja que hizo la app con él se rehace; y si la foto es del producto encendido y no hay apagada, se genera la apagada desde ella (recurso `apagado`). Después la suya pasa a «Encendido / funcionando».
- Solo se apartan cosas que hizo la app, nunca borradas, y nunca fotos que subió una persona. No actúa mientras el alta está en marcha ni en productos con variantes. No repasa productos anteriores: solo fotos nuevas.

## Montaje: el golpe de la canción en el encendido (30/12/2026)

Orden de Emmanuel: «alimenta la aplicación para que edite como has estado editando tú los vídeos: no está sincronizando el boom de la canción cuando se enciende la lámpara».

**Qué fallaba.** Una réplica ponía el golpe en el primer corte de la referencia y dejaba el clip a velocidad normal.

**Qué se hace ahora** (`src/server/videos/encendido.ts` y `montador/montaje_lampara.py`), con los valores de los vídeos aprobados de AdlerGlanz del 25 al 29/12:
- Claude mira el clip una vez y dice entre qué dos fotogramas se enciende; el montador lo afina al fotograma por el salto de luz.
- Velocidades: primer plano 1,25×, el del encendido 1,3×, el resto 1,5×. Donde se habla, 1,1×. Después del encendido, ningún plano pasa de 2,6 s.
- El golpe cae en ese fotograma. Si el marcado llega demasiado pronto: se acelera un poco lo anterior (hasta 1,9×), se busca otro golpe claro de la misma canción o se repite su entrada por compases.
- Los rótulos cambian en un corte y la llamada a la acción ocupa los dos últimos planos.
- El revisor ya no compara la duración ni los cortes con la referencia y recibe también la foto encendida.

No se aplica con traducción del diálogo, sin canción o si el encendido no se ve en el clip: ahí se monta como cualquier réplica.

Pruebas: `montador/test_montaje_lampara.py` y `tests/lampara-pared.test.ts`.

## Sombra fuerte y pared entera (02/01/2027)

Orden de Emmanuel: «en paredes donde se pueda ver la sombra completa y que la sombra sea más fuerte y se vea como más brutal el producto encendido, que no parezca como una lamparita normal».

**Qué fallaba.** En los 16 clips de los lotes 217 a 221 la sombra salía gris y transparente, y la lámpara acababa en columnas, junto a marcos de puerta o en esquinas. El texto pedía solo «sharp, dark», el desglose escribía «oak door frame at the left edge» y el aviso quedaba al principio de un prompt de casi 20.000 caracteres. Las fotos encendidas del producto eran buenas.

**Qué se hace ahora** (`lampara-pared.ts`, `reglas/lamparas-de-pared.md`), con lo que se ve en los vídeos aprobados:
- La sombra se pide maciza, casi negra y de borde limpio, con la habitación en penumbra y ocupando unas tres cuartas partes del ancho.
- La pared se pide ancha, plana, de frente y libre a los cuatro lados; nunca columna, esquina, marco, ventana ni superficie curva.
- El desglose ya no escribe esos sitios, y el clip termina con `LAMP_FINAL_CHECK`, que manda sobre el sitio del guion.

## La lámpara siempre dentro de su sombra y encargo corto (02/01/2027, lote 222)

Queja de Emmanuel: la sombra salió encogida y desvanecida, y en el segundo plano del cuerpo se veía la sombra sin el producto.

**Qué fallaba.** El encargo ya pedía la sombra fuerte, pero medía 19.984 caracteres: las ocho tomas iban escritas tres veces y el guion seguía poniendo un marco de puerta al lado, así que la sombra se achicó para caber. Además, en este producto la sombra tiene el mismo dibujo que la lámpara y nada decía que tienen que verse las dos.

**Qué se hace ahora** (`lampara-pared.ts`):
- `LAMP_AND_SHADOW`: en toda toma encendida se ven la lámpara pequeña y su sombra, al menos cuatro veces más ancha y centrada en ella; nunca se encoge para que quepa.
- `compactLampPrompt`: si el guion ya trae sus tomas con segundos, se quitan los tramos repetidos, las preferencias genéricas y las líneas dobles. Se conservan las órdenes de la tarjeta, las palabras de la persona y el reparto, y lo último que lee el modelo es cómo se ve encendida.
- `withoutTightWalls`: quita del decorado los marcos de puerta, columnas y chimeneas que traigan los guiones antiguos y las copias de sus lotes.
- La regla del desglose no había llegado a la aplicación: `reglas/indice.json` no llevaba la huella del texto anterior, así que seguía la del 30/12. Ya la lleva, y una prueba avisa si se cambia el texto sin añadirla.

## Vídeo 643 (02/01/2027): el primer recorte no bastó

La copia del lote reutiliza el desglose viejo, así que la regla nueva no intervenía: el guion aún pedía un gancho «beyond»,
luz de ventana y acercarse «until the shadow fills the frame». El encargo medía 17.448 caracteres. `compactLampPrompt`
ahora lo corrige por código al enviar, también en guiones ya guardados: lámpara descrita una vez, sin párrafos sobre el
vídeo fuente, sin la foto de entorno en la pared, y la pared entera con la sombra fuerte escrita dentro de cada toma
encendida. El mismo encargo queda en unos 9.000. Falta verlo en un vídeo real.
