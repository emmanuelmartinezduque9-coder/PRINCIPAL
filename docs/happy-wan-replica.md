# Réplica con Happy Wan Prime: entornos de las fotos (11/12/2026)

Con el prompt largo de Wan (`WAN_NEW_LOOK` + prompt del desglose), Happy Wan Prime copiaba los fondos del vídeo de
referencia aunque llevara fotos de entorno (caso: TaschenKniff, vídeo 370, el dormitorio salió idéntico al original).
A mano funcionó dos veces el método corto (job `6f173ea2-e20d-4453-8003-1849dc7c5c34`), que ahora hace la app en el
modo «replicar» con `happy_wan_prime` (`src/server/videos/happy-wan-replica.ts`, `happyWanReplicaRequest` en `clip.ts`):

- `mode: "generate"`, sin `start_image`, 720p, 9:16, duración del vídeo fuente (redondeada hacia arriba).
- Medias: `video_references` = el vídeo fuente entero; `image_references` en orden fijo: 1) frame de apertura aprobado,
  2…) fotos del producto, luego la caja, luego **una** foto por cada entorno de varios clips (la del dueño manda; si no,
  Pinterest de ese sitio) y, detrás, las personas que entran más tarde y el producto funcionando.
- Prompt corto en inglés: cabecera «Replicate/Adapt Video 1 shot by shot: same N shots, same cuts (…)…», párrafo
  «Product: Image 2 is the exact product…», una frase por foto de entorno y una línea por toma
  («Shot k (a-b s): the <sitio> of Image n: <acción>») con los cortes medidos (`video.cutsMs`). Las tomas cortas no
  llevan foto: «a newly designed <sitio>» que conserva lo que exige la acción y el tipo de sitio.
- El desglose escribe, solo para Happy Wan, `shots[].clip` (la acción de la toma ya con el producto del encargo y
  localizada) y `productLook`. Desgloses viejos sin ellos usan `shots[].action`.
- Siguen mandando: correcciones del dueño, órdenes de la tarjeta, tele navideña, física del producto e identidad de
  la tienda del país. Genjutsu, Wan 3.0 Prime, Seedance, aperturas aparte y empalmes de corrección no cambian.
