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
