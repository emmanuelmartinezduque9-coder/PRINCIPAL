# Cajas de variante — salida de implementación

Rama `cajas-de-variante`; sin commit. No se ha modificado producción ni se han gastado créditos reales.

## Qué queda conectado

- `src/server/packaging.ts`: `missingPackaging(user)` respeta el acceso a productos y lista variantes sin caja y productos sin ninguna foto `embalaje`. `generateVariantPackaging` admite una variante concreta o `null` para productos sin variantes. Cada petición explícita crea un intento de **una imagen**; las peticiones simultáneas se unifican mientras está pendiente o enviado.
- El trabajo pasa por **`producto.recursos`**, su registro `product_brand_assets`, `ensureMedia` y el puerto Higgsfield existentes. No hay otra cola. Nano Banana Pro queda fijado para cajas; se consultan precio y saldo antes de enviar, con el tope existente `BRAND_NORMAL_CREDITS` (6 créditos por imagen). Una caja pendiente del alta antigua no se envía automáticamente sin petición; las que ya estuvieran enviadas pasan por revisión al recogerlas.
- Referencias: artículo exacto primero, marca (`marca`, con alternativa `logo_web`) segundo, caja propia de otra variante como diseño opcional tercero y vistas adicionales del artículo después. El prompt prohíbe usar esa caja como referencia de color, recolorearla o inventar datos técnicos. Caja cerrada, fondo blanco, ilustración integrada y textos en el idioma configurado del mercado del producto.
- `src/app/api/productos/[id]/embalaje/route.ts` y `src/components/products/variants-panel.tsx`: solicitar, consultar, previsualizar, **Aprobar** y **¿Qué corrijo?**. La corrección produce un intento nuevo de una imagen, conservando las restricciones. Las candidatas se guardan como `otro`; aprobar cambia el rol a `embalaje` y asigna `packaging_photo_id` en una transacción. Se comprueba la identidad de la candidata para impedir aprobar una propuesta anterior desde una pestaña desactualizada.
- `src/server/videos/lote.ts` y `src/components/batches/batch-questions.tsx`: pregunta obligatoria `sys:embalaje`, del tipo `articulo`, solo para el vídeo afectado. Permite generar o abrir el producto para subir/asignar una foto. Tras solicitar no repite la decisión de generar: muestra el acceso a revisión. Los demás vídeos pueden avanzar.
- `src/server/videos/generations.ts`: protección antes de presupuestar/pedir imágenes y antes de enviar trabajos ya encolados. La variante se obtiene de `manifestRefsFor`, incluyendo la implícita y la heredada de una imagen aprobada; no se sustituye por la caja de otra variante.
- `src/server/videos/packaging.ts` invalida únicamente los desgloses existentes que muestran caja, de vídeos pendientes que usan la variante cuya caja se asigna o aprueba. Añade una indicación interna para rehacer sus prompts. Subir una foto genérica de embalaje no modifica los encargos ni dispara llamadas extra de Claude. Los vídeos sin variante, sin escena con caja o con imagen ya aprobada conservan su comportamiento.
- `src/db/schema.ts`, `drizzle/0076_packaging_review.sql`, `drizzle/meta/0076_snapshot.json` y el journal: estado persistente de revisión en el registro existente. La migración añade únicamente `packaging_review`; no repite la migración 0075.

## Pruebas y comprobaciones

- `tests/packaging.test.ts`: faltantes y ámbito, referencias, una imagen por intento, candidata sin asignar, corrección, aprobación y protección frente a una candidata anterior, saldo y tope.
- `tests/lote-automatico.test.ts`: caja ausente con variante explícita e implícita, una pregunta, ninguna generación para ese vídeo y avance del otro vídeo del mismo lote.
- `tests/product-brand-assets.test.ts`: adapta la cobertura existente al circuito de solicitud y aprobación de cajas.
- `tests/packaging-scenes.test.ts`: seis casos de detección del embalaje en el desglose.
- `npx tsc --noEmit`: correcto.
- ESLint sobre todos los archivos TypeScript/TSX tocados: correcto, sin advertencias.
- Vitest aislado de `packaging-scenes.test.ts`, con una configuración temporal sin PostgreSQL: **6 pruebas correctas**. La configuración temporal se eliminó.
- Intento de integración: `npx vitest run tests/packaging.test.ts tests/product-brand-assets.test.ts tests/lote-automatico.test.ts`. **No pudo iniciar**: el sandbox impide abrir `127.0.0.1` para el PostgreSQL embebido (`listen EPERM`). Estas pruebas quedan escritas pero no verificadas en ejecución; deben ejecutarse en un entorno que permita ese puerto.

## Límites y puesta en uso

- Hay que aplicar la migración 0076 mediante el mecanismo habitual antes de ejecutar esta versión. No se ha aplicado a producción.
- No se han generado ni aprobado las cajas reales faltantes de HaarZauber, EisWerk, FrostNacht o LamellenWandel. El circuito permite hacerlo desde cada producto; requiere fotos del artículo y marca disponibles.
- La detección usa `generatedBody[].packagingVisible` y menciones de caja/envase/embalaje/unboxing en `shots[].seen/action`. Depende de que el desglose describa correctamente lo visible; no añade otra llamada de visión. No reconstruye automáticamente cajas omitidas por el desglose.
- La aprobación visual sigue siendo humana. Las propuestas rechazadas permanecen como fotos `otro` y cuentan para el límite existente de 80 fotos por producto.
- Los resultados de envío incierto no se repiten automáticamente y bloquean un nuevo intento desde este circuito hasta revisar/reconciliar el envío en Higgsfield. La pantalla muestra el motivo; no se añade una herramienta nueva de reconciliación de recursos de marca.
- El coste de la caja usa el saldo y tope de recursos de marca; no se carga a la previsión de imágenes/clips del lote. El seguimiento lo recoge la tarea de recursos existente, programada cada minuto.
- No se regeneran vídeos ya terminados ni se corrige retrospectivamente el vídeo 210. La protección se aplica a las nuevas imágenes y a trabajos pendientes de envío.

## Corrección de los 22 fallos comunicados

- Leídos `../cajas-fails.txt` y `../vitest-cajas.log`. No se han modificado ni relajado las pruebas de límites ni las de análisis existentes de main.
- Límites: todos los accesos a tablas de vídeo están en `src/server/videos/packaging.ts`; la lectura de la primera variante y la asignación de su caja están en `src/server/variants.ts` y aceptan la transacción de aprobación.
- Análisis: el fallo de formato y los cambios de contenido procedían de respuestas «Caja aprobada» insertadas al subir fotos genéricas en la preparación de los vídeos. Se han retirado esos efectos de `photos.ts`. La invalidación ahora exige variante y un desglose terminado con caja visible; no añade respuestas a vídeos nuevos sin desglose o sin caja en escena.
- Protección: solo bloquea una variante explícita o implícita sin su propia caja cuando el desglose muestra caja. Sin variante, con caja asignada o sin escena con caja devuelve `null`. Las instrucciones genéricas de los prompts no cuentan como observación. La comprobación adicional de desglose obsoleto antes de enviar queda limitada a vídeos con una invalidación de caja.
- Lote: la nueva prueba ahora proporciona la respuesta simulada `{ matches: true, problem: null }` para la comprobación de variante que ya existía. Conserva todas sus aserciones: una pregunta, ningún frame del vídeo bloqueado y un frame del otro vídeo.
- Nueva cobertura: `tests/packaging-guard.test.ts`, ocho casos de selección explícita/implícita, foto genérica insuficiente para una variante, ausencia de variante, caja asignada, escenas sin caja, canción y ausencia de efectos al cambiar embalaje sin variante.

### Verificación de esta corrección

- `npx tsc --noEmit`: correcto tras los cambios.
- `npx eslint .`: sin errores; nueve advertencias en archivos ajenos a esta corrección (`api.ts`, `body-classifier.ts`, `canciones.ts`, `frame-cast.ts` y cuatro archivos de pruebas).
- ESLint de los archivos corregidos: sin errores ni advertencias.
- Vitest con configuración temporal sin PostgreSQL: **27 pruebas correctas**, incluyendo las 13 de `boundaries.test.ts`, las seis de escenas y las ocho nuevas de protección. Configuración temporal eliminada.
- Intentado Vitest de `boundaries`, `video-analysis`, `lote-automatico`, `packaging` y `packaging-scenes` con la configuración normal: el arranque de PostgreSQL sigue bloqueado por `listen EPERM 127.0.0.1`. No se afirma que las pruebas de integración ni la batería completa hayan pasado; queda pendiente ejecutarlas en el entorno con PostgreSQL del usuario.
- Rama `cajas-de-variante` conservada; sin commits.

## Corrección del avance con una caja ausente

- En `autoConfirmBatch` y en la incorporación posterior de filas de `advanceGenerations`, una caja ausente conserva la fila pendiente, como Pinterest o persona. No se excluye el vídeo por ese error; las filas cotizadas conservan su avance y presupuesto.
- `advanceQuestions` mantiene la espera independiente por `sys:embalaje`; se renombra su condición a `onlyOwnerPending` para reflejar las distintas esperas admitidas.
- Se encontró además el bloqueo del segundo vídeo de la prueba: con una única variante implícita, `autoAnswer` respondía «Fotos de siempre» como una instrucción nueva y dejaba obsoleto su desglose. Esa resolución automática ahora solo cierra la pregunta (`inBrief: false`), conservando el desglose y las referencias existentes. Las elecciones entre varias variantes y las respuestas explícitas conservan su comportamiento.
- No se ha modificado ni relajado ninguna prueba en esta corrección.
- `npx tsc --noEmit`: correcto (código 0).
- `npx eslint .`: código 0, sin errores; las mismas nueve advertencias ajenas a esta corrección indicadas arriba.
- `git diff --check`: correcto.
- Intentada la prueba dirigida con `npx vitest run tests/lote-automatico.test.ts -t 'una caja ausente'`: el montaje de PostgreSQL no arranca por `listen EPERM 127.0.0.1`. Los dos casos siguen pendientes de verificación en el entorno con PostgreSQL del usuario; no se afirma que hayan pasado.
- Rama `cajas-de-variante` conservada; sin commits.
