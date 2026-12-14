# Rótulos de la edición de referencia

Al montar, se usa la edición del vídeo o la que hereda del producto en el lote. El
trabajador lee el MP4 de `link_media` con FFmpeg a 2 fotogramas por segundo
(hasta 60 muestras repartidas por todo el vídeo). Visión transcribe el texto
literal, el segundo de entrada, la franja y si es CTA. Otra llamada adapta idioma,
marca, país e indicaciones de texto de la tarjeta, conservando los emojis.

La migración 0090 guarda en `link_media.edit_captions` la lectura común y cada
adaptación por separado. Cambiar la nota solo requiere repetir la adaptación.
Si el archivo o el modelo fallan, el montaje deja una nota y usa la ficha de respaldo.

El titular y el CTA manuales mandan por separado. Les siguen los de la edición y
después el desglose. Si hay titular sin CTA se añade el habitual en los dos últimos
planos. La ficha definitiva guarda `textOrigins` y `approvedCues` para la comprobación
y la revisión. Una reparación automática conserva esos textos.

`videos.auto_edit_texts` identifica lo que rellenaron el desglose y el montaje.
En registros anteriores sin historial de cambios se infiere el origen comparando
con la propuesta original y la localizada. Un texto manual idéntico a la propuesta
es indistinguible en esos registros. Los vídeos existentes se actualizan al volver a montar.
