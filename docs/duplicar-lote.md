# Duplicar lote

«Duplicar lote» abre `/lotes/nuevo?duplicar=<id>`. El GET de `/api/lotes/[id]/duplicar` comprueba el acceso al lote (creador o dueño) y filtra por los productos visibles, igual que el tablero. Solo lee. El formulario usa un borrador en memoria independiente para que el borrador habitual, incluidos sus archivos locales, quede intacto. Recargar la copia vuelve a leer el origen y descarta cambios sin enviar.

El nombre termina en « · copia» (se acorta la base si supera 92 caracteres). Se recuperan el desglose automático, las imágenes por vídeo y la traducción del lote. Hay un grupo por producto, en orden de primera aparición, con sus indicaciones, modelo y enlace de edición. Dentro del grupo se respeta el orden de creación de los vídeos.

Cada tarjeta recupera lo guardado en el vídeo original:

- Nota, variante, quién sale, tipo, idea o adaptación, operación, segundos de gancho, cuerpos y recortes.
- Modelo, resolución, imágenes por tarjeta, foto de entorno, referencias manuales en orden y su papel, enlace de edición, canción o audio original, traducción, rótulo principal y CTA.
- Referencia preparada con reproductor si existe el original almacenado. Si solo hay fotogramas se ve la miniatura. Una referencia sin preparar conserva su enlace si existe o pide el archivo. Las ideas sin vídeo y los conceptos de biblioteca conservan su tipo de fuente, versión y alcance cuando corresponda.

Se leen los valores actuales. El servidor no guarda una instantánea del formulario previo al envío. Por ejemplo, se conservan las referencias efectivas de cada tarjeta, sin inferir qué imágenes se añadieron al grupo. Tampoco se reconstruyen los cambios posteriores como respuestas a preguntas, aprobaciones o correcciones de montaje.

Solo «Enviar lote» crea el lote, guarda los grupos y añade los vídeos mediante el flujo normal. El POST antiguo de duplicación sigue disponible por compatibilidad. Las tarjetas preparadas usan `regenerateFrom`. Se reutilizan el original almacenado, los fotogramas, el audio y el medio de la misma conexión. Si el dueño copia entre conexiones distintas, Higgsfield no comparte identificadores y el servidor traslada el original a la conexión de destino. Las adaptaciones conservan la selección congelada y resuelven las fotos de destino de nuevo.

Cambiar la variante descarta el desglose y los prompts. Con la misma variante solo se reutiliza un desglose vigente con instrucciones, entorno, referencias y operación compatibles. No se copian generaciones, resultados aprobados, clips generados, montajes, gastos ni estados de ejecución.
