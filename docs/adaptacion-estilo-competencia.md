# Adaptación al estilo de la competencia

Orden de Emmanuel del 01/12/2026, lote 35, vídeo 194. La tarjeta determina qué ocurre y la competencia cómo se filma. Para ReifenGlanz, la evidencia que hay que buscar es la luz sobre la válvula junto a la llanta, instalación cercana y rueda completa vista de lado a distancia; no confundir el buje con la válvula ni una franja con una rueda iluminada. La hoja `estilo-competencia-wheelray-ejemplo.jpg` es evidencia aportada por Emmanuel, no un análisis automático ejecutado.

## Recorrido

`competitorStyleContent` entra en el punto común de `askDesglose`, también para desde cero directo. Selecciona cuentas `competidor` del producto. Para cada post usa la lectura más reciente de métricas (fecha e id para desempatar), nunca su máximo histórico. Ordena por vistas y toma cinco enlaces únicos entre las cuentas. Una cuenta sin métricas usa `topReels` del perfil existente; si aún falta el perfil, solicita su lectura al Mac. No inventa vídeos ni métricas.

Si falta la caché vigente, encola `video.estilo-competencia` y el lote sigue con su flujo habitual y una nota interna en el contenido del desglose. La cola usa bloqueo de PostgreSQL para no duplicar peticiones simultáneas; los pasos persistidos protegen las llamadas de visión al reanudarse. El análisis no gasta créditos de Higgsfield: pasa por el gateway de Claude, tier medium, con sus topes habituales.

El trabajo usa `ensureLinkMedia`, descarga nube/Mac existente y almacén privado. Si el Mac no ha terminado, el trabajo registra el fallo y conserva los análisis ya hechos; posteriores peticiones pueden reencolarlo tras quince minutos, bajo los límites de reintento existentes. No espera al Mac dentro del lote. El primer desglose sin caché sigue sin estilo; los siguientes usan el análisis cuando esté listo. No se regenera automáticamente un desglose ya producido.

## Evidencia y caché

`scripts/estilo-competencia/cortes-original.py` es la copia íntegra del detector Codex entregado. `cortes.py` adapta sus funciones duración/cortes: conserva `select='gt(scene,0.2)'`, corrige la expresión regular de tiempos (el original escapaba doblemente `\\d`), retira la dependencia de export_config y los cálculos de elección de motor y obtiene JPEG al inicio y mitad de cada intervalo. Los tiempos son medidos, no estimados por Claude. Los temporales se limpian siempre; los fotogramas quedan en el almacén privado.

`PROMPT_ANALISIS.md` es la copia íntegra del prompt del editor, incluidos sus diez puntos y anexos. El adaptador añade JSON por toma, uso y montaje físicos e incertidumbre explícita; no afirma haber oído audio. Exige que haya una fila por cada toma detectada. La síntesis combina estos análisis con fotos reales del artículo, embalaje y funcionamiento. Devuelve verdad física y una a tres recetas por papel observado, referenciando URL e índice de toma. No crea recetas para papeles ausentes.

La tabla `competitor_style_cache` (migración 0074) guarda análisis por producto/enlace y síntesis por producto. TTL de siete días; cambio del conjunto top cinco invalida la síntesis inmediatamente y reutiliza los análisis individuales todavía vigentes. Los empates se ordenan por URL; cambios de vistas sin cambio de conjunto no invalidan. Los identificadores de pasos distinguen cada renovación de caché. Los errores no sustituyen una síntesis por otra parcial.

## Inyección en el desglose

El contenido multimodal incluye síntesis, orden de no inventar tomas ni montajes físicos, y los fotogramas de inicio y mitad de las recetas seleccionadas, rotulados por papel y fuente. No son nuevos assets del manifiesto Seedance: son evidencia para redactar los prompts, no referencias de identidad. Las instrucciones exigen trasladar la receta concreta a imagen, clip y `generatedBody`, que ya alimentan `multiShotPrompt` y el manifiesto existentes.

La tienda nombrada en la tarjeta es la única cadena en bolsas y carteles. Esta frase se entrega también cuando no hay estilo. Sin competencia no se cambia la estructura del desglose ni el motor. Un fallo de descarga, análisis o lectura de referencias devuelve el flujo habitual, con registro interno; no bloquea el lote.

## Verificación y límites

Vitest cubre selección y deduplicación, última lectura real en PostgreSQL, TTL y cambio de conjunto, prompt de evidencia y restricciones, ausencia de competencia, y gateway falso con imágenes y tier medium. No se ejecutan llamadas reales de visión ni generación durante las pruebas. La prueba final de fidelidad requiere un vídeo real revisado contra su tarjeta; no se considera acreditada por estas pruebas de código.

Resultados locales (01/12/2026): `npx tsc --noEmit` sin errores. Vitest con configuración temporal sin globalSetup: `tests/estilo-competencia.test.ts` y `tests/desde-cero.test.ts`, 24/24 pruebas aprobadas. La ejecución con configuración normal de `estilo-competencia-db`, `video-analysis` y `flujo-automatico` se detiene en globalSetup: `listen EPERM 127.0.0.1`; no llegaron a ejecutarse las pruebas PostgreSQL. ESLint de los módulos y pruebas nuevos, sin errores ni avisos. Detector probado con MP4 sintético de dos planos de un segundo: dos tomas y cuatro JPEG, tiempos 0–1 y 1–2. Sin llamadas reales a Claude ni a Higgsfield. Sin commit.
