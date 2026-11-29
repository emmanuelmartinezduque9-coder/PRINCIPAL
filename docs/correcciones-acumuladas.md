# Cada corrección es un aprendizaje (orden de Emmanuel, 29/11/2026)

> «Quiero que los rechazos sean yo corrigiendo para que cada corrección sea como un aprendizaje. Lo mismo con los
> vídeos. Cuando pida volver a editar un vídeo, cada corrección sea una mejora y una mejora hasta que vaya quedando
> perfecto y no malgaste tanto tiempo y créditos.»

## Qué pasaba antes (comprobado con pruebas sobre `main` c158cf2)

- **Imagen:** el intento nuevo llevaba solo la **última** corrección (`lastOwnerRejection`). Con «la caja entera» y
  después «que no mire a cámara», el tercer intento ya no pedía la caja entera.
- **Clip:** igual, solo el motivo del último clip.
- **Montaje:** la ficha del montaje anterior sí se conservaba (rótulos guardados en `edit_override`), pero Claude no
  sabía qué cambios se habían pedido antes. En los montajes siguientes, la localización automática podía volver a
  tocar los textos que él había dictado.
- **Aprendizaje:** una corrección solo se destilaba al cerrar el lote o a las 4:15, y solo si se repetía en dos vídeos.

## Qué hace ahora

1. **Acumulación en el mismo vídeo** (`ownerCorrections` y `correctionsPrompt` en `pinterest.ts`):
   - Cada intento nuevo de imagen, de clip (réplica y tomas de Seedance) y el escritor de prompts con sala llevan
     **todas** sus correcciones a esa fase, numeradas en orden. Si dos se contradicen, manda la última.
   - No cuentan como suyas «Rehacer con las mismas indicaciones…», «Higgsfield bloqueó…», «Plan de la tarjeta…»,
     «Corrige solo montaje…», «(no cuenta)» ni las «Corrección automática:» (`isOwnerText` en `src/lib/comprobacion.ts`).
   - Si el último intento lo rechazó el sistema con algo que corregir, eso va aparte, como antes (`lastSystemReason`).
2. **Montaje:** cada «volver a editar» parte de la ficha del montaje anterior. A Claude le llegan los cambios ya
   pedidos («ya están aplicados, consérvalos; si el nuevo contradice uno, manda el nuevo»), y la localización ya no toca
   los textos dictados por él en los montajes siguientes.
3. **Aprendizaje inmediato** (`src/server/videos/aprendizaje/correccion.ts`):
   - En el barrido de cada minuto, cada corrección suya (rechazo con motivo, cambio pedido, montaje rechazado) pasa
     por una llamada pequeña de Claude. El resultado es:
     - una **preferencia de su producto** (peso 67 %, desactivable); si depende del tipo de toma, la directiva lo dice
       («cuando la toma es en el vagón del U-Bahn…»);
     - un **refuerzo** de una que ya tenía;
     - o «**solo vale para ese vídeo**», con el motivo (p. ej. «no es lo que pedí» no dice qué cambiar).
   - Nunca pasa a una regla de país, de tipo de toma de otros productos ni general (regla fija: no se generaliza sin
     su consentimiento). Nunca prohíbe marcas de terceros.
   - El vídeo del que salió no la recibe otra vez como preferencia, porque ya lleva la corrección literal.
   - Lo que quedó se guarda en la propia señal (`learning_signals.value.aprendizaje`).
4. **Comprobable por él:** «Comprobación → Tus correcciones» muestra, para cada corrección:
   - lo que escribió, en qué quedó y por qué;
   - la preferencia con su peso y el botón **Desactivar/Activar** (solo el dueño,
     `POST /api/comprobacion/preferencias/:id`);
   - los intentos siguientes del mismo vídeo con el trozo del prompt que la lleva;
   - los vídeos posteriores que la recibieron, con su trozo de prompt y si se aprobaron.
5. **Medida:** en «Indicadores», «Tus correcciones por vídeo» por semana y producto, con tendencia (▲ si baja), junto a
   los créditos por vídeo terminado.

## Frontera (revisión del coordinador, 29/11/2026)

- **Se aprenden como preferencia de su producto solo los fallos de ejecución** que pueden repetirse: manos o dedos de
  más, se ve falso o hecho con IA, el fondo o las personas de la referencia sin cambiar, el producto deformado o mal
  puesto, texto mal escrito, la caja cortada.
- **Lo que dice QUÉ debe salir en ese vídeo** (quién aparece, cuántas personas, su origen, la ropa, los colores, el
  sitio, las acciones, lo que pedía la tarjeta) es «solo este vídeo»: va en las correcciones acumuladas de ese vídeo y
  no se aprende.
- Caso real: vídeo 122, «te pedí que las 3 personas que están paradas fueran musulmanes». Antes se convertía en una
  preferencia que habría metido a esa gente en todos los U-Bahn de KreuzKapuze; ahora se queda en ese vídeo.
- Prueba con las respuestas reales de Claude: `tests/fixtures/correcciones-lote15-claude.json`.

## Prueba en seco (29/11/2026)

- **En producción:** el Claude real (Haiku) convirtió sus correcciones reales del lote 15 con estas instrucciones.
  Solo lectura: no se escribió nada.
  - El primer borrador era demasiado prudente: dio las 7 por «solo ese vídeo».
  - Con las instrucciones actuales se aprenden «dos manos / fondo», «se ve falso», «musulmanes de pie en el vagón» y
    «cambia avatares y fondo».
  - «No es lo que pedí» y «no generes esta imagen» se quedan en «no dice qué cambiar».
- **Sobre una copia temporal local** de esos datos se ejecutó el código entero con esas respuestas reales, y la copia
  se borró.
- La salida cruda está en la carpeta de notas del coordinador (`correcciones-acumuladas/`).

Pruebas: `tests/correcciones.test.ts`, `tests/flujo-automatico.test.ts` (acumulación de imagen y de clip) y
`tests/edicion-referencia.test.ts` (montaje que conserva los cambios).
