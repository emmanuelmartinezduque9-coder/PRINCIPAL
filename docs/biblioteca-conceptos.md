# Biblioteca de conceptos — estado parcial (04/12/2026)

## Alcance real de esta entrega

Se ha implementado la base de datos e importación de la fase 1. **La funcionalidad completa no está terminada y todavía no aparece en «Preparar lote».** No se han cambiado los flujos de generación, adaptación, aprobación ni edición existentes. No se ha consumido ninguna generación de pago.

La rama es `biblioteca-conceptos`, sin commit. La especificación temporal se leyó completa y se elimina al cerrar la ejecución, por orden del dueño. No se ha escrito en las fuentes montadas ni en Finanzas.

## Datos e importación

- Migración `0082_biblioteca_conceptos`, registrada en `drizzle/meta/_journal.json`. Se deja libre 0081 para la otra rama indicada por Emmanuel.
- Tabla `concept_templates`: familia, nombre, tipo, versión, prompt íntegro y hash, cuenta de procedencia, propietario, definición completa y fecha. La definición incluye orígenes (ruta, sección, línea cuando existe y hash del archivo), mecánica, variables, compatibilidad, modelo histórico, requisitos, evidencia y ejemplos registrados.
- Versiones inmutables identificadas por SHA-256 de familia, hash de prompt y cuenta fuente. Las actualizaciones del prompt crean otra versión; la reimportación nunca borra ni actualiza versiones existentes ni sus asignaciones de propietario. Todavía no hay snapshots de encargos: corresponden a la fase 2 pendiente.
- `scripts/importar-biblioteca-conceptos.mts` lee las fuentes y escribe atómicamente [el JSON versionado](../reglas/biblioteca-conceptos.json). No usa IA ni reconstruye prompts. Comprueba hash y longitud registrados del texto UTF-8.
- Funciones de servidor: `readSourceCatalog`, `importConceptCatalog`, `seedConceptLibrary`, `listConceptLibrary` en `src/server/concept-library/`.
- `runMigrations` carga el JSON idempotentemente después de migrar, con la misma conexión y después del control que impide migrar Finanzas. Producción no necesita el SSD.

Comandos (desde la raíz del repo):

```sh
node --import tsx scripts/importar-biblioteca-conceptos.mts
# Solo con una DATABASE_URL de PRINCIPAL ya migrada, carga también la base:
node --import tsx scripts/importar-biblioteca-conceptos.mts --db
# Otra copia de fuentes, siempre de solo lectura:
node --import tsx scripts/importar-biblioteca-conceptos.mts --root=/ruta/a/fuentes
```

La salida JSON no contiene archivos multimedia: los IDs históricos de ejemplos se conservan como **no accesibles**, sin convertirlos en URLs reproducibles. Los originales y metadatos completos de los registros se conservan en `registeredRecords`. Los comentarios `NOTAS (nunca se envían al motor)` permanecen en el original íntegro como evidencia documental; este campo todavía no se envía al proveedor. La fase 3 deberá separar notas y prompt ejecutable, conservando el original.

## Propiedad y estado de validación

Las plantillas maestras iniciales se guardan como comunes. Las versiones por cuenta son privadas; el histórico maestro posterior queda en cuarentena `__historico_sin_propietario__`. **No se ha asignado automáticamente ninguna cuenta antigua a Emmanuel, a un colaborador ni al primer usuario.** La consulta de servidor solo devuelve plantillas comunes o privadas asignadas explícitamente al dueño solicitado. Su caller futuro debe resolver ese dueño desde la sesión y la cuenta de destino, nunca desde un parámetro de cliente sin autorización.

Falta la vinculación verificada de las cuentas históricas con los propietarios actuales. Las filas privadas sin dueño no aparecen en las consultas de biblioteca. No se exponen rutas HTTP nuevas ni se importa el JSON en componentes de cliente.

Solo dos títulos maestros indican explícitamente `validado ✅`: «1,2,3 DISCOMAGIA (italiano)» y «RECETA COCINA MMS — C3 EISWERK». Se registra **evidencia documental del prompt** (`documented_template`), no revisión visual ni de audio. Los demás permanecen `pending`. Un job, frame o `literal_en_registro` nunca se interpreta como aprobación. No se han acreditado ventas ni rendimiento comercial, ni se han descargado o visto los ejemplos históricos.

## Inventario importado

Se generaron **704 versiones con texto literal**: **40 maestras comunes** y **664 privadas/en cuarentena**. Se registraron **1206 archivos fuente únicos**, con hashes. Hay **27 omisiones documentadas**: registros sin texto literal, aunque algunos contienen un nombre de biblioteca en `prompt`. No se reconstruyen a partir de ese nombre.

Los 497 grupos actuales incluyen familias explícitas y grupos provisionales del histórico (`Registro CUENTA/CONCEPTO` o nombre maestro sin relación acreditada). **No equivalen a 497 familias semánticas revisadas.** El agrupamiento transversal de ese histórico queda pendiente; solo se agrupan automáticamente variantes explícitas de «1,2,3», nombres exactos y procedencias `BIBLIOTECA «…»`. Un texto idéntico en otra cuenta se conserva separado por privacidad. Dentro del mismo grupo y cuenta, se deduplica por hash sin perder procedencias.

Todas las 18 familias obligatorias están presentes. Esta tabla enumera cada versión maestra común; la columna «Versiones en grupo» cuenta también las privadas asociadas explícitamente. Los IDs completos, prompts íntegros, variantes por cuenta y todos los orígenes están en `versions[]` del JSON; su `version` es el identificador completo congelable, no el prefijo de esta tabla.

| Familia / nombre de versión | Versión (prefijo) | Versiones en grupo | Origen maestro |
| --- | --- | ---: | --- |
| 1,2,3 · 1,2,3 DISCOMAGIA (italiano) — validado ✅ (versión buena, sábana decorada + navidad + gente de fondo) | `591940ddee80` | 11 | `CEREBRO/prompts/BIBLIOTECA_PROMPTS.md:526` · 1,2,3 DISCOMAGIA (italiano) — validado ✅ (versión buena, sábana decorada + navidad + gente de fondo) |
| 1,2,3 · 1,2,3 | `8dddacdd10eb` | 11 | `CEREBRO/prompts/BIBLIOTECA_PROMPTS.md:292` · 1,2,3 |
| 1,2,3 · 1,2,3 CON LA TELA EN LA TIENDA (FLAUSCHNEST) | `92dcbcd39319` | 11 | `CEREBRO/prompts/BIBLIOTECA_PROMPTS.md:981` · 1,2,3 CON LA TELA EN LA TIENDA (FLAUSCHNEST) |
| ABRIR CAJA + DISCOS (Discomagia) · ABRIR CAJA + DISCOS (Discomagia) | `a4e1dbe84d45` | 1 | `CEREBRO/prompts/BIBLIOTECA_PROMPTS.md:508` · ABRIR CAJA + DISCOS (Discomagia) |
| ABRIR LA CAJA Y VER EL PRODUCTO DENTRO · ABRIR LA CAJA Y VER EL PRODUCTO DENTRO | `2830b06f9789` | 1 | `CEREBRO/prompts/BIBLIOTECA_PROMPTS.md:823` · ABRIR LA CAJA Y VER EL PRODUCTO DENTRO |
| ARRASAR CON LAS CAJAS DEL ESTANTE · ARRASAR CON LAS CAJAS DEL ESTANTE | `6e610f268472` | 1 | `CEREBRO/prompts/BIBLIOTECA_PROMPTS.md:837` · ARRASAR CON LAS CAJAS DEL ESTANTE |
| BOTELLA CAE Y GIRO AL MURO DE CAJAS · BOTELLA CAE Y GIRO AL MURO DE CAJAS | `02d3c523db6f` | 2 | `CEREBRO/prompts/BIBLIOTECA_PROMPTS.md:769` · BOTELLA CAE Y GIRO AL MURO DE CAJAS |
| BOTELLA CAE Y GIRO AL MURO DE CAJAS · BOTELLA CAE Y GIRO AL MURO DE CAJAS | `dab187ea064f` | 2 | `CEREBRO/prompts/BIBLIOTECA_PROMPTS.md:792` · BOTELLA CAE Y GIRO AL MURO DE CAJAS |
| BUZO PERRO DIA COMPLETO · BUZO PERRO DIA COMPLETO | `760e56a230dd` | 1 | `CEREBRO/prompts/BIBLIOTECA_PROMPTS.md:739` · BUZO PERRO DIA COMPLETO |
| COGER LA CAJA DEL ESTANTE · COGER LA CAJA DEL ESTANTE | `7493ddac7429` | 2 | `CEREBRO/prompts/BIBLIOTECA_PROMPTS.md:672` · COGER LA CAJA DEL ESTANTE |
| COLA EN LA TIENDA CON LOS PERROS · COLA EN LA TIENDA CON LOS PERROS | `02ea4c3b013d` | 1 | `CEREBRO/prompts/BIBLIOTECA_PROMPTS.md:851` · COLA EN LA TIENDA CON LOS PERROS |
| COLOCAR LA CAJA EN EL CARRITO POV · COLOCAR LA CAJA EN EL CARRITO POV | `3e71007eb268` | 1 | `CEREBRO/prompts/BIBLIOTECA_PROMPTS.md:1049` · COLOCAR LA CAJA EN EL CARRITO POV |
| DEJAR CAER CAFE · DEJAR CAER CAFE | `df3eb11c2808` | 11 | `CEREBRO/prompts/BIBLIOTECA_PROMPTS.md:278` · DEJAR CAER CAFE |
| DEJAR CAER EL CAFE ANTE EL ESCAPARATE · DEJAR CAER EL CAFE ANTE EL ESCAPARATE | `c665f62ab69d` | 4 | `CEREBRO/prompts/BIBLIOTECA_PROMPTS.md:884` · DEJAR CAER EL CAFE ANTE EL ESCAPARATE |
| DEJAR LA CAJA EN LAS PIERNAS (POV) · DEJAR LA CAJA EN LAS PIERNAS (POV) | `2767384830df` | 1 | `CEREBRO/prompts/BIBLIOTECA_PROMPTS.md:830` · DEJAR LA CAJA EN LAS PIERNAS (POV) |
| DEL PERCHERO A CASA CON EL PERRO · DEL PERCHERO A CASA CON EL PERRO | `f20f15b50924` | 1 | `CEREBRO/prompts/BIBLIOTECA_PROMPTS.md:1000` · DEL PERCHERO A CASA CON EL PERRO |
| DIA ENTERO CON EL PERRO EN EL BOLSILLO · DIA ENTERO CON EL PERRO EN EL BOLSILLO | `0537be615d8e` | 1 | `CEREBRO/prompts/BIBLIOTECA_PROMPTS.md:1017` · DIA ENTERO CON EL PERRO EN EL BOLSILLO |
| DISCO NEVERA · DISCO NEVERA | `539e4bae3934` | 1 | `CEREBRO/prompts/BIBLIOTECA_PROMPTS.md:351` · DISCO NEVERA |
| ESCANEAR LA CAJA EN LA CAJA REGISTRADORA · ESCANEAR LA CAJA EN LA CAJA REGISTRADORA | `d75e519e9714` | 5 | `CEREBRO/prompts/BIBLIOTECA_PROMPTS.md:974` · ESCANEAR LA CAJA EN LA CAJA REGISTRADORA |
| ESCUPIR EL CAFE Y GIRO AL ESTANTE · ESCUPIR EL CAFE Y GIRO AL ESTANTE | `eb72bea41ac4` | 1 | `CEREBRO/prompts/BIBLIOTECA_PROMPTS.md:952` · ESCUPIR EL CAFE Y GIRO AL ESTANTE |
| HERZPFOTE DESENVOLVER + CORAZON + PERRO DUERME · HERZPFOTE DESENVOLVER + CORAZON + PERRO DUERME | `83abdca4bbb3` | 1 | `CEREBRO/prompts/BIBLIOTECA_PROMPTS.md:814` · HERZPFOTE DESENVOLVER + CORAZON + PERRO DUERME |
| LEVANTAR LA CAJA Y MOSTRARLA · LEVANTAR LA CAJA Y MOSTRARLA | `696ae889737b` | 1 | `CEREBRO/prompts/BIBLIOTECA_PROMPTS.md:934` · LEVANTAR LA CAJA Y MOSTRARLA |
| METE AL PERRO Y DIA ENTERO CON EL · METE AL PERRO Y DIA ENTERO CON EL | `dd358640cfdb` | 1 | `CEREBRO/prompts/BIBLIOTECA_PROMPTS.md:865` · METE AL PERRO Y DIA ENTERO CON EL |
| NO WAY REGALO (aleman) · NO WAY REGALO (aleman) | `c5792a5cf43d` | 6 | `CEREBRO/prompts/BIBLIOTECA_PROMPTS.md:710` · NO WAY REGALO (aleman) |
| PONERSE EL BUZO Y DIA ENTERO CON EL PERRO · PONERSE EL BUZO Y DIA ENTERO CON EL PERRO | `7fa63b0d0799` | 1 | `CEREBRO/prompts/BIBLIOTECA_PROMPTS.md:896` · PONERSE EL BUZO Y DIA ENTERO CON EL PERRO |
| POV ACERCARSE A LA TIENDA · POV ACERCARSE A LA TIENDA | `c506eea86314` | 1 | `CEREBRO/prompts/BIBLIOTECA_PROMPTS.md:917` · POV ACERCARSE A LA TIENDA |
| RECETA 1 CARAMELO · RECETA 1 CARAMELO | `c2c9c124603a` | 3 | `CEREBRO/prompts/BIBLIOTECA_PROMPTS.md:14` · RECETA 1 CARAMELO |
| RECETA 1 CARAMELO (MEMORIES) · RECETA 1 CARAMELO (MEMORIES) | `f12b6f3b5448` | 1 | `CEREBRO/prompts/BIBLIOTECA_PROMPTS.md:701` · RECETA 1 CARAMELO (MEMORIES) |
| RECETA 2 GALLETAS · RECETA 2 GALLETAS | `2612ecbcd9e7` | 5 | `CEREBRO/prompts/BIBLIOTECA_PROMPTS.md:148` · RECETA 2 GALLETAS |
| RECETA 3 MMS · RECETA 3 MMS | `9a4bab1d643b` | 4 | `CEREBRO/prompts/BIBLIOTECA_PROMPTS.md:271` · RECETA 3 MMS |
| RECETA COCINA MMS — C3 EISWERK (receta M&M en cocina, validado ✅) · RECETA COCINA MMS — C3 EISWERK (receta M&M en cocina, validado ✅) | `f73a0d7f59b0` | 1 | `CEREBRO/prompts/BIBLIOTECA_PROMPTS.md:367` · RECETA COCINA MMS — C3 EISWERK (receta M&M en cocina, validado ✅) |
| RECETA GALLETA POV — C8 EISWERK · RECETA GALLETA POV — C8 EISWERK | `38d24e4c495f` | 1 | `CEREBRO/prompts/BIBLIOTECA_PROMPTS.md:570` · RECETA GALLETA POV — C8 EISWERK |
| REGALO DESENVOLVER MMS · REGALO DESENVOLVER MMS | `07206ec07056` | 1 | `CEREBRO/prompts/BIBLIOTECA_PROMPTS.md:563` · REGALO DESENVOLVER MMS |
| SACAR LA ALARMA Y ADMIRARLA · SACAR LA ALARMA Y ADMIRARLA | `b57a7b1b0227` | 2 | `CEREBRO/prompts/BIBLIOTECA_PROMPTS.md:750` · SACAR LA ALARMA Y ADMIRARLA |
| SACAR LA BOLSA DE LA CAJA · SACAR LA BOLSA DE LA CAJA | `a4d1746815d2` | 4 | `CEREBRO/prompts/BIBLIOTECA_PROMPTS.md:679` · SACAR LA BOLSA DE LA CAJA |
| SACAR PRODUCTO DE LA CAJA · SACAR PRODUCTO DE LA CAJA | `14c2b52b5cd6` | 4 | `CEREBRO/prompts/BIBLIOTECA_PROMPTS.md:653` · SACAR PRODUCTO DE LA CAJA |
| SCHATZ ICH BRAUCH DAS EN EL SUPERMERCADO · SCHATZ ICH BRAUCH DAS EN EL SUPERMERCADO | `4ab7ac5fe570` | 5 | `CEREBRO/prompts/BIBLIOTECA_PROMPTS.md:844` · SCHATZ ICH BRAUCH DAS EN EL SUPERMERCADO |
| SORPRESA Y BARRIDO A LOS BUZOS · SORPRESA Y BARRIDO A LOS BUZOS | `de87f2780ae0` | 1 | `CEREBRO/prompts/BIBLIOTECA_PROMPTS.md:1036` · SORPRESA Y BARRIDO A LOS BUZOS |
| TIENDA SENALA Y GIRO A LOS BUZOS · TIENDA SENALA Y GIRO A LOS BUZOS | `9666289ee963` | 1 | `CEREBRO/prompts/BIBLIOTECA_PROMPTS.md:728` · TIENDA SENALA Y GIRO A LOS BUZOS |
| UNBOXING SACAR EL BUZO DE LA BOLSA · UNBOXING SACAR EL BUZO DE LA BOLSA | `249f3245ce9b` | 1 | `CEREBRO/prompts/BIBLIOTECA_PROMPTS.md:858` · UNBOXING SACAR EL BUZO DE LA BOLSA |

Las recetas (caramelo, galletas, M&M, POV y cocina) y «DISCO NEVERA» conservan compatibilidad especializada (EisWerk/Discomagia), sin convertir su función en una demostración universal. La lista de modelos históricos no es un catálogo de modelos disponibles: `verifiedProviderModels` está vacío hasta comprobar la compatibilidad con el proveedor actual. El tipo y la extracción estructurada de mecánica de los grupos históricos sin correspondencia requieren revisión; no deben ofrecerse como plantillas listas para generar.

## Fuentes consultadas

Raíz original de solo lectura: `/Volumes/AutomatizacionProyecto/AUTOMATIZACION IA VIDEOS`.

El importador lee `CEREBRO/prompts/BIBLIOTECA_PROMPTS.md`, las tarjetas `CEREBRO/prompts/conceptos/<CUENTA>/CONCEPTO_*.md`, `_versiones/*.md` y sus archivos `_textos/*.txt`. Las tarjetas aportan los alias y vínculos a la versión; nunca sustituyen el prompt del clip. El JSON registra cada archivo realmente leído y su hash, además de ruta/sección por versión.

Para las decisiones se leyeron `CLAUDE.md`, README, documentación existente de adaptación entre cuentas, desde cero y Seedance/audio, `reglas/adaptacion-de-conceptos.md`, las cuatro skills solicitadas y sus referencias indicadas; en el SSD: biblioteca-de-prompts, referencia-vs-frame, contrato-de-escena, no-adelantar-el-reveal, countdown-apertura, las cuatro lecciones señaladas y las cuatro memorias de noviembre. También se consultaron los criterios de edición del CEREBRO y los criterios/R2 de `/Volumes/T7/AUTOMATIZACION SEGA/REGLAS_EDICION/`. Las reglas vigentes del dueño y la especificación prevalecen sobre instrucciones antiguas contradictorias. No se ha usado Graphify.

## Qué adapta automáticamente

**Todavía nada en producción de vídeos.** La importación separa el prompt original de metadatos de mecánica y variables, conserva el diálogo y las versiones literales y etiqueta demostraciones especializadas. No transforma escenas ni hace sustituciones de nombres. Las descripciones de mecánica son metadatos de preparación no validados (`reviewed: false`). No se ha añadido un ejecutor paralelo.

## Comprobaciones realizadas

- Importación real ejecutada desde el volumen montado y JSON generado; comprobación de hash y bytes de los prompts que tienen estos datos en origen.
- Seis pruebas puras de `tests/biblioteca-conceptos.test.ts`: cobertura de las 18 familias, variantes literales de 1,2,3, evidencia limitada a prompt, omisiones, compatibilidad especializada, detección de alteraciones, conservación de espacios/saltos y repetición determinista sobre fuentes de prueba. El importador rechaza hashes incorrectos y referencias fuera de la raíz.
- Comando puro: `node node_modules/vitest/vitest.mjs run --config tests/helpers/vitest-biblioteca-pure.config.mts --configLoader native`.
- `npm run typecheck`: ejecutado sin errores. ESLint de los archivos nuevos de TypeScript y `migrate.ts`: sin errores. `git diff --check`: sin errores.
- PostgreSQL: pruebas escritas en `tests/biblioteca-conceptos-pg.test.ts` para importación concurrente/idempotente, carga sin SSD, aislamiento de propietarios y conservación de versiones/asignaciones. **No ejecutadas**: el global setup no puede abrir `127.0.0.1` (`listen EPERM`). No se ha migrado una base local ni producción.
- No se ha probado el selector, un borrador con plantilla, un envío ni un resultado real; no existen todavía. Ninguna validación visual, escucha o aprobación humana nueva.

## Pendientes concretos, por fase

1. **Cierre de fase 1:** resolver los propietarios de cuentas privadas y completar agrupamiento semántico, tipo, mecánica estructurada, compatibilidad y modelos efectivos del histórico no identificado. Recuperar ejemplos accesibles y evidencia de aprobación por versión sin elevar el registro a aprobación. Ejecutar las pruebas PostgreSQL en un entorno que permita arrancarlo. La carga automática desde JSON está implementada, pero no verificada con una base real aquí.
2. **Fase 2 entera:** botón «Usar concepto validado» y entrada de Gancho sobre la misma biblioteca; producto/variante → concepto/ejemplo → alcance → propuesta → ajustes/referencias/modelo; añadir por el lote existente. Snapshot de plantilla/versión en fila y encargo y persistencia al reabrir borrador. No se han modificado `new-batch.tsx` ni el selector existente.
3. **Fase 3 entera:** usar el prompt literal elegido como base del desglose, reconstrucción por variables y contrato de escena, comprobaciones de conflicto y sincronización 1,2,3 antes de gastar, referencias exactas de variante/caja, integración con localización, modelos por segmento, contrato de diálogo, revisión y vigilante existentes. El original alemán y sus variantes se conservan, pero todavía no se ejecutan desde la biblioteca.
4. **Fase 4 de la especificación:** faltan las pruebas técnicas de los 12 escenarios del flujo (EisWerk Alemania, prenda, una persona en casa, variante, fondo propio, voz real, modelos por parte, cuerpo reutilizado, borrador, recuperación sin gasto doble, snapshot de encargo y revisión final contra tarjeta/producto). Las pruebas entregadas cubren únicamente datos/importación/aislamiento/versionado, no sustituyen esos escenarios.
