# Voz nativa en «desde cero» con Wan 3.0 Prime (09/12/2026)

Caso: vídeo 77 de EisWerk (id 301, lote 62). Queja de Emmanuel: la voz era de ElevenLabs superpuesta, no la del clip;
se oía la música de la referencia; la letra de la canción se tomó por habla en español.

## Lo que se midió
- Los clips de Wan sí traían la voz alemana pedida en el prompt: separada con BandIt, el clip 2 dice «Bitte, die wünsche
  ich mir zu Weihnachten.» (Whisper: alemán, 0,92).
- Los tres clips que recibieron el tramo de la referencia como `video_references` (clips 2, 3 y 10) traían la pista de
  música más fuerte (−24, −20 y −15,6 dB): el 3 decía «Okay, fine.» en inglés (la frase de la referencia) y el 10 llevaba
  la música navideña de la referencia. Wan 3.0 Prime copia el audio del vídeo que recibe.
- El montaje 568 mezclaba el audio entero de cada clip debajo de la canción ×2,6; la voz nativa quedaba tapada, la
  comprobación no la oía y el respaldo pegó «Leute, das müsst ihr unbedingt sehen!» con ElevenLabs.
- El revisor tomó «Jingle Bell Swing» (letra de la canción elegida, «Jingle Bell Rock») por habla en español: para las
  canciones de la biblioteca no tenía letra con la que comparar.

## Decisiones (mecanismo, sin reglas nuevas)
1. El tramo de la referencia que se pasa a Wan va sin sonido (`wanActionReference`, como ya hacía Genjutsu).
2. En el montaje de «desde cero» con Wan, cada clip se separa con `doblar.py separar` antes del montador y entra solo con
   sus efectos y, si la toma habla, con su voz. La música del clip no entra nunca. La voz se quita si la toma no tiene
   frase en el desglose o si Whisper la oye con seguridad (≥ 0,7) en otro idioma (`voz-nativa.ts`).
3. Si algún clip conserva su voz nativa, ElevenLabs no se pega encima; si Whisper no confirma la frase, queda anotado y
   lo juzga el revisor.
4. El revisor oye la canción elegida de la biblioteca (Whisper sobre la canción sola) y una frase cuenta como letra si
   ≥ 70 % de sus palabras están en ella.

Complementa a los PR #146 (diálogo por toma, respaldo solo donde no habla nadie) y #149 (la voz sobre la canción; desde el 23/12/2026 la canción ya no baja, orden de Emmanuel; antes ducking con la voz
de Wan, cortes en el beat).
