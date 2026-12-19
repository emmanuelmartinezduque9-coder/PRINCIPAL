# Muse Video 2.0 (Meta) como modelo del clip

**Origen:** el 17/12/2026 el coordinador probó a mano Muse Video 2.0 con la prueba de siempre (GrummelBall, referencia
de ZoomBall, 12 s): una réplica con el vídeo de referencia adjunto, como Genjutsu Motion Transfer, y otra desde cero.
Emmanuel pidió tenerlo en la app para él y para todos, como Happy Wan Prime (PR #172).

## Decisión

Muse Video 2.0 (`muse_video_2_0`, `MUSE_VIDEO` en `src/lib/clip-models.ts`) entra en la **familia Wan** (`isWan`):

- Réplica: el vídeo de referencia entero (`video_references`), la imagen aprobada y las fotos del producto
  (`image_references`), igual que Happy Wan. El prompt lleva `WAN_NEW_LOOK` (fondos y personas distintos a la
  referencia) y `productEverywhere`, y se monta con el método Wan.
- Desde cero: **solo imágenes**. No se adjunta el tramo de la acción: Muse pide vídeos de 4 s como mínimo y el tramo de
  una acción suele durar menos.
- Audio propio (`generatesAudio`). El doblaje nunca va por Higgsfield (ElevenLabs), como en el resto de modelos.
- La referencia de Wan limpia de rótulos (`referencia-limpia.ts`) también vale para Muse.

## Diferencias con Wan (en código)

| | Wan 3.0 / Happy Wan | Muse Video 2.0 |
|---|---|---|
| Duración | 4–15 s / 2–45 s | 4–30 s, enteros; el tramo se redondea hacia arriba (`wanDurationSeconds`) |
| Formato | `auto` en réplica | siempre `9:16` (no admite `auto`) |
| Resolución | la del vídeo | siempre `720p` (no tiene otra) |
| `start_image` | sí (Wan desde cero con la escena sola) | no existe: todo va como referencia |
| Imágenes | 10 / 19 | 19 (20 en el catálogo; se deja un medio para el vídeo) |
| Desde cero | 3 s mínimo | 4 s mínimo, en la petición y en el prompt (`wanClipSeconds(..., { minS: 4 })`) |

`videoParams` (`src/connectors/higgsfield/adapter.ts`) envía exactamente lo que Higgsfield aceptó al cotizar:
`{model, mode: "generate", prompt, resolution: "720p", duration, aspect_ratio: "9:16", generate_audio: true, use_unlim: false, medias}`.
Por si llega un `start_image` o `auto`, el adapter los convierte en `image_references` y `9:16`.

**Coste:** 12 créditos por 12 s en la cotización (Happy Wan Prime, unos 30 créditos por 10 s a 720p). No se presupuesta
antes de generar (regla del dueño); el gasto real se registra después.

## Base de datos

Migración `0094_muse_video`: el CHECK de `clip_model` (vídeos y grupos del lote) admite `muse_video_2_0`.

## Pruebas

`tests/muse-video.test.ts` (selectores, duración, `videoParams`, nombres que escribe el dueño),
`tests/video-clip.test.ts` (réplica completa con Muse) y `tests/desde-cero-wan.test.ts` (desde cero sin `start_image`
ni vídeo de acción, 4 s). Falta la prueba real en producción tras publicar.

## Cambios en todas las tomas de las réplicas (orden de Emmanuel, 18/12/2026)

«En todas las tomas tienen que haber cambios. […] Más cambios de escenario, de las personas, en general más cambios de
diseño, todo. Excepto el producto, a no ser que escoja yo una variante diferente.» Vale para las réplicas con Muse 2.0.

Causa: `WAN_NEW_LOOK` lo pedía en una frase general, pero el desglose describía cada toma con el decorado del original.

- Desglose (`MUSE_CHANGES_PER_SHOT`, `analysis.ts`): cada toma lleva «New design:» con cinco cambios concretos como mínimo.
- Clip (`museNewDesign`, `clip.ts`): bloque al principio con cada toma y sus segundos. Solo con el vídeo de referencia
  adjunto y nunca al corregir un plano suelto, que se empalma con el clip ya hecho.
- Siguen mandando el tipo de sitio de cada toma, la apertura aprobada, las fotos que él elige y la tarjeta.
- Wan, Happy Wan y Genjutsu no cambian. Los desgloses ya hechos reciben solo el bloque del clip.
