# Pedir un vídeo al chat

La petición y sus mensajes se guardan en dos tablas propias. Las instrucciones son el primer mensaje. No se crean vídeos, lotes ni generaciones y no se envían trabajos al motor. La migración 0093 tiene el índice 92 en esta rama. Al integrar la 0092 hay que comprobar el orden del diario y el enlace entre los dos archivos de esquema.

La creación requiere una cuenta de la aplicación porque el usuario local sin sesión no tiene fila en la tabla de personas. Cada persona puede abrir sus peticiones y el dueño puede abrir todas. Solo la lectura de quien pidió el vídeo quita el aviso de entrega. El chat entra con la ficha vigente de un Mac del dueño. Su consulta de pendientes actualiza el ajuste `chat.pedidos.visto`. Si nunca se conectó o han pasado más de 15 minutos, la pantalla avisa.

Cada cambio bloquea la petición durante la escritura. El chat indica el último mensaje de usuario que atendió en ese hilo. La marca solo avanza y una respuesta posterior sigue pendiente aunque ya haya una entrega. El usuario puede pedir cambios tras la entrega. Cancelar cierra la conversación.

Los archivos se suben por separado. El servidor reconoce el formato por la cabecera, crea la clave y comprueba el tamaño en el almacén antes de aceptar cada adjunto. Los enlaces de lectura y descarga caducan. La opción principal de variante deja el identificador vacío. Un selector reúne las dos opciones de audio y las canciones por número y título.

## En el Mac

Usa Node con `~/.principal-agente.json` (campos `url` y `token`) o las variables `PRINCIPAL_URL` y `PRINCIPAL_AGENTE_TOKEN`. Ejemplo con la petición 12 y el mensaje 34.

```sh
node scripts/pedidos-chat.mjs esperar
node scripts/pedidos-chat.mjs ver 12
node scripts/pedidos-chat.mjs bajar 12 ./pedido-12
node scripts/pedidos-chat.mjs responder 12 --estado en_proceso --hasta 34
node scripts/pedidos-chat.mjs responder 12 --estado espera_respuesta --hasta 34 --archivo imagen.png
```

Tras la aprobación, usa el número del nuevo mensaje en `--hasta`, con `--estado entregado --archivo video.mp4`. Se puede añadir `--texto-archivo respuesta.txt` y repetir `--archivo`. Las descargas no sobrescriben archivos. Si la referencia apunta a una página, se descarga lo que devuelva ese enlace. Vuelve a ejecutar `esperar` tras atender los mensajes.
