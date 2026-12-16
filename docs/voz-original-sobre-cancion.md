# La voz de la referencia sobre la canción elegida (16/12/2026)

**Caso real:** EisWerk, vídeo 130 (id 502). Réplica con Genjutsu y «navideña2». La referencia dice en alemán «Eins, zwei,
drei. Mal sehen, wie es geworden ist.» y el montaje salía solo con la canción.

**Causa:** Genjutsu entrega el clip mudo. `habla-referencia.ts` solo escucha la referencia cuando el clip genera su audio
(Wan, Seedance), y con canción elegida el montaje no lleva el audio de la referencia.

**Arreglo:** `src/server/videos/voz-original.ts` + `montador/doblar.py voz-original`. Se transcribe la referencia, se separa
habla de canto, se aísla esa voz y se pone sobre la canción en su momento con `doblar.py encima --elegida`, que comprueba con
Whisper que se oye. No usa ElevenLabs ni créditos.

- Solo frases ya en el idioma del anuncio; las de otro idioma son de «Traducción».
- No entra con «Traducción», voz nativa, conceptos, «desde cero», canción personalizada ni si se pidió quitar la voz.
- Si falla, queda la canción y el montaje lleva un aviso en sus notas.

# Mismos permisos para todos (16/12/2026)

Orden de Emmanuel: quien usa la app corrige, rehace, genera y gestiona igual que el dueño. Corregir o rehacer una imagen o
un clip es de quien creó el vídeo (se paga con su Higgsfield). Solo la administración de cuentas sigue siendo del dueño:
personas y contraseñas, cuentas de Higgsfield, conexión del Mac, topes de gasto y la cola de arreglos de código.
