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
