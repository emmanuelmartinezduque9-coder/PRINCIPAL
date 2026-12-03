# Resultado de implementación — adaptación, Seedance y audio

03/12/2026. Rama `adaptacion-seedance-audio`, sin commit. No se han lanzado generaciones, llamadas reales de visión ni cambios en producción. Se delegaron selección/persistencia, conocimiento funcional y audio a agentes Codex; la integración se hizo en este mismo worktree.

## Causas comprobadas e hipótesis

Comprobado en el código: `videos.clip_model` era obligatorio y tenía Motion Transfer como valor por defecto; `new-batch.tsx` enviaba `ownClipModel(row)` aunque nadie tocara el control. Por eso un valor guardado no acreditaba una elección expresa. `batch_products.clip_model` sí admitía ausencia de elección. El caso real 143 documentado en el diseño usó Motion Transfer, sin pista de audio, y terminó con música y sin voz. Una instrucción en el prompt no añadía una capacidad inexistente al modelo.

También comprobado: la espera de estilo vencía a las tres horas; el estilo y las descripciones físicas compartían síntesis. El montaje ya tenía audio propio posterior al render, pero colocaba el sonido bajo la canción y podía omitirlo en réplicas con audio de referencia. El render y la revisión creativa admitían determinadas revisiones negativas como resultados terminados.

Sigue sin comprobarse visualmente si el MP4 real 143 omitió desembalaje, instalación o demostraciones. `casos-aprobados/reifenglanz-143-plan.json` sigue siendo un PLAN histórico, no una aprobación del vídeo ni una prueba de la nueva selección de modelos. No se modificó.

## Regla efectiva de modelos

- Las adaptaciones nuevas sin elección conservan `clip_model = null`. Migración `0077_clip_model_explicit` retira NOT NULL y conserva el default de main para el resto de vídeos. El control existente conserva `clipModelExplicit`; solo una interacción expresa envía un valor, incluso si se vuelve a elegir la opción mostrada. No hay selector nuevo.
- Adaptación sin elección expresa: Seedance para todo el vídeo. Las tomas narrativas se describen dentro de esa llamada, sin producir un clip por toma. Desde cero mantiene su recorrido existente.
- Réplica y solo gancho sin elección: Motion Transfer, con los límites existentes. En solo gancho la elección afecta al gancho; cuerpo descrito nuevo usa Seedance y cuerpo manual se reutiliza. La elección de grupo se aplica a tarjetas sin elección propia, respetando trabajos de clip ya enviados.
- Una elección expresa de tarjeta/grupo prevalece. Una instrucción expresa por segmento necesita respaldo literal en la tarjeta. Contradicción o Motion Transfer con diálogo produce pregunta antes del proveedor, mediante el recorrido de cumplimiento existente.
- No se reinterpretan valores históricos Motion Transfer: no hay datos suficientes para distinguir una elección antigua de un default antiguo. No se cambia el origen de una adaptación.

## Conocimiento funcional hasta el proveedor

`estilo-competencia.ts` separa afirmaciones y tomas funcionales del estilo: fuente, SHA-256 real, intervalos medidos, variante, piezas, fijación, orientación, manos, estados inicial/final, control, resultado e incertidumbres. Los estados observada/documentada/solicitada/inferida/desconocida se conservan. Una pieza inmóvil no acredita instalación.

La clave incluye propietario, producto, variante, versión y huella de correcciones. Se comprueba el conjunto actual de fuentes; las claves de síntesis y de fotogramas también incluyen ese ámbito. El registro limita su afirmación a los posts/perfiles realmente consultados.

`functionalKnowledgeDependency` exige cobertura para instalar, activar o demostrar. El timeout solo permite prescindir del estilo. `functional-dependency.ts` integra la espera en el avance existente y despierta `kickVideo` al llegar evidencia. Un lote puede presupuestar y continuar las filas listas mientras otra espera evidencia. Los desgloses pendientes sin generaciones enviadas/aceptadas se invalidan mediante el detector de obsolescencia existente y se rehacen con la nueva revisión. No se reenvían trabajos aceptados.

La revisión funcional entra en la clave y el contenido de `ensureCardPlan`; el plan conserva texto original, órdenes y segmentos con requisitos literales, modelo/motivo, referencias, audio, dependencias, prompt, resultado y comprobación. Las referencias físicas verificadas se anexan al manifiesto final en `clip.ts` y `desde-cero.ts`, después de identidades/producto, con etiquetas calculadas según los adjuntos reales. La subida valida propietario/producto y solo autoriza geometría/uso físico de esas imágenes. El límite Seedance 2.5 de 30 imágenes procede del catálogo MCP contrastado en las notas A2 del repositorio, no del límite de Seedance 2.0.

## Audio hasta el MP4

El plan separa los hablantes de quienes callan y guarda idioma y frase literal. El silencio de la mujer no silencia a los policías. El constructor bloquea diálogo con Motion Transfer antes de subir medios/generar; Seedance manda `generateAudio: true`, serializado por el adaptador existente como `generate_audio: true`, y la frase en el prompt. Las instrucciones de cuerpo se filtran para no volver a introducir el encuentro en el cuerpo.

`EditSpec.dialogueRequired` y `preserveClipAudio` llevan el contrato al montaje y al plan Python. Al descargar Topaz, `montaje-nube.ts` consulta su trabajo de origen dentro del mismo vídeo y remuxa imagen `0:v:0` de Topaz con audio `1:a:0` del original. También se recupera antes del empalme de partes. La ruta de descarga del clip pasa por el mismo remux para Topaz; no redirige a la copia muda del proveedor y limpia el temporal al cerrar la transmisión.

Tras el render, `audio_propio.py` repone el audio de los clips hablados; con canción conserva la voz y baja la música. Los cuerpos hablados participan en este paso. Antes de guardar, Whisper escucha el MP4 final por ventana y exige pista, voz, idioma y todas las palabras de la frase en orden. Una pista vacía, solo música, idioma incorrecto o frase truncada falla. Un informe técnico ausente o bloqueante impide «hecho», igual que main. Los avisos creativos y la revisión visual de la tarjeta solo informan; el contrato de diálogo obligatorio se verifica por separado. No se regenera automáticamente un clip rechazado. El doblaje sigue siendo exclusivamente ElevenLabs.

## Pruebas y límites

Comprobaciones ejecutadas: `npx tsc --noEmit` correcto; ESLint de los 40 archivos TypeScript/TSX tocados correcto, sin avisos; sintaxis Python de los tres módulos modificados correcta; `git diff --check` correcto. No se ejecutó Vitest: Emmanuel ejecutará las pruebas con PostgreSQL. Se añadieron fixtures y llamadas simuladas sin gasto; no se afirma que la suite haya pasado.

| Casos pedidos | Pruebas |
|---|---|
| 1–5 selección, gancho/cuerpo, cuerpo manual, prevalencia | `adaptacion-seedance-audio.test.ts`, `clip-model-explicit.test.ts`; se amplía `adaptar-entre-cuentas.test.ts` para grupo/tarjeta |
| 6–8 silencio por personaje, alemán al payload, bloqueo sin subida | `adaptacion-seedance-audio.test.ts`, ampliación `seedance-request.test.ts` |
| 9–10 audio original, mezcla, pista vacía/idioma/frase | `adaptacion-audio-montaje.test.ts`, con función Python real y Whisper simulado |
| 11–13 espera funcional, timeout y revisión pendiente | ampliaciones `estilo-competencia.test.ts` y `estilo-competencia-db.test.ts` |
| 14–19 referencias proveedor, variante, requisitos 143, tres demostraciones, instalación, índices | `adaptacion-seedance-audio.test.ts`, ampliaciones `seedance-request.test.ts` y `estilo-competencia.test.ts`; se conserva el caso de remapeo existente del 171 |
| 20–22 aislamiento, reanudación y correcciones | ampliaciones de competencia; prueba PostgreSQL comprueba que el job aceptado sigue siendo el único |
| 23 revisión negativa | `adaptacion-audio-montaje.test.ts`, guardas Python y `saveEdit` |
| 24 origen intacto | ampliación `adaptar-entre-cuentas.test.ts` |

Las pruebas de contrato no acreditan el aspecto de una generación real. La extracción física ve inicio y mitad de cada toma; lo que no se ve permanece desconocido. El reconocimiento de acciones requeridas usa vocabulario, no una comprensión semántica infalible; formulaciones nuevas requieren ampliar pruebas. La revisión de palabras por Whisper es conservadora y puede rechazar errores de transcripción; no comprueba visualmente la identidad del hablante. Las ventanas habladas usan los tiempos del plan; un montaje que desplace/trunque la frase puede fallar hasta corregir su sincronización. No se sustituyen referencias de identidad o producto para hacer sitio a evidencia; el máximo de adjuntos sigue siendo un límite del proveedor.

Las pruebas de instalación y de las tres demostraciones verifican contrato y fixtures, no una ejecución pagada del caso 143. La transición real y la fidelidad visual requieren revisar el vídeo entero. No se declara esta corrección validada con un vídeo real.

## Dependencias pendientes

Aplicar la migración en el entorno de prueba/despliegue por el recorrido habitual; ejecutar Vitest con PostgreSQL y revisar resultados antes de integrar. Obtener evidencia funcional válida de la variante si falta. Whisper, FFmpeg y el almacén deben estar disponibles para verificación y recuperación de audio; su ausencia impide terminar un montaje hablado. Queda pendiente la validación audiovisual real, sin autorización de gasto en este encargo.

## Archivos tocados

Persistencia/UI: `drizzle/0077_clip_model_explicit.sql`, `drizzle/meta/_journal.json`, `src/db/schema.ts`, `src/lib/clip-models.ts`, `src/components/batches/{draft,new-batch,batch-board}.tsx` (draft es `.ts`), `src/components/videos/{brief-panel,clip-model-picker}.tsx`, `src/server/videos/{videos,batches,brief,comprobacion}.ts`.

Plan/flujo: `src/server/videos/{segment-plan,card-plan,analysis,clip,frame,manifest,desde-cero,tomas,plan-produccion,autopilot,lote}.ts`.

Conocimiento: `src/server/videos/{estilo-competencia,functional-dependency}.ts`, `src/jobs/estilo-competencia.ts`.

Audio: `src/app/api/videos/[videoId]/clip/descargar/route.ts`, `src/server/videos/{dialogue-contract,audio-propio,edits,montaje-nube}.ts`, `montador/{audio_propio,montar_auto,montador}.py`.

Pruebas: `tests/{adaptacion-seedance-audio,adaptacion-audio-montaje,clip-model-explicit,seedance-request,estilo-competencia,estilo-competencia-db,adaptar-entre-cuentas,video-analysis}.test.ts`, `tests/helpers/{fake-llm,fixtures}.ts`. Documentación: este informe, `docs/adaptacion-seedance-audio.md`, `docs/adaptacion-estilo-competencia.md`.


## Corrección de regresiones tras unir main (03/12/2026)

Se conserva la rama `adaptacion-seedance-audio`, sin commits. No se modifican las pruebas existentes de autocomprobación, boundaries, comprobaciones internas, montador, Pinterest, vídeo, agente ni lotes.

- Modelos: `null`/`undefined` históricos en réplica y solo gancho vuelven a Seedance, exactamente como `resolveClipModel` de main; `auto` conserva Motion Transfer y su mínimo. Adaptación sin elección usa Seedance. Se mantiene el DEFAULT de Motion Transfer en esquema y migración; solo una adaptación nueva sin elección explícita inserta null. La fixture vuelve a restaurar el DEFAULT de main al terminar, evitando contaminar los archivos posteriores.
- Migración 0077: su marca temporal es posterior a 0076, para que el registro y la comprobación de última migración sean coherentes.
- Arquitectura: las lecturas de producto usan `getProductFor` y las variantes pasan por `variants.ts`. Los imports de conocimiento funcional y los lectores de vídeo de packaging son dinámicos, evitando arrastrar el grafo de canciones al cargar módulos.
- Montaje: los avisos creativos vuelven a ser informativos en TypeScript y Python. La revisión visual de tarjeta tampoco bloquea. El contrato de voz conserva su bloqueo específico. Sin diálogo requerido, el plan de audio Python conserva exactamente su estructura anterior. El plan de tarjeta sin segmentos tampoco añade `sourceText`.
- Evidencia funcional: los adjuntos mantienen su procedencia en el manifiesto interno; el prompt del proveedor describe su función sin direcciones ni hashes, respetando el validador existente. Se limita la dependencia funcional a adaptación y solo gancho; la propagación del modelo del grupo queda limitada a adaptación.

### Pruebas cambiadas en esta corrección

1. `tests/seedance-request.test.ts`, 7–8: la fixture declara el papel de `@Video1`, que sí adjunta; no se relaja el validador. Se conserva la exigencia de diálogo alemán y bloqueo de Motion Transfer sin subir medios.
2. El mismo archivo, 14/19: declara el papel de `@Video1` y, al añadir la foto de artículo, el de `@Image2`. Así comprueba realmente la evidencia funcional y el desplazamiento al índice 3 sin enviar prompts inválidos.
3. `tests/clip-model-explicit.test.ts`: se corrige una expectativa nueva de esta rama que atribuía Motion Transfer a null histórico. Se exige Seedance para null y Motion Transfer para auto, conforme a main.
4. `tests/adaptacion-audio-montaje.test.ts`: se precisa el nombre del caso 23 y se añade una aserción de aviso creativo no bloqueante. Se conserva la aserción de voz obligatoria ausente bloqueante.
5. `tests/helpers/fixtures.ts`: restaura el DEFAULT de main al terminar; no modifica expectativas.

### Verificación

- Siete suites sin PostgreSQL: **45/45 pruebas pasan** (`boundaries`, `comprobaciones-internas`, `seedance-request`, `autocomprobacion-montaje`, `clip-model-explicit`, `adaptacion-seedance-audio`, `adaptacion-audio-montaje`). Se ejecutaron con configuración temporal sin globalSetup, eliminada después.
- `python3 -I -B montador/test_montar_auto.py`: **44 pruebas, OK, 10 omitidas**.
- La ejecución completa `npx vitest run` se intentó: no llega a ejecutar pruebas porque el sandbox deniega abrir el puerto de PostgreSQL (`listen EPERM 127.0.0.1`). No se afirma que las suites con base de datos pasen; requieren volver a ejecutarlas en tu entorno PostgreSQL.

- `npx tsc --noEmit`: **OK** (código 0).
- `npx eslint .`: **OK** (código 0). Se repitió tras eliminar la configuración temporal de pruebas.
- `git diff --check`: **OK**.


## Segunda corrección de regresiones (03/12/2026)

Leídos los seis errores completos de `../vitest-sa2.log` y su lista `../sa-fails2.txt` (ejecución de Emmanuel: 2048 pruebas correctas, seis fallos). Se mantiene `adaptacion-seedance-audio`, sin commit.

- Motion Transfer, Object Swap y frase de Codex para la caja: el constructor añadía un salto de línea aunque `segmentPrompt` estuviera vacío. Ahora solo añade el separador cuando hay texto de segmentos. Sin segmentos, la composición del prompt recupera exactamente la de main, incluidas las frases añadidas por el manifiesto.
- Petición Seedance 2.5: era la misma regresión de espacios; desaparece la tercera línea vacía antes de las reglas de marcas. Se conservan modelo, resolución, referencias y audio. `tests/video-clip.test.ts` no se modifica.
- Síntesis vigente de competencia: la fixture usaba el propietario local 0 sin desactivar autenticación, por lo que `getActiveUser` rechazaba la lectura antes de consultar la síntesis. La fixture crea ahora una cuenta activa y un producto mediante `makeUser`/`makeProduct`; la clave y el contenido de caché usan ese propietario. Se mantienen las aserciones de síntesis física y prohibición de inventar, sin tocar ni debilitar la autorización de producción.
- Caso 11–12: misma corrección de propietario. Además se refuerza el caso: crea una cuenta competidora sin evidencia, verifica la espera inicial, envejece el registro pendiente más allá de `STYLE_MAX_WAIT_MS` y comprueba que el estilo permite continuar mientras la instalación sigue bloqueada por falta de evidencia, sin generaciones.

Verificación de esta corrección:

- `npx tsc --noEmit`: correcto (código 0), repetido tras reforzar el timeout.
- `npx eslint .`: código 0, cero errores y nueve avisos en archivos ajenos a esta corrección (`api.ts`, `body-classifier.ts`, `canciones.ts`, `frame-cast.ts` y cinco archivos de pruebas). ESLint de `clip.ts` y `estilo-competencia-db.test.ts`: correcto, sin avisos.
- Suites sin PostgreSQL `seedance-request`, `adaptacion-seedance-audio`, `clip-model-explicit` y `boundaries`: **28/28 correctas**. Configuración temporal sin globalSetup eliminada después.
- Intentado `npx vitest run tests/video-clip.test.ts tests/estilo-competencia-db.test.ts`: PostgreSQL no llega a arrancar porque este sandbox deniega `listen` en `127.0.0.1` (EPERM). Las 43 pruebas de esos dos archivos quedan pendientes de confirmar en el entorno PostgreSQL de Emmanuel; no se afirma que se hayan ejecutado aquí.
- `git diff --check`: correcto.
