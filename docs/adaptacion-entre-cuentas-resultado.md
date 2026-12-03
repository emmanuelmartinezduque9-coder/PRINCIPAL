# Resultado de «Adaptar a otra cuenta»

Rama: `adaptar-entre-cuentas`. Sin commit, sin cambios en `main`, sin generaciones de pago.
La ejecución acotada de servidor, interfaz y análisis se delegó en tres agentes Codex conforme a CLAUDE.md;
la integración y revisión se hicieron sobre esta misma rama.

## Recorrido conectado

1. Nuevo lote → «Adaptar a otra cuenta» lista vídeos terminados de todos los productos accesibles del dueño,
   con cuenta y miniatura. Selección de tramos ordenados, varias tarjetas por lote y borrador persistente.
2. El POST existente crea un vídeo `adaptacion_concepto` en el producto destino. Conserva los controles de
   variante, modelo, notas, cuerpos, canción y traducción al idioma del producto. Comprueba el SHA seleccionado.
3. Se reutiliza preparación/referencia con `reuseReference`, sin copiar desglose ni aprobaciones. Si cambia
   el creador, se re-sube el archivo propio con `ensureMedia`. La instantánea se inserta junto al nuevo vídeo;
   el origen permanece intacto. No hay otra app, cola ni ejecutor.
4. El desglose recibe prompts efectivamente enviados, imagen aprobada como composición, producto/variante/
   función destino y notas literales. Guarda mecánica y mapa; valida cobertura y procedencia de requisitos.
5. Las referencias concretas y sus papeles se fijan antes del envío. Se mantienen Pinterest y localización.
   Imagen nueva → aprobación visual habitual del destino → clip único que anima esa imagen → Topaz existente.
   Frame y clip tienen validación bloqueante de índices, papeles, identidad, variante y restos del origen.
6. Montaje existente: cuerpo manual validado manda; automático, cuando el origen llevaba cuerpos de biblioteca,
   se resuelve desde el producto destino. La canción conservada es el id exacto del origen. Textos con identidad
   comercial ajena se rechazan. Referencia vacía hereda la de generación. Sin referencia accesible/lectura válida
   no se fabrica edición genérica; sin informe positivo no se registra «hecho».
7. El resultado sigue los `generations`, `edit_runs` y versiones `edits` existentes, dentro del vídeo/producto
   destino. `adapted_from` y `video_adaptation_sources` guardan procedencia; triggers bloquean sus actualizaciones.

## Comprobaciones

- `npx tsc --noEmit`: pasó.
- `npx eslint` sobre los 32 archivos TypeScript tocados: pasó.
- `git diff --check`: pasó.
- Vitest sin PostgreSQL, con configuración temporal: **23/23** (`adaptacion-prompts`, `batch-draft`, `tramos`); incluye las siete pruebas puras de adaptación.
- `python3 -I -B montador/test_montar_auto.py`: **43 pruebas, 10 omitidas por dependencias, sin fallos**.
- Vitest con configuración normal: bloqueado antes de ejecutar por **`listen EPERM 127.0.0.1`** al arrancar
  PostgreSQL embebido. Las pruebas de base de datos están escritas; no se presentan como aprobadas.

## Cobertura de los quince casos

| Caso | Prueba / aserción |
| --- | --- |
| 1. Tres tramos y reutilización | `tests/adaptar-entre-cuentas.test.ts`, caso 1; orden, resultado compartido y exclusión de alternativa |
| 2. Dos 1,2,3 con escenas propias | mismo archivo, caso 2; prompts exactos y hashes distintos |
| 3. Rosa y embalaje exactos | mismo archivo + `tests/adaptacion-prompts.test.ts`, caso 3; resolución de ids y bloqueo de otra caja |
| 4. Producto nuevo y función | `tests/video-analysis.test.ts`, «adaptación otro_producto…»: `runAnalysis` real con `fakeMessages`, entrada almohada y mapa/acción cepillo guardados; además esquema/cobertura puros |
| 5. Fondo no desplaza avatar | `tests/adaptacion-prompts.test.ts`, caso 5; remapeo contra manifiesto final |
| 6. Realismo no aporta caras | mismo archivo, caso 6; realismo/composición rechazados como identidad y avatar ausente bloqueado |
| 7. Destino, idioma, textos, cuerpos, canción | `tests/adaptar-entre-cuentas.test.ts`, casos 7; controles, cuerpos automático/manual, marca origen bloqueada, italiano y canción exacta frente a una reciente |
| 8. Apertura cubierta | `tests/adaptacion-prompts.test.ts`, caso 8; estado previo al revelado compilado desde el prompt real |
| 9. Momento del revelado y diálogo | mismo archivo, caso 9; frase completa o nota literal, sin truncar y tope solo de cuenta atrás |
| 10. Reinicio sin duplicar aceptados | `tests/generations.test.ts`, «si el seguimiento da el envío por perdido mientras está en marcha…»: añadidos sweep y segundo submit, mismos jobs y una sola llamada |
| 11. Corregir solo clip | `tests/flujo-automatico.test.ts`, «el clip pedido a mano continúa con Topaz y montaje…»: añadida conservación de generaciones de frame; el test ya exige una sola generación nueva |
| 12. Edición fallida no termina | `tests/montaje.test.ts`: render ok con informe falso/ausente queda failed sin edit; guardado también bloqueado en la puerta; nuevas pruebas Python de informe real |
| 13. Quitar clip | `tests/adaptar-entre-cuentas.test.ts`, caso 13; rechazo explícito, también en petición combinada, antes de guardar «aplicado» |
| 14. Referencia inaccesible | `tests/montaje.test.ts`, Mac sin referencia queda fallido sin edit; caso 14 nuevo, composición 404 no recibe escena de respaldo |
| 15. Procedencia/origen intacto | `tests/adaptar-entre-cuentas.test.ts`, caso 15; igualdad del origen, snapshot, aprobaciones destino vacías y UPDATEs rechazados por PostgreSQL |

Los casos de frame/revelado verifican el contrato enviado; no certifican que el proveedor lo haya ejecutado
visualmente. Ese resultado exige el vídeo real y revisión humana.

## Pendiente y límites

- **Selección parcial con modelos dirigidos por vídeo:** se rechaza antes de crear/gastar; falta implementar el
  recorte coherente de medio, audio, fotogramas y referencia de edición. La selección parcial funciona con
  Seedance y sus prompts seleccionados. Nunca se cambia el modelo por cuenta del motor.
- **Cortes pedidos al editor:** el esquema actual no los ejecuta. Se rechazan, en lugar de registrar un cambio
  falso. Implementar esa edición estructural es trabajo pendiente; el caso solicitado permite el rechazo.
- **Fotos de funcionamiento por variante:** no existe esa asociación en el modelo de datos. Con variante se
  excluyen las fotos generales de funcionamiento para no introducir otra variante; artículo/embalaje siguen
  siendo los archivos exactos seleccionados.
- **Validación fuera del sandbox:** ejecutar Vitest con PostgreSQL; no se ha aplicado la migración a una base de
  producción. Tampoco se ha recorrido la interfaz en navegador ni producido/revisado un vídeo real, por la
  prohibición de gastar. No se declara aprobación visual de resultados inexistentes.

## Archivos tocados

- `docs/adaptacion-entre-cuentas.md`
- `drizzle/0075_adaptacion_entre_cuentas.sql`
- `drizzle/meta/_journal.json`
- `montador/montador.py`
- `montador/montar_auto.py`
- `montador/test_montar_auto.py`
- `src/app/api/lotes/[id]/videos/route.ts`
- `src/app/api/videos/[videoId]/adaptacion/route.ts`
- `src/app/api/videos/adaptacion/route.ts`
- `src/components/batches/draft.ts`
- `src/components/batches/new-batch.tsx`
- `src/components/batches/regenerate-picker.tsx`
- `src/db/schema.ts`
- `src/lib/adaptation-summary.ts`
- `src/server/products.ts`
- `src/server/videos/adaptacion-cuentas.ts`
- `src/server/videos/adaptation-context.ts`
- `src/server/videos/adaptation-rules.ts`
- `src/server/videos/adaptation-validation.ts`
- `src/server/videos/analysis.ts`
- `src/server/videos/batches.ts`
- `src/server/videos/cambio-montaje.ts`
- `src/server/videos/clip-manifest.ts`
- `src/server/videos/clip.ts`
- `src/server/videos/edits.ts`
- `src/server/videos/frame-manifest.ts`
- `src/server/videos/frame.ts`
- `src/server/videos/montaje-nube.ts`
- `src/server/videos/prompt-check.ts`
- `src/server/videos/videos.ts`
- `tests/adaptacion-prompts.test.ts`
- `tests/adaptar-entre-cuentas.test.ts`
- `tests/batch-draft.test.ts`
- `tests/flujo-automatico.test.ts`
- `tests/generations.test.ts`
- `tests/montaje.test.ts`
- `tests/phone-publications.test.ts`
- `tests/video-analysis.test.ts`
- `docs/adaptacion-entre-cuentas-resultado.md` (este informe).

## Corrección de los cuatro fallos de la batería completa (03/12/2026)

- Productos: `adaptacion-cuentas.ts` usa el tipo `Product` exportado por la capa de productos. La lectura de identidad comercial de `edits.ts` pasa por `productIdentity` en `products.ts`; la consulta del vídeo permanece en la capa de vídeos. No se modifican las pruebas de límites.
- Montaje: el directorio temporal incluye el valor del caso (`false`/`null`), evitando la colisión cuando se reutiliza el runId.
- Análisis: el helper admite contenido de mensaje textual y por bloques. La prueba de otro producto comprueba el prompt literal de origen, producto destino y operación en la última llamada real (desglose), en vez de agregar también la llamada de planificación.
- Imagen: el espacio y la regla de cuenta atrás solo se añaden cuando existe la regla de adaptación. Sin `adaptedFrom`, la construcción del prompt recupera exactamente la concatenación anterior de main. La prueba existente de `endsWith` se conserva intacta.

Validación de esta corrección:

- `npx tsc --noEmit`: aprobado.
- ESLint de los seis archivos TypeScript modificados en esta corrección: aprobado.
- `tests/boundaries.test.ts` y `tests/adaptacion-prompts.test.ts`, con configuración temporal sin PostgreSQL: **20/20 aprobadas**. Configuración temporal eliminada.
- `npx vitest run`: ejecutado; bloqueado en el arranque de PostgreSQL embebido por `listen EPERM 127.0.0.1`, antes de ejecutar pruebas. No se puede afirmar que la batería completa pase en este entorno.
- No se han relajado pruebas existentes de main, cambiado de rama ni creado commits.
