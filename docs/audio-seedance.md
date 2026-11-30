# Los clips de Seedance con su sonido (Emmanuel, 30/11/2026)

Pedido literal: «está generando todos los vídeos sin audio… necesitan el puto audio para que tengan sentido; lo único
que no se genera de audio en Higgsfield son las traducciones».

## Generación (`src/server/videos/clip.ts`)

- Seedance 2.5 se pide siempre con `generate_audio: true`, tanto en la réplica como en el resto generado. «Desde cero»
  ya lo pedía en las tomas habladas.
- Cuesta lo mismo: 36 créditos a 12 s, 480p y 9:16, con audio y sin él (cotizado el 30/11/2026).
- Al final del prompt va `seedanceSound(idioma)`. Pide el sonido de la escena sincronizado con la imagen: ambiente,
  el ruido de cada acción, y las voces y reacciones de la gente tal como pasan. Lo que se diga va en el idioma del
  anuncio, sin música y sin narrador, porque la música la pone el montaje.
- Genjutsu sigue con el audio del vídeo original y Wan con el suyo.

## Montaje (`montador/audio_propio.py` y `src/server/videos/audio-propio.ts`)

Después del montador, en los tramos de los clips de Seedance (detectados por el modelo de su petición) suena el sonido
del propio clip:

| Lo que suena en el montaje | Tramos de Seedance |
|---|---|
| Audio de la referencia, sin canción | El sonido del clip **sustituye** al de la referencia en las escenas que Seedance se inventa (resto generado), porque el audio de la referencia no casa con ellas. El gancho o el clip que **replica** la referencia conserva el audio de la referencia, que va sincronizado con él (mismos tiempos). |
| Canción elegida | El sonido del clip va **debajo** de la canción, 8 dB por debajo del volumen de la canción en ese tramo (medido en cada tramo). La canción manda y la escena se oye. |
| Nada (montaje mudo) | El sonido del clip. |

- Un tramo cuyo clip no trae sonido (los generados antes de este cambio) se queda como estaba y la nota lo dice.
- Si en el clip se habla en otro idioma que el del anuncio (Whisper, frases de al menos 2 palabras), su sonido no se usa
  en ese tramo. Seedance no traduce: las traducciones van con ElevenLabs y nunca con Higgsfield.
- Con «Traducción», la voz de la referencia se dobla como siempre con ElevenLabs. La comprobación final del doblaje no
  juzga los tramos con sonido propio: no vienen de la referencia y ya se miró ahí el idioma.

## Comprobación tras montar

Cada tramo donde se puso el sonido de un clip tiene que sonar (más de −50 dB) y no pasar de −1 dBFS. Si no se cumple,
el montaje no se da por hecho. Lo medido en cada tramo (nivel del clip, de la canción, la ganancia y lo que suena al
final) queda en las notas del montaje.
