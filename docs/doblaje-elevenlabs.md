# Doblaje con ElevenLabs

Orden fija del dueño, 27/11/2026: jamás gastar créditos de Higgsfield en traducciones o doblajes.

El servidor usa ELEVENLABS_API_KEY exclusivamente en la cabecera xi-api-key:
- POST https://api.elevenlabs.io/v1/dubbing: multipart con file (solo voz), target_lang ISO 639-1, source_lang=auto, num_speakers=0, watermark=false y drop_background_audio=true.
- GET /v1/dubbing/{dubbing_id}: consultar hasta dubbed o failed.
- GET /v1/dubbing/{dubbing_id}/audio/{target_lang}: descargar el resultado autenticado.

Se conserva separar → doblar solo voz → mezclar sobre música y efectos originales → comprobación final. También las reparaciones de frases usan ElevenLabs. Cada petición tiene un timeout de 120 segundos; el montaje espera hasta diez minutos por ejecución y devuelve el trabajo pendiente a la cola. Tras una hora se detiene. Los errores no contienen claves ni cuerpos remotos.

dubs guarda dubbing_id en job_id, quoted_credits=0 y credits_spent=0; mantiene language ISO 639-3 para reutilizar las filas existentes. El trabajo enviado se recoge tras un fallo local sin reenviarlo. Un envío dudoso detiene el montaje y requiere que la persona lo pida de nuevo. La comprobación final permite un único reintento completo; el historial persistente limita a dos envíos completos con ElevenLabs por vídeo, source_sha256 e idioma.

Referencia de los endpoints solicitados: https://elevenlabs.io/docs/api-reference/legacy/dubbing/create (la documentación actual los clasifica como legacy).

## Que a ElevenLabs solo llegue habla y que ninguna canción se traduzca (27/11/2026)

ElevenLabs traduce cualquier voz que reciba. Lo que recibe es `dialogue-only.mp4`: la pista de voz de BandIt con TODO
silenciado fuera de las ventanas de habla (`doblar.py rescatar`: lo que la voz tenga fuera vuelve a la música, que suena
igual). Las canciones se colaban por la comprobación final, no por la separación: oía un verso en inglés en la música
(«Christmas party happened» del 72, «That's why I love, Nestle Crunch» del 86), la decisión lo daba por habla, quedaba en
`forzar` y el siguiente doblaje trataba ese tramo como diálogo («Rockin' around the Christmas tree» del 72, «I never lose a
car on you» del 86). Ahora:

1. La comprobación final solo da por diálogo sin traducir una frase **conversacional de la pista de voz**. Lo que suena en
   inglés en la música o en la mezcla se deja: es la canción.
2. `forzar` nunca convierte en habla una frase que la decisión da por canto, y un tramo forzado sin frase se dobla con lo
   que tenga la VOZ, nunca con la voz de la música.
3. **Letra traducida** en el vídeo montado: no se dobla otra vez. `doblar.py restaurar` pone el audio ORIGINAL en esos
   tramos del doblaje guardado (con fundidos), el tramo queda en `cantar` y el vídeo se vuelve a montar. Máximo
   `MAX_RESTORES`; si aun así sigue, el montaje se para con el motivo, nunca «hecho» con letra traducida.

## «Traducción» y la canción intacta (29/11/2026)

Emmanuel: en las ediciones traducidas se bajaba la canción, se quitaba la voz de quien canta y las traducciones quedaban
mal. Orden:

1. Botón **«Traducción»** en la tarjeta y en cada fila del lote (`videos.dub_dialogue`), apagado por defecto
   (`dubDialogueOf` = `=== true`). Idioma: el del producto. Marcado ya no fuerza nada: siempre se decide habla o canto.
2. **Mezcla nueva** (`doblar.py mezclar --ventanas`): fuera de las ventanas de diálogo, `mix.wav` (el original) tal cual,
   sin separador ni limitador; dentro de cada ventana (0,12 s antes, 0,2 s después, fundidos de 60 ms), música + efectos
   de BandIt (la voz cantada va en la música) + la voz doblada; el recorte suave solo donde hay doblaje. Prueba:
   `test_con_ventanas_fuera_suena_el_original_identico_y_dentro_solo_cambia_la_voz` (fuera: ±0,3 dB y correlación > 0,99).
3. **Traducción**: Claude marca cada frase de habla como «clara» o no; una dudosa no se dobla. Tras doblar, si una frase
   no dice lo mismo o no suena natural, se quita de la mezcla (vuelve el original) en vez de pedir otra; si ninguna queda
   bien, la edición va con el audio original.

## «Traducción» al pedir el lote y al cambiarla con el vídeo montado (29/11/2026, queja del dueño)

- El borrador del lote nuevo (`new-batch.tsx`) lleva «Traducción · al <idioma del producto>» en cada tarjeta y una
  para todo el lote en la barra de abajo (pone todas las tarjetas igual y la reciben las nuevas). Apagada por defecto.
  Se guarda al crear: `videos.dub_dialogue = true` en cada vídeo marcado y `batches.dub_dialogue` (solo registro; manda
  la del vídeo). El primer montaje ya dobla el diálogo con ElevenLabs. Nunca Higgsfield.
- Con canción elegida o «desde cero» no aparece: el diálogo de la referencia no suena.
- En el tablero (o la tarjeta), cambiarla en un vídeo ya montado (o con el montaje fallido) rehace SOLO el montaje
  (`remountForTranslation` en `edits.ts`): ni imagen ni clip, sin preguntar. Con un montaje aún en cola, su ficha se
  pone al día. La fila muestra «montando con el diálogo doblado» mientras tanto.
- Si se cambia mientras un montaje ya se está ejecutando, ese montaje termina y, al ver que la «Traducción» ya no es
  la que usó, pone otro en cola solo (`remountIfTranslationChanged` en `montaje-nube.ts`).

## La voz del doblaje es la del hablante; «¿Qué quieres cambiar?» puede rehacerla (30/11/2026, vídeo 165)

**Caso.** EisWerk, vídeo 165 (lote 18): una mujer grita de alegría («Oh my god, this is perfect for me! I got it!») y el
doblaje sonaba a hombre susurrando. Emmanuel lo pidió en «¿Qué quieres cambiar?» y el montaje salió igual: el cambio
solo podía tocar rótulos, textos, canción y doblar sí/no; Claude puso «doblar: sí» (ya lo era), se reutilizó el mismo
doblaje y el resumen dijo que se había regenerado la voz.

**Causa medida** (archivos reales, pYIN en el contenedor):
- BandIt dejó la voz de la mujer entera en la música (pista de voz a −77 dB); `rescatar` la pasa a la voz con UVR MDX.
- Lo que se envió a ElevenLabs (`dialogue-only.mp4`) era su voz, limpia: tono medio 275 Hz, 67 % con tono.
- Lo que devolvió ElevenLabs: 0 % con tono (pYIN no encuentra vibración vocal): voz susurrada, sin género claro. Su
  doblaje clona la voz a partir de 3 s gritados y sacados de la música; la API no deja elegir la voz de cada hablante
  (solo `disable_voice_cloning`, que coge una «parecida» de la biblioteca y gasta huecos de voces de la cuenta).

**Arreglo** (`src/server/videos/voz-doblaje.ts`, `montador/doblar.py voces|colocar`):
1. Tras cada doblaje se mide el tono de cada frase en la referencia y en el doblaje. Si cambia el género (≥ 165 Hz
   mujer, < 145 Hz hombre) o sale susurrado (< 25 % con tono) y la referencia no, esa frase se rehace.
2. También se rehace si quien revisa pidió otra voz: el cambio de montaje tiene ahora `voz` (por hablante: género,
   energía «alta/normal/calma» y notas), que se guarda en `edit_override.voz` y se acumula (por hablante, la última
   manda). Un doblaje hecho con otras indicaciones no se reutiliza tal cual (`vozIndicaciones` en el doblaje).
3. Rehacer = Claude traduce la frase para decirla (natural, misma duración, con la puntuación de la emoción) y ElevenLabs
   texto a voz la dice con una voz del género pedido o el de la referencia (mujer con energía alta: Jessica; normal o
   calma: Sarah; hombre: Liam o Adam), con menos estabilidad y más estilo cuanta más energía. `colocar` la pone en su
   ventana, al volumen de la voz que sustituye, acelerada si no cabe (≤ 1,35×). Se vuelve a medir y, si sigue sin
   cuadrar, se dice en las notas.
4. Coste: ~1 crédito de ElevenLabs por carácter (la frase del 165: 51), frente a ~3.000 créditos por minuto de un
   doblaje nuevo. Sin Higgsfield.

**Honestidad.** El cambio de montaje devuelve `no_aplicable`: lo que se pidió y no se puede hacer con lo que hay se dice
en una frase («— No se pudo aplicar: …») y el resumen solo cuenta lo que se cambió de verdad. «Doblar: sí» cuando ya se
dobla no rehace nada. Pedir otra voz en un vídeo que no se dobla se dice, no se guarda como hecho.

**Pasada real del 165** (solo ElevenLabs, 51 créditos; archivos en la carpeta de notas `voz-165/`):

| Voz (0–4,25 s) | Tono medio | Con tono | Volumen | Género estimado |
|---|---|---|---|---|
| Referencia (mujer, separada) | 274 Hz | 67 % | −19,3 dB | mujer |
| Doblaje anterior de ElevenLabs | — | 0 % | −16,1 dB | sin tono (susurro) |
| Voz nueva (texto a voz) | 220 Hz | 52 % | −16,6 dB | mujer |

Whisper oye en el montaje nuevo: «Oh mein Gott, das ist perfekt für mich. Ich nehm's.»
