# Duplicar lote

El creador y el dueño pueden duplicar un lote en cualquier estado. Quien lo duplica recibe un borrador propio con los vídeos seleccionados, incluso dos copias del mismo vídeo con variantes distintas. Se conservan el análisis automático, el número de imágenes, el doblaje y, para los productos incluidos, las indicaciones, el modelo y el enlace de edición.

La operación se guarda en una sola transacción. Cada vídeo debe pertenecer al lote y ser visible para el usuario. Cada variante debe pertenecer al producto de su vídeo. «Fotos de siempre» corresponde a una variante nula.

Se reutilizan las referencias listas. Solo se copia un desglose vigente si se mantiene la variante. Al cambiarla se descartan también los prompts y queda habilitado el desglose según el ajuste del lote. La duplicación no solicita trabajos ni copia generaciones, aprobaciones, clips o montajes. El usuario revisa el borrador y lo envía por el flujo habitual.
