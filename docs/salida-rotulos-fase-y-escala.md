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

## Corrección de los fallos de la batería completa (03/12/2026)

Leídos los seis errores de `../vitest-wt-rot.log` y la lista `../fails-wt-rot.txt`. Se mantiene la rama `rotulos-fase-y-escala`, sin commit. Solo se cambian fixtures y expectativas de pruebas; no se modifica el comportamiento de producción ni se relajan comprobaciones ajenas.

- `video-clip.test.ts`: la igualdad completa de la petición incluye ahora el párrafo obligatorio de escala real, también cuando las medidas son desconocidas. La orden de esta rama exige no inventar centímetros ni agrandar el producto; la expectativa anterior omitía esa nueva instrucción. Se conservan las expectativas exactas de audio, modelo, resolución, adjuntos y demás reglas del prompt.
- `video-frame.test.ts`: el sufijo exacto incorpora ese mismo párrafo de escala para imagen, entre los papeles del manifiesto y las prohibiciones finales. Se conservan el orden de las referencias y las reglas del entorno elegido por el dueño.
- `pinterest.test.ts`: se comprueba explícitamente la escala desconocida y se esperan ocho párrafos en vez de siete. El párrafo añadido responde a la orden de escala real; no cambia la selección, subida ni numeración de las referencias de Pinterest.
- `seedance-request.test.ts`: la fixture aislada proporciona la ficha del producto físico, sin datos de medidas, que ahora necesita consultar el constructor del prompt. Antes su simulación de base de datos devolvía únicamente el frame aprobado y ninguna fila de producto. Se mantienen todas las comprobaciones de identidades, tiempos, papeles y adjuntos. La prueba vuelve a pasar.
- `edicion-referencia.test.ts`: el desglose narrativo añadido por esta rama se guarda con el brief vigente y la referencia del vídeo. Los valores por defecto de la inserción anterior no coincidían con el vídeo y activaban correctamente la protección de main contra desgloses obsoletos. No se desactiva esa protección ni se cambian las expectativas del montaje o su caché.
- `migration-avatar-mode.test.ts`: el log sitúa el timeout de 60 segundos en `afterAll`, al limpiar la base, sin registrar un fallo de las aserciones del test. El archivo, el setup global y el ejecutor `src/db/migrate.ts` no difieren de main. Se deja intacto, incluido su timeout. Se intentó repetirlo junto a los cinco archivos corregidos, pero el sandbox impide abrir el puerto de PostgreSQL (`listen EPERM: operation not permitted 127.0.0.1` en el setup global). No se puede confirmar aquí su intermitencia; queda pendiente la repetición con PostgreSQL fuera de esta restricción.

Validación de esta corrección:

- `npx tsc --noEmit`: salida 0.
- `npx eslint .`: salida 0, sin errores y con las mismas 9 advertencias previas.
- `git diff --check`: correcto.
- Vitest con configuración temporal fuera del repositorio, sin setup PostgreSQL, para `seedance-request.test.ts`, `product-physics.test.ts` y `rotulos-fase.test.ts`: 3 archivos y 10 pruebas correctas. La configuración conserva el alias `@` y el entorno Node.
- Repetición de los seis archivos del log con la configuración normal: bloqueada antes de ejecutar las pruebas por el permiso de apertura de puertos. Los cuatro archivos corregidos que requieren PostgreSQL quedan pendientes de validación en ese entorno; no se afirma que hayan pasado ni que la batería completa esté verde.
