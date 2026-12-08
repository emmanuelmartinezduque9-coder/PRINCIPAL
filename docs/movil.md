# PRINCIPAL en el iPhone (08/12/2026)

El dueño trabaja también desde el iPhone (375–430 px de ancho). Decisiones:

- **Menú:** en móvil, barra inferior fija con Productos, Lotes, Biblioteca, Canciones y «Más». «Más» abre una hoja
  desde abajo con todas las secciones (según el papel), el tema, el usuario y «Salir». El ordenador no cambia.
- **Tablero del lote:** por debajo de `md` (768 px) cada fila de la tabla se pinta como una tarjeta apilada
  (miniatura, título y avisos, Imagen y Vídeo con la acción pendiente, quién, música, coste, corrección y acciones).
  Se elige con `useIsMobile` (`src/lib/use-mobile.ts`) para no repetir en la página la caja de corrección ni su
  `id`. Los datos y la lógica son los mismos que en la tabla (`partsOf` en `batch-board.tsx`).
- **Tacto:** en móvil todo botón, pestaña y desplegable mide al menos 44 px de alto (regla en la capa base de
  `globals.css` y `max-md:` en los componentes de `ui/`); los interruptores tienen una zona de toque mayor.
- **Campos:** a 16 px como mínimo en móvil, para que Safari no amplíe la página al tocarlos.
- **Diálogos y menús flotantes:** caben en la pantalla (ancho y alto máximos) y se desplazan por dentro.
- **Pantalla de inicio:** `src/app/manifest.ts` (PRINCIPAL, `standalone`, iconos en `public/` y
  `src/app/apple-icon.png`), `viewport-fit=cover` y márgenes seguros (`env(safe-area-inset-*)`) en la cabecera,
  la barra inferior, la barra de acciones y la página de entrada. El manifiesto y los iconos llevan punto en la
  dirección, así que la comprobación de sesión (`src/proxy.ts`) no los bloquea.
