# Adaptación: modelo por segmento, audio obligatorio y conocimiento funcional del producto

Orden de Emmanuel del 03/12/2026. Corrige cuatro fallos de la adaptación de conceptos: inventa la forma,
instalación o funcionamiento del producto; omite acciones de la tarjeta; elige mal entre Seedance y
Genjutsu; entrega vídeos sin el diálogo ni el audio pedidos.

## Caso real comprobado: ReifenGlanz, vídeo 13 (id 143, lote 17, 29/11/2026)

Hechos verificados (base de producción, archivos y transcripción local con faster-whisper «small»):

- Tarjeta `kind = adaptacion_concepto`, `clip_model = hf_mult_motion_control` (Genjutsu Motion Transfer),
  `audio_mode = cancion`, `song_id = 45`, `hook_seconds = 4`, sin cuerpos.
- `DEFAULT_CLIP_MODEL_CHOICE = MOTION_TRANSFER` (`src/lib/clip-models.ts:42`): la tarjeta de adaptación
  salió con Motion Transfer por el valor por defecto, no por una elección expresa.
- El clip generado (`63ed50bb…`, 14,04 s) **no tiene pista de audio**: Motion Transfer no genera sonido.
  El prompt pedía diálogo alemán y «Keep the full generated audio for the edit», pero el modelo no podía
  producirlo y nada lo detectó antes de gastar.
- Montaje `edit_runs` 327 `done`: pone la canción 45 («rock that body x outside»).
- MP4 final (`/Volumes/T7/ReifenGlanz - 13 - 2026-12-03.mp4`, 15,8 s): pista AAC con música
  (media −23,9 dB, pico −7,7 dB); la transcripción no encuentra ninguna voz. El diálogo nunca existió.
- Hipótesis aún no verificadas: si el desglose omitió acciones (desembalaje antes de instalar, colores en
  tres lugares) en el clip real; requiere revisión fotograma a fotograma del MP4.

## Regla expresa de selección de modelos (prevalece sobre la de antes)

1. **Adaptación** sin modelo elegido expresamente en esa tarjeta ⇒ **Seedance** para todo el vídeo. La
   referencia aporta idea y estructura; parecido de movimientos no la convierte en Motion Transfer.
2. **Solo gancho + Genjutsu** ⇒ Genjutsu solo en el gancho. Cuerpo: el seleccionado a mano se reutiliza tal
   cual; cuerpo nuevo descrito (o pedido con Seedance) ⇒ Seedance; sin cuerpo ni descripción ⇒ se recupera el
   contexto existente (cuerpos de biblioteca) como hoy.
3. Selección expresa vigente (de la tarjeta, del grupo en el lote o una instrucción clara por segmento)
   prevalece sobre el valor por defecto. Dos instrucciones expresas contradictorias ⇒ pregunta antes de gastar;
   nunca cambio silencioso.
4. Sin selector nuevo: se corrige la interpretación de los controles y notas que ya hay.

## Plan por segmento (antes de generar)

Cada segmento guarda: función narrativa, requisitos del usuario (cita literal), modelo efectivo, motivo del
modelo, referencias, duración, **audio esperado**, dependencias y resultado visible. El modelo efectivo sale
de las reglas de arriba, no del redactor de prompts. Tomas narrativas ≠ llamadas al proveedor.

## Contrato de audio

Por segmento: hay diálogo o no, quién habla, quién calla, idioma, texto exacto o intención, sincronía con la
acción, ambiente, música y su procedencia, y qué pistas conserva el montaje.

- «La mujer no dice nada» ⇒ ella no habla; los demás sí. «Los policías hablan en alemán» ⇒ voz audible en
  alemán (no subtítulos).
- Si el segmento exige diálogo y el modelo efectivo no genera audio (Motion Transfer), se detecta **antes de
  gastar** (pregunta o cambio a Seedance solo si la regla lo permite).
- Seedance con diálogo: `generate_audio: true` en el payload real (ya lo hace `clip.ts`); el diálogo literal
  en el prompt.
- Montaje: un segmento con diálogo conserva su voz; la canción se mezcla por debajo, nunca la sustituye. La
  regla de quitar el audio del cuerpo no se aplica a segmentos hablados.
- Verificación antes de «hecho»: pista existe, no silenciosa, voz presente (Whisper ya disponible en
  `montador/doblar.py`), idioma esperado, frases sin truncar. Una pista vacía no satisface el diálogo.

## Conocimiento funcional del producto (no es estilo)

`estilo-competencia.ts` hoy mezcla estilo y función, y `competitorStyleReady` deja continuar tras 3 h.
Se separa:

- **Estilo** (ambiente, composición, ritmo): puede faltar con alternativa.
- **Conocimiento funcional** (geometría, componentes, accesorios, punto de fijación, orientación, secuencia
  de montaje, activación, condiciones, resultado, diferencias por variante, desconocidos), cada afirmación con
  fuente y estado `observada | documentada | solicitada | inferida | desconocida`. Por toma analizada: fuente
  y hash, inicio/fin, variante, componentes, punto de instalación, orientación, manos, estado inicial/final,
  control, resultado e incertidumbres.
- Un timeout nunca convierte lo desconocido en verificado. Si la tarjeta pide instalar/activar y no hay
  evidencia, el vídeo queda en espera (dependencia reanudable en la cola existente) y los demás siguen;
  cuando llega la evidencia se rehacen los planes pendientes construidos sin ella, sin tocar trabajos aceptados.
- Caché por propietario, producto, variante, fuentes, versión del análisis, cobertura y correcciones; una
  corrección nueva invalida la síntesis antigua.

## Multiusuario

Todo se resuelve por el propietario del vídeo/producto; nada se asigna a un usuario por defecto ni reutiliza
activos privados de otro.

## Implementación

03/12/2026, rama `adaptacion-seedance-audio`, sin commit ni generaciones de pago. Informe de entrega y límites: [adaptacion-seedance-audio-resultado.md](adaptacion-seedance-audio-resultado.md).

La migración `0076` permite `videos.clip_model = null` y retira el default de la base de datos. El borrador conserva `clipModelExplicit` y no convierte lo mostrado por el selector en una elección. `resolveVideoClipModel` decide Seedance para adaptación sin elección; gancho/réplica conservan su recorrido. Los modelos históricos guardados no se reinterpretan porque no acreditan su procedencia. La elección de grupo solo se aplica a tarjetas sin elección propia y sin clip enviado.

`segment-plan.ts` calcula modelo y motivo por segmento, reutilización manual y compatibilidad con diálogo. `card-plan.ts` conserva el texto original y el mapa de órdenes, segmentos, citas, evidencia, prompt y comprobación. El diálogo incluye hablante, silencio individual, idioma y frase; una adaptación nueva sin contrato por segmento no continúa. Una contradicción expresa o diálogo con Motion Transfer se lleva al recorrido existente de pregunta de cumplimiento antes de enviar al proveedor. Adaptación Seedance completa no genera otro cuerpo por cada toma; el gancho Genjutsu y cuerpo nuevo Seedance siguen siendo partes distintas del recorrido existente.

El conocimiento físico queda separado del estilo, con afirmaciones y tomas trazables. `functional-dependency.ts` exige cobertura real para instalación/activación/demostración, invalida únicamente planes pendientes y reanuda mediante `kickVideo`. El timeout del estilo no acredita función. Las claves y los activos quedan por propietario/producto/variante/versión/correcciones; la síntesis registra el alcance parcial realmente consultado. `clip.ts` y `desde-cero.ts` anexan fotogramas físicos verificados al manifiesto final, sin desplazar identidades ni producto.

El contrato de voz llega a `EditSpec`, al plan Python y al MP4 final. Topaz conserva el audio mediante remux desde su clip original del mismo vídeo, también antes de empalmar partes y al descargar el clip desde su ruta HTTP. La mezcla recupera la voz y baja la canción. Whisper exige voz en el idioma pedido y frase literal completa; audio vacío, voz ausente o revisión negativa/fallida impiden «hecho».

Se añadieron `tests/adaptacion-seedance-audio.test.ts`, `tests/adaptacion-audio-montaje.test.ts` y `tests/clip-model-explicit.test.ts`; se ampliaron las pruebas existentes de competencia, payload Seedance, adaptación entre cuentas y desglose. No se ejecutó Vitest: lo ejecuta Emmanuel con PostgreSQL. La validación visual de un vídeo real sigue pendiente; el plan histórico 143 no es un vídeo aprobado. El informe de entrega enumera las comprobaciones estáticas, la cobertura de los 24 casos y los límites de reconocimiento de acciones, visión parcial, tiempos y transcripción.


## Respaldo de diálogo (04/12/2026)

Orden posterior del dueño, caso PlusterMaler 233 / lote 41: la comprobación final
de Whisper ya no bloquea el montaje por diálogo ausente, truncado o sin confirmar.
Si no pasa, se sintetizan las frases literales con ElevenLabs, en el idioma y las
ventanas del contrato, y se mezclan bajando la canción mientras hablan. Se comprueba
de nuevo el MP4. Si tampoco pasa o falla la recuperación, se acepta el montaje
con un aviso interno en notas, sin pregunta ni regeneración. La voz nativa que
supera la comprobación se conserva sin síntesis. Nunca se usa Higgsfield para voz.
