# Conceptos virales y test de producto

La página «Conceptos virales» permite guardar conceptos validados por el usuario con nombre, notas y entre 1 y 10 enlaces distintos. Se pueden editar y desactivar o reactivar. Es independiente del catálogo histórico de plantillas de Biblioteca.

La tabla `viral_concepts` (migración `0092_conceptos_virales`) guarda propietario, nombre, notas, enlaces JSON, estado activo, posición y fechas. Cada persona solo consulta y modifica sus propios conceptos, también si es dueño. El producto se autoriza con el ámbito normal de productos; la variante debe pertenecerle. Los lotes y vídeos conservan sus permisos habituales.

Endpoints autenticados:

- `GET /api/conceptos-virales`: lista propia, ordenada por posición e id.
- `POST /api/conceptos-virales`: crea con `name`, `notes?`, `referenceUrls`.
- `PATCH /api/conceptos-virales/[id]`: cambia esos campos, `active` o `position`.
- `DELETE /api/conceptos-virales/[id]`: borra un concepto propio.
- `POST /api/conceptos-virales/testear`: recibe `productId`, `variantId?`, `conceptIds?`, `avatarMode?`, `avatarLibraryId?`, `songId?`; devuelve `batchId`, `created` y `failed`.

Sin ids se usan todos los conceptos activos; con ids se usan exactamente los propios indicados, ordenados por posición e id. La interfaz selecciona inicialmente todos los activos. Crea un lote «Test producto · dd/mm/aaaa», con un vídeo por concepto y su primer enlace, mediante `addVideoToBatch`: flujo «desde cero con referencia», avatar automático por defecto. El texto exige conservar mecánica, estructura, ritmo, tomas, duración y gancho, adaptando la acción al producto aunque la referencia venda otra cosa. Añade las notas literales; nunca recorta silenciosamente instrucciones. Nombre hasta 200 caracteres, notas hasta 10.000 y adaptación hasta 12.000. El nombre del producto se acorta solo en el título del lote para respetar sus 100 caracteres.

Necesita Higgsfield y el Mac conectados para descargar enlaces. Usa la comprobación compartida `linkOf`, sin descargar vídeos al guardar conceptos. Si el primer vídeo devuelve 409, se propaga ese error y se detiene el test (el lote vacío ya existe). Otros fallos se devuelven por concepto y se continúa. Si hay fallos, la pantalla muestra el resultado y un enlace al lote; sin fallos redirige directamente. No hay reintentos propios ni otro motor de generación.

Las pruebas puras cubren texto, normalización y selección. No acreditan descarga real ni resultado audiovisual; no se ha migrado producción ni generado un vídeo pagado como parte de esta entrega.

Comprobación reproducible sin Postgres: `npx vitest run --config tests/helpers/vitest-conceptos-virales.config.mts --configLoader native`. Incluye orquestación con dependencias simuladas: continuidad tras fallos, primer 409, autorización previa y argumentos del flujo normal. La ejecución de `tests/flujo-automatico.test.ts` con la configuración habitual quedó bloqueada por `listen EPERM 127.0.0.1` al iniciar el PostgreSQL embebido en este entorno.
