# Especificaciones de diseño al crear un producto

Petición de Emmanuel (10/12/2026): al dar de alta un producto desde el enlace de la competencia, poder decir cómo
quiere **su** versión. Ejemplo: «el bolso con diseño de Gucci en vez de Louis Vuitton, y la caja de Gucci».

- **Dónde se escribe:** «Nuevo producto» → panel «Especificaciones del producto (opcional)». Admite 1500 caracteres
  como mucho y se guarda en `product_intakes.design_notes`. Al volver a analizar se conserva; si en
  `/api/productos/[id]/alta` se manda `especificaciones: ""`, se quita.
- **Qué hace:**
  - **El alta:** Claude recibe las especificaciones como orden que manda sobre la referencia
    (`designNotesInstructions`). La referencia solo fija qué artículo es: tipo, forma, tamaño y función. Lo que pide
    el dueño sustituye el diseño, el estampado, los colores y la marca; lo que no menciona se queda como en la
    referencia. Devuelve `disenoPedido` (diseño del artículo, en inglés) y `cajaEstilo` (aspecto de la caja).
  - **El mockup:** el prompt lleva `designClause` siempre, también en los reintentos con prompt neutro cuando el
    filtro bloquea.
  - **La caja:** `packagingRequest` añade `boxDesignClause` con `cajaEstilo` y las palabras del dueño.
- **Sin especificaciones:** no cambia nada.
- **Código:** `src/server/product-intake.ts`, `src/server/packaging.ts`, `src/components/products/product-form.tsx`.
- **Pruebas:** `tests/especificaciones-diseno.test.ts`.
