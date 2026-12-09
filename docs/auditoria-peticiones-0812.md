# Peticiones del dueño y revisor (auditoría del 08/12/2026)

Decisiones de diseño del frente «peticiones y revisor». Ninguna crea una regla nueva: arreglan mecanismos que no
hacían lo que él ya había pedido.

- **Caja del producto** (`pinterest.ts`, `packagingPlan`): si el desglose ve cajas en la escena
  (`sceneShowsPackaging`) o el texto de la imagen describe cajas, la foto de la caja se adjunta siempre; ya no lo
  decide el redactor del prompt (`packagingVisible`). Si el texto describe cajas sin citar `image {PACKAGING}`, también
  tras la reescritura, se añade una frase fija que ata toda caja a la suya. Caso: vídeo 312.
- **Órdenes de personas en la imagen** (`ordenes-imagen.ts`, llamado desde `frame.ts`): antes de enviar la imagen se
  comprueba que cada orden de la tarjeta de fase «imagen», y cada orden de personas que el plan marcó solo para
  desglose o clip, está literal en el prompt; si falta, se añade. Comprobación por texto, sin llamar a ningún modelo.
  Casos: 116 y 122.
- **Revisor** (`revisor.ts`): recibe sus correcciones (`correcciones_del_dueno`, de los rechazos de imagen y clip
  escritos por él) y la instrucción de que mandan sobre el plan (caso 284); recibe la duración y los cortes medidos y
  el mapa del montador, y los fallos de duración solo salen de la medida (casos 123 y 269); busca texto incrustado y
  letras dobles aunque digan lo mismo que nuestro rótulo (caso 304), y hacia el clip no cita el texto literal (258).
- **Avisos internos** (`paradas.ts`, `internalRepairText`): las correcciones internas que se guardan en
  `owner_answers` van rotuladas como aviso de la aplicación y sin preguntas, para que el desglose y el plan no las
  lean como respuesta suya (caso 301). Desde cero nunca pregunta por Motion Transfer (233; ya lo evitaba el #102,
  queda una prueba).
