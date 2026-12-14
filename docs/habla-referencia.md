# Lo que se dice en la referencia pasa al clip (14/12/2026)

**Caso real:** vídeos 444 y 446 del lote 119 (EisGrinch), réplicas con Happy Wan Prime. Las dos referencias abren con
una cuenta atrás hablada: «Eins, zwei, drei – mal sehen, wie es geworden ist». El vídeo salió sin esa frase: la persona
balbuceaba algo sin sentido («Das ist ein Schuss…») y el montaje lo dejaba bajo la canción. Pasaba en casi todos los
lotes con gancho hablado.

**Causa:** en el desglose nadie escuchaba la referencia. El plan de la tarjeta (`card-plan.ts`) solo lee la tarjeta, así
que `audio.dialogue` salía vacío (incluso decía «Transcripción del audio original» como dependencia, sin hacerla), y sin
tarjeta ni siquiera había segmentos. El prompt de Wan solo decía «si la referencia habla, consérvalo» sin la frase, y el
montaje y el revisor daban «no hay diálogo requerido».

**Arreglo** (`src/server/videos/habla-referencia.ts`):

1. En el desglose, si el clip genera su propio audio (Wan, Happy Wan, Seedance) y ni la tarjeta, ni un concepto, ni
   «desde cero» ponen ya la frase, se transcribe el audio de la referencia con Whisper (`doblar.py transcribir`) y se
   separa habla de canto (`classifySpeechDetailed`, el mismo de doblaje). Una canción nunca es diálogo.
2. Cada frase hablada pasa al idioma del anuncio, con los cambios de lo dicho que pida la tarjeta (p. ej. Eiswerk →
   EisGrinch), y queda en el plan como `referenceDialogue` con sus segundos.
3. El prompt del clip lleva «SPOKEN DIALOGUE — MANDATORY» con la frase exacta y sus segundos (`phaseOrders`).
4. `requiredDialogue` la incluye: el montaje conserva la voz del clip por encima de la canción y el revisor comprueba
   que se oye en el idioma del país.

Si Whisper o el clasificador fallan, el desglose se para con el motivo (no se adivina si había diálogo).
Pruebas: `tests/habla-referencia.test.ts`.
