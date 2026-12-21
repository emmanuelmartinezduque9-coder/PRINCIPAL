# Memoria del producto

Petición de Emmanuel (12/12/2026), con TaschenKniff: «guarda en la memoria de la aplicación que cuando replique los
vídeos de este producto del bolso de Louis Vuitton, en la parte del cuero negro donde está el logo de LV, que se vea
también en los vídeos replicados».

Hasta ahora lo único que valía para todos los vídeos de un producto eran las «Indicaciones» de cada lote
(`batch_products.notes`): había que repetirlo en cada lote y no llegaba a los vídeos sueltos.

- **Dónde se escribe:** ficha del producto → pestaña «Fotos» → panel «Memoria del producto» (1500 caracteres como
  mucho). Se guarda en `products.video_memory`; vacío la quita.
- **Qué hace:** `productNotesOf` (en `src/server/videos/videos.ts`) junta la memoria con las indicaciones del lote, y
  todo lo que ya usaba esas indicaciones la recibe igual: el desglose (`<indicaciones_del_producto>`), el plan de la
  tarjeta (que falla si omite una orden del dueño), el reparto de la imagen y la dependencia funcional. Vale también
  para vídeos sin lote.
- **Cambiarla** cambia las indicaciones del vídeo, así que los desgloses hechos antes salen como desactualizados
  y los vídeos que se rehagan ya la llevan.
- **Código:** `src/server/products.ts` (`memoryText`), `src/app/api/productos/[id]/route.ts`,
  `src/components/products/memory-panel.tsx`, `drizzle/0103_memoria_producto.sql`.
- **Pruebas:** `tests/memoria-producto.test.ts`.
