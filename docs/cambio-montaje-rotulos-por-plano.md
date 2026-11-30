# «¿Qué quieres cambiar?»: rótulos por plano con el mapa del montaje (30/11/2026, vídeo 172)

## Caso

EisWerk, vídeo 172 («Vídeo 40», lote 22), tipo «solo gancho» (gancho de 4 s + cuerpo de la biblioteca). Emmanuel pidió:
canción navideña 2 (Last Christmas), «que el CTA sea en los últimos 3 clips» y añadir «es broma, lo vendemos nosotros»
antes del «Kommentiere…».

- El editor (`applyEditChange`) no sabía cuánto duraba el montaje ni dónde estaban los planos: adivinó 8 y 10 s y lo dijo.
- El montaje entregado (`montajes/172/338.mp4`, 14,04 s) no tenía «War nur ein Scherz…» y el CTA salía desde el 4 s
  (todo el cuerpo), y «el montador no hizo la autocomprobación».

## Causa

1. Con gancho + cuerpo, `montar_auto.construir_plan` solo pasaba al montador DOS rótulos: el primero sin CTA y el primer
   CTA (`textos_gancho`). Cualquier rótulo intermedio se perdía, aunque estuviera guardado en `edit_override.rotulos`.
2. `montador.text_timing` ponía SIEMPRE el CTA en el corte del último plano (aquí, el inicio del cuerpo, 4 s) e ignoraba
   el tiempo guardado.
3. Los tiempos que guarda el editor eran de la referencia, no del vídeo montado, y con otra canción los cortes se mueven.
4. Sin clips «auto» (cuerpo con tramo fijo) el montador no hace su autocomprobación: de ahí el aviso.

## Arreglo

- **Mapa del montaje** (`src/server/videos/mapa-montaje.ts`): antes de aplicar un cambio, se detectan con ffmpeg los
  planos del último montaje entregado (cambio de escena ≥ 0,3) y se le pasan al editor con la duración.
- **Editor**: con el mapa, todos los rótulos van en segundos del vídeo montado y cada uno puede llevar `plano`
  (1 = el primero; −1 = el último; «en los últimos 3 clips» → −3). Se guardan con `edit_override.rotulosEnSalida`.
- **Montador**: `rotulosFijos` en la ficha → `montar_auto.rotulos_fijos` los pasa todos, en cualquier tipo de montaje, y
  `montador.text_timing` pone cada uno en su plano (resuelto con las escenas reales del render nuevo: inicio de cada tramo
  y cortes internos de cada clip, `escenas_salida`) o en su segundo; el CTA ya no va a la fuerza al último corte. Las
  escenas se guardan en `plan-aplicado.json` (`escenas_s`).
- **Comprobación tras el render** (`checkOwnerCues`): cada rótulo pedido tiene que estar en el render, empezar donde se
  pidió (±0,15 s) y verse al menos 0,5 s; y la canción que suena tiene que ser la elegida (sha256 del archivo). El
  veredicto va a las notas del montaje y al último cambio (`cambios[].comprobacion`): «Comprobado en el vídeo montado:
  …» o «En el vídeo montado no quedó como se pidió: …».

Sin mapa (vídeo sin montaje anterior) todo sigue como antes: tiempos de la referencia.
