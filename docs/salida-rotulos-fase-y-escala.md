# Rótulos por fase, escala e instalación real

Trabajo en `rotulos-fase-y-escala`, sin cambiar de rama ni crear commit.

## Caso y decisiones

Revisada la hoja `docs/casos/reifenglanz-105/fotogramas.jpg` (vídeo 105, lote 14, 12 s). El problema persiste sobre la caja, la instalación y las ruedas iluminadas. La caja/producto ya inicia la solución: no se espera a que se vea el efecto encendido. El arreglo es general, sin condiciones por marca ni producto.

- El mismo paso que lee y adapta los textos clasifica los rótulos por fase y escribe la solución en el idioma del mercado, con evidencia y sin añadir promesas. Recibe `conceptLogic` y los planos. Si la referencia ya cambia a solución, conserva su adaptación. La frontera corta los rótulos de problema y no se desplaza al corte cercano. El plan del montaje conserva fase, motivo y transición; los cambios posteriores de montaje preservan estos datos. Se invalida la caché antigua de lectura de edición.
- `products.physical_facts` guarda largo/ancho/alto en cm, objeto de comparación, punto real de montaje y fuente. Migración `0077_product_physical_facts.sql`, posterior a `0076`. Se extrae durante el alta desde ficha, especificaciones y fotos con cotas, y se puede editar en los datos del producto. No se estiman centímetros a partir de una foto sin cotas.
- Imagen y clip reciben los centímetros conocidos y comparación, y mantienen la escala respecto de manos, rueda y caja en cada aparición. La ficha editable tiene prioridad; el desglose puede completar huecos con datos funcionales que tengan fuente. Sin evidencia se mantiene «tamaño desconocido», sin agrandarlo.
- Cada toma de instalación usa el punto real del destino aunque la referencia monte su artículo en otro sitio. El desglose registra las tomas y la fijación original; la comprobación del prompt detecta acciones que conserven esa fijación errónea, aunque se haya añadido también una instrucción correcta.

El trabajo se repartió entre tres agentes Codex (rótulos/montaje, producto/alta y prompts/pruebas) y se revisó su integración. Se consultó el contrato de conocimiento funcional de `adaptacion-seedance-audio` con `git show`, sin cambiar de rama ni importar módulos ausentes. Este cambio admite hechos funcionales en el desglose; no incorpora esa otra rama ni inventa evidencia cuando falta.

## Validación

- `npm run typecheck`: correcto (`tsc --noEmit`, salida 0).
- `npm run lint`: correcto, 0 errores y 9 advertencias en archivos no modificados (`src/lib/api.ts`, `body-classifier.ts`, `canciones.ts`, `frame-cast.ts` y cuatro archivos de pruebas).
- Sintaxis Python de `montador/montar_auto.py` y `montador/montador.py`: correcta mediante `ast.parse`.
- `git diff --check`: correcto.

Pruebas Vitest añadidas para frontera problema/solución, lectura del paso de textos, medidas en solicitudes de imagen y clip, persistencia/edición de datos físicos e instalación de réplica con punto original distinto. No se ejecuta Vitest: Emmanuel lo ejecuta con PostgreSQL.

Archivos de pruebas: `tests/rotulos-fase.test.ts`, `tests/edicion-referencia.test.ts`, `tests/product-physics.test.ts`, `tests/video-frame.test.ts`, `tests/video-clip.test.ts`, `tests/product-intake.test.ts` y `tests/products.test.ts`.

No se ha generado ni montado un vídeo nuevo ni se ha gastado en proveedores. La hoja aportada sirve de diagnóstico; la validación visual de un vídeo real regenerado queda pendiente. No se presenta el resultado visual como aprobado.
