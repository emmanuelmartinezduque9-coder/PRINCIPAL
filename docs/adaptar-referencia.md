# Adaptar referencia: el método a mano, dentro de la app

Orden de Emmanuel (18/12/2026): «Quiero que veas cómo trabajaste y los procesos que necesitaste desde cero a terminado
con los videos que yo aprobé, con las correcciones que yo te hice… Quiero que añadas a la aplicación para que pueda
hacer eso sin tener que depender de ti».

Base: los ~35 vídeos hechos a mano del 04/12 al 17/12 (EisWerk, TaschenKniff, WimpernSchwung, BecherWacht, GrummelBall,
MuffelGrün…), con lo que él aprobó y corrigió. Todo está en `docs/adaptar-referencia-proceso-manual.md` (vídeo a vídeo,
prompts aprobados literales, 30 reglas con su caso de origen y las 13 decisiones que se tomaban a criterio).
La skill del chat `.claude/skills/adaptar-a-mano` y `scripts/a-mano/revisar_plan.py` son la versión manual de esto.

## Qué es

Un tipo de vídeo nuevo, **«Adaptar referencia»** (`videos.kind = 'adaptar_referencia'`). Se pega el enlace de cualquier
reel (aunque no tenga nada que ver con el producto) y la app hace sola lo que hacía el chat:

1. **Desglose segundo a segundo.** Cortes medidos, transcripción de lo que se dice, rótulos. El gancho (desde el
   segundo 0 hasta que aparece el producto o el primer gran cambio de escena) se mira a 6 fotogramas por segundo; el
   resto a 2. Cada toma lleva `papel`: `gancho`, `cuerpo` o `cta`.
2. **Gancho copiado desde el segundo 0.** Mismo mecanismo, mismas acciones, mismo orden y mismos segundos; solo cambia
   el objeto (su producto con la variante elegida) y el sitio (equivalente del país, o la tienda que pida la tarjeta).
   Ejemplos aprobados: regalo de un vinilo → regalo de la EisWerk con papel de EisWerk; vaso de Starbucks → BecherWacht
   en Starbucks; trabajadora de tienda reponiendo → trabajadora de Aldi con cajas rosas de EisWerk.
3. **Cuerpo de siempre del producto** (no el de la referencia). Se guarda en el producto (`products.body_recipe`,
   texto, editable en la ficha). Si no hay, se copia del vídeo más viral de la competencia (`competitor_style_cache`);
   nunca se inventa. Valores iniciales:
   - EisWerk: sacar la máquina del congelador hacia la cámara, congelada y con escarcha → echar los ingredientes de
     una receta con sentido (Oreo, vainilla, M&M's…) → tapa y encender → quitar la tapa y enseñar el helado → cuchara.
     En primera persona en la cama o el sofá navideño, salvo que la tarjeta pida otro sitio.
   - TaschenKniff: el bolso doblado → desdoblarlo → enseñarlo → volver a doblarlo → colgarlo con el mosquetón en un
     segundo bolso.
4. **CTA en los 2 últimos clips**, con la palabra clave de comentario del producto.
5. **Imágenes**: una por sitio (no una por toma). Se adjuntan el fotograma de la referencia como guía de encuadre (en el
   gancho, el del segundo 0–0,3), la foto de la variante y su caja, personas reales del país y Pinterest del sitio.
   Se para en la aprobación de imágenes como siempre; «¿Qué corrijo?» rehace solo esa.
6. **Clips**: por defecto Happy Wan Prime. El gancho lleva el tramo de la referencia como `video_references` y el prompt
   con cada tramo y sus segundos. Excepción: el gancho 3-2-1 (sábana/cuenta atrás) va con Seedance, imagen limpia y
   sin vídeo de referencia. Lo que se dice va traducido y literal en el prompt con audio nativo; nunca ElevenLabs encima.
   Frases fijas: «ORGANIC VIDEO FILMED WITH AN iPHONE, NOT AN AD», «natural fast movements at real speed, no slow
   motion», «every action already under way», descripción exacta del producto, «No text, no subtitles».
7. **Control antes de los clips** (`src/server/videos/adaptar-control.ts`, misma lógica que `revisar_plan.py`): gancho
   con tramos seguidos desde 0, mirado a ≥6 fps, imagen de inicio del fotograma ≤0,3 s, cada tramo en el prompt;
   al menos un cuerpo con su fuente; cada toma con su acción; voces literales con audio nativo. Si falla, el motor
   rehace el plan solo (no pregunta al dueño).
8. **Montaje**: rótulos de la referencia traducidos con `texto06b.py` a 74 px; CTA en los 2 últimos; canción elegida,
   con el drop en el corte donde aparece el producto o empieza la preparación; cada toma dura lo mismo que en la
   referencia o menos; clips lentos acelerados hasta 1,6×; cada clip entra ya en movimiento.
9. **Descripción** del vídeo en el idioma del país (gancho, beneficio, CTA de comentario y hashtags), guardada y visible
   junto al vídeo montado.

## Dónde está en el código

- `drizzle/0095_adaptar_referencia.sql` y `src/db/schema.ts` amplían los tipos de vídeo y de desglose. Las tarjetas de lote son filas de `videos`. La referencia sigue siendo obligatoria. La migración carga las dos recetas y añade `videos.post_description`.
- `src/lib/video-por-tomas.ts` identifica los tipos que comparten el flujo de imágenes, aprobación, clips y mejora de resolución. `src/server/videos/brief.ts` acepta la idea opcional. `src/lib/clip-models.ts` resuelve Happy Wan Prime por defecto.
- En `src/server/videos/analysis.ts`, la primera lectura a 2 fps identifica la revelación y los cortes. Se añaden las muestras intermedias hasta 6 fps en el gancho y se entrega la secuencia cronológica al desglose. `habla-referencia.ts` transcribe y traduce. Las frases explícitas de la tarjeta tienen prioridad por toma.
- `reglas/adaptar-referencia.md` contiene los cinco ejemplos aprobados. La fuente del cuerpo se decide en el servidor. Primero se usa `products.body_recipe`, después el primer reel ordenado por visualizaciones de `estilo-competencia.ts`. Si no hay caché se intenta construir. Sin material útil se registra el uso de la ficha en `internalNotes` y en el registro del servidor.
- `adaptar-control.ts` comprueba el plan, agrupa el intervalo del gancho y prepara su referencia de vídeo. Si hay errores, `analysis.ts` hace una segunda petición con los fallos. Si persisten, deja el desglose fallido y detiene el vídeo. `desde-cero.ts` vuelve a comprobar las tomas y la petición final antes del envío. El fotograma cero guía el encuadre. La cuenta atrás con manta usa Seedance sin vídeo.
- `tomas.ts`, `tramos.ts`, `frame.ts`, `pinterest.ts`, `generations.ts`, `lote.ts` y `autopilot.ts` comparten la producción por escena y toma. La adaptación reutiliza la imagen al volver al mismo sitio.
- `edits.ts`, `montaje-nube.ts` y `voces-desde-cero.ts` mantienen el audio nativo. `montador/montar_auto.py` limita la duración a fotogramas completos, conserva el inicio del gancho y permite acelerar el cuerpo sin diálogo hasta 1,6×. `montador/montador.py` valida la velocidad y sincroniza el audio.
- `publications.ts` genera la descripción al terminar el montaje y comprueba su identificador antes de guardarla. `src/components/videos/step-edit.tsx` permite copiarla. La elección del tipo está en `new-batch.tsx` y `brief-panel.tsx`. «Cuerpo de siempre» se edita en `src/components/products/product-fields.tsx`.
- Pruebas específicas en `tests/adaptar-referencia.test.ts`, `tests/rules.test.ts` y `montador/test_montar_auto.py`. El flujo completo con PostgreSQL se comprueba con `tests/flujo-automatico.test.ts`.
