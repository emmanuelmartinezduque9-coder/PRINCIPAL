# Caja del producto: se genera sola (08/12/2026)

Orden de Emmanuel (lote 08/12 · BecherWacht): «Genera la caja de producto de este producto, ponlo como asset y
corrige este lote … y que no vuelva a pasar.»

- La caja de cada producto (o de cada variante) es un recurso más, como la marca y el logo web
  (`src/server/product-brand-assets.ts`, tarea `producto.recursos`, cada minuto). Se envía sola en cuanto hay foto
  del artículo y marca o logo; si la foto del artículo se sube después, la siguiente pasada la envía.
- Al terminar queda directamente como foto de «Embalaje» del producto y de su variante, sin aprobación. Él la
  corrige desde la ficha («¿Qué corrijo?»): esas cajas siguen su flujo de siempre (`src/server/packaging.ts`).
- Si el producto ya tiene una caja real, no se genera otra: la variante usa esa (orden del 03/12/2026).
- El lote (`autoPackaging` en `packaging.ts`) no pregunta mientras la caja se está generando o se puede generar:
  espera y sigue solo. Solo pregunta si no puede salir: sin foto del artículo, sin logo de la marca, una caja que
  falló (su «Generar caja» la repite sola) o una caja que él pidió y revisa en la ficha.
- Pruebas: `tests/product-brand-assets.test.ts` y `tests/lote-automatico.test.ts` («una caja que se puede hacer no
  pregunta…»).
