# Réplica con gancho y cierre Seedance (caso 329)

La corrección A’ del dueño sustituye el diseño anterior de Motion Transfer entero con
empalme. Se generan tres piezas sin solapamiento y todas entran en el montaje:

| Pieza | Generación | Modelo | Referencia original | Duración en el montaje |
| --- | --- | --- | --- | --- |
| Gancho | `clip:2` | Seedance | 0–6042 ms | 6042 ms |
| Cuerpo | `clip` | Motion Transfer | 6042–12583 ms | 6541 ms |
| Cierre | `clip:1` | Seedance | 12583–15750 ms | 3167 ms |

Los identificadores se conservan por compatibilidad; el orden del spec es `clip:2`,
`clip`, `clip:1`. No hay `correctionSplice` en estas peticiones. La referencia de MT
se recorta ANTES de subirla: nunca incluye el gancho ni el cierre. Los segmentos
resueltos deciden el rango [desdeS, hastaS]; `replicarHastaS` sigue como compatibilidad
para los planes anteriores de prefijo. El plan funciona aunque ese campo sea nulo.

El gancho usa la imagen inicial aprobada como `start_image`. El cuerpo prepara una
imagen auxiliar mediante `correction-opening.ts`: extrae el fotograma de la referencia
en 6042 ms y pide adaptar el producto/variante y quitar los rótulos, conservando el
encuadre y sitio de ese tramo. Usa `frame:99`, con deduplicación y espera del flujo
existente. Nunca reemplaza ni vuelve a aprobar la imagen inicial. Las franjas de
rótulos verificadas del rango se difuminan en la referencia de MT cuando están disponibles.

`edits.ts` fija `hookMs=6042`, conserva las tres duraciones y comprueba la cobertura de
los clips vigentes terminados. Un clip adicional que no aparece en el spec causa
`CLIP_OUTSIDE_SPEC`; las versiones sustituidas por una corrección no se consideran
piezas nuevas. El cierre recibe su contrato `tail`, sin instrucciones del cuerpo MT.

Las órdenes expresas de modelo por segmento prevalecen sobre la selección general y
sobre un modelo efectivo antiguo. El desglose no permite degradarlas a riesgos: una
imposibilidad real requiere una pregunta concreta, conforme a la regla 5.

La identidad de tienda viene de `scene.namedPlace` y `localization`. Imagen inicial
(incluida Pinterest), gancho, MT y cierre reciben la identidad de Lidl y la prohibición
de cartelería METRO. La foto aporta arquitectura y luz; no exige copiar un cartel ausente.

El revisor dirige cada reparación al gancho, cuerpo o cierre correspondiente y mantiene
la imagen aprobada intacta. Las rondas se cuentan por generación. Un fallo de imagen no
bloquea otro fallo reparable de clip. La interfaz muestra «No cumple: …» o «Revisando y
corrigiendo» en vez de dar el vídeo por listo con indicador verde.

## Archivos

- `segment-plan.ts`, `card-plan.ts`, `analysis.ts`, `tomas.ts`: modelos expresos, contratos
  opening/body/tail, rango replicado, planificación y duraciones con milisegundos.
- `clip.ts`, `correction-opening.ts`, `generations.ts`: envío independiente del gancho,
  recorte del cuerpo, imagen auxiliar y autorización de reparaciones del revisor.
- `desde-cero.ts`: contrato exclusivo del cierre y aplicación de identidad de tienda.
- `edits.ts`: spec de tres piezas ordenadas y comprobación de clips omitidos.
- `localization.ts`, `pinterest.ts`, `frame.ts`: identidad física de tienda pedida.
- `revisor.ts`, `docs/revisor-videos.md`: reparaciones por clip y duración completa.
- `components/videos/labels.ts`, `video-flow.tsx`, `lib/video-review.ts`: estado real.
- Pruebas del caso: `replica-opening-plan`, `replica-opening-analysis`,
  `replica-start-frame`, `tienda-pedida-329`, `revisor-caso329`, `video-clip` y el
  fixture `helpers/replica-329`. Se actualizan `revisor.test.ts` y los mocks de
  `desde-cero-escenas`, `desde-cero-wan`, `movimiento-desperdicio`, `seedance-request`.

## Validación

`npx tsc --noEmit` pasa. Una configuración temporal fuera del repositorio, sin cambiar
`vitest.config.ts`, ejecuta 20 suites sin PostgreSQL: 199 pruebas pasan. Incluyen el
fotograma auxiliar en 6042 ms, la planificación sin replicarHastaS, la prioridad del
modelo pedido, el rechazo de clips fuera del spec y regresiones de Wan/desde cero.

`npx vitest run` completo no puede arrancar: el sandbox rechaza la escucha de PostgreSQL
con `listen EPERM 127.0.0.1` en globalSetup, antes de ejecutar las pruebas. La integración
SQL `tests/video-clip.test.ts` comprueba tres envíos, los rangos exactos del recorte,
la duración del MP4 subido con ffprobe, el montaje ordenado y el rechazo de una cuarta
pieza omitida; queda pendiente ejecutarla con PostgreSQL disponible. No se afirma que
la suite completa esté verde. No se ha generado ni revisado un vídeo pagado real.
No se ha hecho commit ni push.

## Concepto y sitio del gancho (caso 335)

El desglose reconoce nombres de familia de `biblioteca-conceptos.json` de forma determinista
(incluidos los alias de «1,2,3») e incorpora su mecánica y hasta dos prompts literales,
priorizando plantillas documentadas o validadas. Se copia la mecánica y después se adapta:
cuenta en el idioma del país, tres movimientos con la tela cubriente, frase y destape final.
Las personas y el sitio proceden del gancho de la referencia, no del ejemplo de biblioteca.

Aunque el gancho use Seedance, conserva el tipo de sitio, avatar y objetos de su toma:
Starbucks localizado a Alemania, barista y toalla verde en el caso 335; el coche solo
corresponde a las tomas posteriores. Una comprobación por palabras de tipo de sitio compara
`shots[0].seen` con `places[0]` y las escenas identificadas como gancho de `generatedBody`.
Si discrepan, se rehace una sola vez mediante un paso persistido; si persiste, falla el desglose.
Un sitio expreso para el gancho en la tarjeta prevalece. Las preferencias aprendidas se añaden
literalmente a las órdenes: «en cada vídeo» conserva el entorno entre sus tomas del mismo tipo
y lo cambia entre vídeos del lote, sin convertirse en «en cada clip».

Se mantiene el diseño de gancho desde imagen aprobada, cuerpo Motion Transfer y cierre Seedance.
