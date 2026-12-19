# Audio nativo y Genjutsu completo

Si todas las tomas proceden de Wan 3.0 Prime, Happy Wan Prime o Seedance, la ficha conserva su audio. El montaje sigue los cortes de imagen y baja la canción elegida cuando suena la voz. Ni «Traducción», ni la nota de la tarjeta, ni la verificación de diálogo activan ElevenLabs en estos vídeos.

Higgsfield no admite `generateAudio` en Genjutsu Motion Transfer ni Object Swap. Se mantiene el audio de la fuente o la canción elegida, con traducción si se solicita.

Una réplica de Motion Transfer con un único clip de la fuente completa se monta desde el primer fotograma hasta el último a velocidad normal. El audio original empieza en cero. La edición de referencia aporta los rótulos y sus tiempos. La revisión usa la duración de la fuente. Por ejemplo, con 15,8 s de fuente y 13,2 s de edición se conservan los 15,8 s, con redondeo a 24 fps. Las réplicas parciales y las de varias tomas conservan sus reglas de montaje.

## La música de la referencia nunca se corta con los planos (18/12/2026, vídeo 564 de SegensSchein)

Al montar una réplica, cada plano pierde unos fotogramas en el corte. `audio_propio.py` recortaba la canción igual que la
imagen y en cada cambio de plano pegaba un salto (0,09 → 0,26 → 0,30 → 0,59 → 0,76 s). Ahora `continuo()` la deja sonar
seguida desde el primer fotograma. Si la referencia trae diálogo, solo la voz y los efectos siguen a la imagen y la música
(separada con BandIt) va seguida. Si la separación falla, queda la referencia entera alineada, como antes.
