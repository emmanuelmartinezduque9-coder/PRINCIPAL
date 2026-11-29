# Ejemplos aprobados: que cada resultado bueno enseñe (29/11/2026)

Encargo de Emmanuel, por el coordinador. Cada vez que aprueba una imagen, un clip o un montaje, queda un **ejemplo
aprobado** con todo lo que lo produjo. Cuando rechaza, queda el motivo. En generaciones parecidas, el desglose recibe 1 o
2 ejemplos aprobados como guía y los rechazos parecidos como «evitar». Un montaje aprobado queda como **caso propuesto**
para `casos-aprobados/`. Nunca se crean reglas nuevas: esto son ejemplos, no reglas.

## Reutiliza lo que ya hay

- **La captura** sale de las señales del aprendizaje (`learning_signals`, `src/server/videos/aprendizaje/senales.ts`).
  Esas señales ya se guardan al aprobar o rechazar (`approveResult`, `rejectRound`, `approveEdit`, `rejectEdit`) y en el
  barrido, con una clave idempotente. Cada señal nueva `aprobado`, `rechazado`, `montaje_aprobado` o `montaje_rechazado`
  crea su ejemplo con la misma clave (`source_key`). El banco de fondos (`addApprovedToBank`) sigue igual.
- **Las reglas fijas** se respetan:
  - nada prohíbe marcas;
  - nada se generaliza: un ejemplo es un caso, no una regla;
  - lo que pone la tarjeta sigue mandando.

## Tabla `approved_examples`

| Campo | Qué es |
| --- | --- |
| `source_key` (único) | La de la señal que lo creó |
| `stage` | `imagen`, `clip` o `montaje` |
| `outcome` | `aprobado` o `rechazado` |
| `reason` | Motivo del rechazo (su texto, sin el prefijo «Corrección automática: del dueño:») |
| `video_id`, `product_id`, `batch_id`, `generation_id`, `result_id`, `edit_run_id` | De dónde sale |
| `card_kind` | `videos.kind` |
| `note`, `adaptation` | Lo de la tarjeta, tal cual |
| `prompt` | El prompt final que se envió (`generations.request.prompt`; en el montaje, el resumen de su ficha) |
| `references` | `[{ papel, origen }]`: el manifiesto de la generación (composición, avatar, artículo, entorno, Pinterest, la suya…) |
| `model`, `settings` | El modelo y los ajustes (resolución, uso del frame, número de candidatas, modelo del clip…) |
| `song_id`, `variant_id` | Canción y variante |
| `scene_types` | Los sitios del desglose (`places`), para buscar parecidos |
| `case_status` | Solo en montajes aprobados: `propuesto` hasta que un chat lo convierte en caso (`creado`) o se descarta |

## Guía en el desglose (`ejemplos.ts`, `examplesFor(video)`)

**Qué se pasa:**
- Hasta 2 aprobados de la misma etapa de imagen y clip, por este orden:
  1. del mismo producto;
  2. del mismo tipo de tarjeta y algún sitio en común;
  3. del mismo tipo de tarjeta.
- Hasta 3 motivos de rechazo parecidos.
- Nunca el propio vídeo.

**Cómo va:** al final de las instrucciones del desglose (`analysis.ts`), en un bloque en español:

> «Ejemplos que Emmanuel aprobó en vídeos parecidos (guía del nivel de detalle y de cómo se escribieron; no copies
> personas, caras, marcas, producto ni texto de otro producto; la tarjeta de este vídeo manda) … Lo que rechazó en
> vídeos parecidos (evítalo): …»

Cada prompt va recortado a 900 caracteres.

**Constancia:** qué ejemplos se usaron en cada desglose (`video_analyses.example_ids`), para medir en «Mejoras» si los
vídeos que los llevaron se aprueban a la primera más que los que no.

## Casos propuestos

Un montaje aprobado (en la app: `approveEdit`) deja el ejemplo con `case_status = 'propuesto'`. En «Mejoras» (solo el
dueño) y en `GET /api/mejoras/casos-propuestos` (Markdown, para el coordinador) sale la lista. Cada uno lleva el
esqueleto del JSON de `casos-aprobados/<producto>-<n>.json`: los datos de la tarjeta y el montaje, con
`comprobaciones: []` por rellenar. Un chat lo completa siguiendo `docs/casos-aprobados.md` y lo marca `creado`. No se
crea ningún archivo de casos solo, porque las comprobaciones las decide quien revisa el vídeo.
