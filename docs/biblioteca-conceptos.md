# Biblioteca de conceptos — fases 1, 2 y 3 (04/12/2026)

## Alcance real de esta entrega

La biblioteca se conecta a **Preparar lote**: «Usar concepto validado», junto a «Crear desde cero», «Regenerar un vídeo» y «Adaptar a otra cuenta». Dentro de una tarjeta de tipo Gancho se accede a la misma biblioteca filtrada. Se eligen producto/cuenta, variante, familia, versión y alcance; las instrucciones, avatar, referencias de imagen, canción y modelo siguen en la tarjeta normal. Una tarjeta por familia, con las 18 iniciales primero, buscador y desplegable de versiones con su evidencia de validación. El prompt original puede consultarse sin generar.

La rama es `biblioteca-conceptos`; esta entrega permanece **sin commit** y no publica ni migra producción. No había conflictos de Git. Se conserva `0082_biblioteca_conceptos` de fase 1 y se añade `0083_concept_snapshot` después de ella; en este checkout figura 0080 y no figura 0081. No se ha escrito en fuentes montadas ni en Finanzas. La especificación temporal se leyó entera y se elimina al cerrar por orden del dueño.

**Límite comprobado:** los ejemplos históricos importados no tienen archivo reproducible accesible. El selector lo indica; no inventa miniaturas ni atribuye aprobación visual. Solo Seedance puede ejecutar estas versiones sin vídeo fuente; las opciones que necesitan fuente se muestran deshabilitadas y el servidor rechaza una selección incompatible antes de generar. No hay sustitución silenciosa de modelo.

## Datos e importación

- Migración `0082_biblioteca_conceptos`, registrada en `drizzle/meta/_journal.json`. Se deja libre 0081 para la otra rama indicada por Emmanuel.
- Tabla `concept_templates`: familia, nombre, tipo, versión, prompt íntegro y hash, cuenta de procedencia, propietario, definición completa y fecha. La definición incluye orígenes (ruta, sección, línea cuando existe y hash del archivo), mecánica, variables, compatibilidad, modelo histórico, requisitos, evidencia y ejemplos registrados.
- Versiones inmutables identificadas por SHA-256 de familia, hash de prompt y cuenta fuente. Las actualizaciones del prompt crean otra versión; la reimportación nunca borra ni actualiza versiones existentes ni sus asignaciones de propietario. Cada encargo de biblioteca guarda ahora su snapshot íntegro independiente en `videos.concept_snapshot`; el borrador conserva esa misma versión literal y su alcance.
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

La salida JSON no contiene archivos multimedia: los IDs históricos de ejemplos se conservan como **no accesibles**, sin convertirlos en URLs reproducibles. Los originales y metadatos completos de los registros se conservan en `registeredRecords`. Los comentarios `NOTAS (nunca se envían al motor)` permanecen en el original íntegro como evidencia documental; este campo todavía no se envía al proveedor. El ejecutor separa el bloque documental `NOTAS (nunca se envían al motor)` del prompt ejecutable, conservando intacto el original en el snapshot.

## Propiedad y estado de validación

Las plantillas maestras iniciales se guardan como comunes. Las versiones por cuenta son privadas; el histórico maestro posterior queda en cuarentena `__historico_sin_propietario__`. **No se ha asignado automáticamente ninguna cuenta antigua a Emmanuel, a un colaborador ni al primer usuario.** La consulta de servidor solo devuelve plantillas comunes o privadas asignadas explícitamente al dueño solicitado. `GET /api/conceptos?productId=…` autoriza el producto con la sesión y resuelve su propietario en servidor, nunca desde un identificador de propietario enviado por el cliente.

Falta la vinculación verificada de las cuentas históricas con los propietarios actuales. Las filas privadas sin dueño no aparecen en las consultas de biblioteca. El endpoint devuelve familias/versiones permitidas; no se importa el JSON del catálogo completo en componentes de cliente. Al añadir la fila, el servidor recupera la versión autorizada y comprueba su hash: no confía en el prompt enviado por el navegador.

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

El desglose y el plan por segmento reciben el **prompt literal de la versión elegida**, su mecánica y variables como base obligatoria. Se exige reconstruir estados y acciones para producto, variante, caja, país/idioma, avatares y contexto del destino, con mapa de adaptación. No sustituye una versión concreta por la maestra genérica. Reutiliza ficha y evidencia funcional, manifiestos de artículo/embalaje, localización, Pinterest, aprobación de imagen, cola y montaje existentes. Las demostraciones especializadas incompatibles se rechazan; no se inventa la función de otro producto.

Para «1,2,3» se añade en código un segmento de hasta seis segundos con contrato de diálogo; en alemán: «Eins… Zwei… Drei… Mal sehen, wie es geworden ist.». Frame y clip reciben ocultación completa con tela opaca, tres movimientos, revelado tras la frase salvo corrección explícita coherente y resultado visible aproximadamente un segundo. Se detectan antes de generar las duraciones incompatibles, contradicciones de ocultación/voz/revelado y modelos sin fuente. Estos controles técnicos **no acreditan que la interpretación natural quepa realmente en el audio generado**: eso exige escuchar y medir un resultado real.

Se comprueban residuos del contexto fuente (incluido `zielalarm` y empleados/carrito/almacén en destino doméstico). Los prompts finales y el mapa quedan en el análisis normal; los jobs y adjuntos conservan la trazabilidad existente. La duración del clip sin referencia se obtiene del desglose adaptado, sin exigir subir un vídeo. El montaje conserva el audio del clip generado y el diálogo requerido; una biblioteca sin fuente no busca el audio de una referencia inexistente ni elige una canción de respaldo. La canción explícita sigue el flujo normal.

El snapshot sobrevive a serializar/reabrir el borrador y a duplicar una tarjeta de lote. Cambiar el catálogo no cambia un encargo anterior. La recuperación de jobs aceptados y el control de gasto siguen usando los pasos y trabajadores existentes; no se añade un ejecutor paralelo ni reenvíos automáticos propios.

## Comprobaciones técnicas de esta entrega

Resultado: **97 pruebas puras pasan en 10 archivos**. `npx tsc --noEmit -p .` pasa; ESLint de los archivos modificados y nuevos pasa; `git diff --check` pasa. Las pruebas puras cubren catálogo, snapshot de borrador, instrucciones y adjuntos, entradas renderizadas en servidor, contrato literal y documental, contextualización, cuenta atrás, modelos por segmento, cuerpo reutilizado y audio. Son pruebas de datos, contratos y solicitudes; no son revisión de fotogramas ni escucha de audio.

Comandos reproducibles:

```sh
npx tsc --noEmit -p .
node node_modules/vitest/vitest.mjs run --config tests/helpers/vitest-biblioteca-pure.config.mts --configLoader native
node node_modules/vitest/vitest.mjs run --config tests/helpers/vitest-biblioteca-pg.config.mts --configLoader native
```

- PostgreSQL: pruebas escritas para importación concurrente/idempotente, carga sin SSD, aislamiento por propietario, selección autorizada, compatibilidad, creación por el lote normal, snapshot y duplicado. Intento real con `tests/helpers/vitest-biblioteca-pg.config.mts`: **no ejecutadas**, el global setup falla con `listen EPERM 127.0.0.1`. También se incluyen los casos del flujo automático existente en ese runner. No se ha migrado una base real aquí.
- Recuperación sin doble gasto: se conserva la infraestructura existente; no se ha simulado aquí una desconexión de un job pagado de biblioteca.
- Voz efectiva, sincronización, variante/caja visibles, calidad de fondo, corte/drop y revisión final contra tarjeta/producto: pendientes de generación real y revisión humana. No se ha consumido ninguna generación pagada.

## Pendientes concretos

1. Ejecutar migraciones y pruebas PostgreSQL en un entorno con permisos para arrancarlo; probar el diálogo y añadir una tarjeta en un navegador con base de datos. El render técnico en servidor no sustituye ese recorrido interactivo.
2. Recuperar ejemplos multimedia accesibles y vincular propietarios históricos; completar agrupamiento y revisión semántica del histórico en cuarentena. Se mantienen las 704 versiones originales; no se han añadido prompts inventados ni nuevas aprobaciones.
3. Validar con un vídeo real los escenarios de la sección 12: EisWerk Alemania, prenda, una persona en casa, variante/caja, fondo propio, voz y sincronización, cuerpo/modelos por parte, reutilización de cuerpo, recuperación y revisión final. Los casos técnicos que se puedan ejecutar sin generación no acreditan resultado visual ni audio.
4. Para usar Genjutsu/Wan con una plantilla hará falta un ejemplo fuente accesible y compatible y conectar esa fuente a la selección. Hoy las versiones importadas solo aportan prompt literal y Seedance es el modelo ejecutable sin esa fuente.
