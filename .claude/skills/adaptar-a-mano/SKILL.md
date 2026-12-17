---
name: adaptar-a-mano
description: OBLIGATORIO cuando Emmanuel pega enlaces de vídeos «para adaptar» a un producto, o pide un vídeo «desde cero», y lo hago yo a mano fuera de la app (desglose, imágenes, clips, montaje). Gancho de la referencia, cuerpo copiado de la competencia viral, acción y ritmo de la referencia, voces nativas dentro del clip. Úsala antes de escribir un solo prompt.
---

# Vídeos adaptados o desde cero, hechos a mano

Órdenes de Emmanuel (17/12/2026, WimpernSchwung). Los 5 vídeos salieron mal por saltarse esto: cuerpos inventados,
acciones quietas, todo a cámara lenta y voces de ElevenLabs pegadas encima. Nada de esto es opcional.

## 1. Antes de escribir prompts

1. **Referencia, toma por toma.** Cortes medidos (`ffmpeg select='gt(scene,0.3)'`), hoja de fotogramas y transcripción.
   Para cada toma, apuntar: qué se mueve, cómo, cuántos segundos dura y **quién dice qué**. Si en la referencia tiran
   la bolsa a la mesa, en el clip se tira: nunca un objeto quieto.
2. **Cuerpo de la competencia.** Leer `competitor_style_cache` del producto: los vídeos más virales de la competencia,
   con sus tomas y fotogramas. El gancho sale de la referencia; **el cuerpo se copia de esos vídeos**, nunca se inventa.
   Ejemplo, WimpernSchwung: una mujer se pasa la máscara por las pestañas en primer plano del ojo, las pestañas crecen
   rápido y ella habla del producto a cámara.
3. **Voces.** Lo que dice cada persona en pantalla se traduce al idioma del país y va **literal en el prompt del clip**,
   con `generateAudio: true`, para que salga de su boca. Prohibido generar el clip en silencio y pegar ElevenLabs
   encima. ElevenLabs solo sirve para doblar un vídeo que ya existe.

## 2. Control que bloquea el lanzamiento

Escribir `plan.json` con el formato de `scripts/a-mano/revisar_plan.py` y pasarlo:

```bash
python3 scripts/a-mano/revisar_plan.py plan.json
```

Si dice «NO SE LANZA», se corrige el plan. **Ningún clip se lanza sin que este control salga en verde.** El lanzador de
clips del chat llama a este control primero.

## 3. Montaje

- Cada toma dura lo mismo que en la referencia o menos. Si el clip sale lento, se acelera (1,3–1,6×). Nada a cámara lenta.
- El audio de los clips donde hablan va tal cual. La canción va por debajo y sube cuando dejan de hablar.
- Los rótulos se hacen con `montador/texto06b.py` a 74 px. Hay que comprobar con `getbbox()` que no se cortan por los lados.
  El CTA va en los 2 últimos clips.
- Antes de entregar:
  - poner la hoja de fotogramas del montaje junto a la de la referencia y la del cuerpo de la competencia;
  - escuchar el resultado con la transcripción: las frases tienen que salir en el idioma del país y en su momento.
