# Conceptos en PRINCIPAL

La pantalla `/conceptos` usa los productos activos, sus variantes y la biblioteca de canciones de PRINCIPAL. El panel antiguo queda fuera de Git y de la imagen de Docker. Las rutas nuevas son `/api/conceptos/panel`, `/api/conceptos/pedidos` y `/api/conceptos/descargas`. La biblioteca de prompts mantiene `/api/conceptos`.

## Datos y acceso

Aplicar las migraciones habituales de la app hasta `0101_panel_conceptos`. Cada persona ve sus conceptos, pedidos y vídeos. El dueño ve todos. El producto debe ser visible para quien hace el pedido. Los ángulos y el historial de descargas son personales, también para el dueño.

- `panel_conceptos` identifica una referencia por creador y código, y evita repetir la URL por creador. Volver a pegar una URL archivada recupera su ficha. El formulario edita nombre, grupo e idea. Cambiar el vídeo implica crear otra ficha. La descarga se ejecuta tras responder con `after`, mediante `link_media`, ScrapeCreators o la descarga de la nube y la portada existente. Si se interrumpe el servidor, aparece Reintentar tras cinco minutos. Se conserva el motivo de un rechazo de la red social.
- `panel_angulos` conserva un texto por usuario y producto. El navegador guarda la selección, las notas, la tienda, la variante y la clave del intento en localStorage por usuario. El ángulo se escribe tras 450 ms sin editar.
- `panel_pedidos` guarda el nombre del producto y variante, ángulo, tienda, notas y una instantánea de cada idea, enlace y canción con su inicio y drop. La opción explícita sin música viaja como `sin_cancion`. Los estados son `nuevo`, `en_marcha`, `entregado` y `cancelado`.
- `panel_videos` contiene las entregas del chat. Cada slug tiene una versión que empieza en 1. Los montajes de la app salen de la última versión de `edits`, sin duplicar archivos. Para la portada se usa una miniatura de clip o la foto del producto. Para el texto se usa la descripción de Muse o el rótulo principal cuando existe.
- `panel_descargas` recuerda la mayor versión transmitida por persona y elemento. Durante dos semanas, un vídeo sin bajar aparece como Nuevo (los más antiguos quedan sin etiqueta para que «Descargar los nuevos» no baje meses de vídeos). Si la versión sube tras bajarlo, aparece como Actualizado. Las vistas previas no cuentan. El servidor registra el final de la transferencia del MP4 o ZIP. iOS no confirma si después se guardó en Fotos. Solo se cargan metadatos para el filtro y el recuento. Se muestran 24 tarjetas por página y se solicitan las portadas de forma perezosa.

## Importar dentro del servidor

Usar el entorno del servidor con DATABASE_URL, el almacén privado, ffmpeg y ffprobe disponibles. El importador usa el primer dueño activo por id. Cada manifiesto es opcional. Los códigos y slugs admiten letras ASCII, cifras, guion y guion bajo, hasta 150 caracteres. Los archivos deben estar dentro de la carpeta, sin enlaces simbólicos.

```sh
node --import tsx scripts/panel-importar.mts --carpeta /datos/panel --ver
node --import tsx scripts/panel-importar.mts --carpeta /datos/panel
```

Con `--ver` se leen los manifiestos, la base y las huellas necesarias para contar cambios, sin subir archivos ni escribir en la base. El resumen separa altas, cambios de archivo y cambios de metadatos.

- `conceptos.json` acepta el objeto del panel con su lista `conceptos` o la lista directamente. Por cada referencia busca `v/<codigo>.mp4` y `v/<codigo>.jpg`. Usa `que`, `original`, `gancho_s`, `despues` y `texto`. Ignora productos y canciones del catálogo antiguo.
- `angulos.json` es una lista de objetos con `productoId` y `texto`. Se conservan los ángulos y conceptos que ya existen en la app.
- `pedidos.json` es una lista con `fecha`, `estado`, `productoId`, `producto`, `variante`, `angulo`, `tienda`, `nota` y `conceptos` del panel anterior. Cada elemento de conceptos lleva `id`, `ref`, `nombre`, `nota` y, si existía, `cancion`. La clave sale del id antiguo o de los datos sin el estado. Reimportar conserva el progreso del pedido.
- `videos.json` contiene una lista con `slug` (también acepta el antiguo `id`), `cuenta` o `productoId`, `titulo`, `fecha` ISO, `descripcion` y `nota`. Poner cada MP4 en `videos/<slug>.mp4` y la descripción como texto en el JSON. Las rutas antiguas `archivo` y `desc` se ignoran. Solo un cambio de SHA-256 del MP4 sube la versión y genera otra portada. Se usan claves de almacén distintas por contenido.

## Pedidos del chat y envío automático

Por defecto se guarda el pedido para el chat. El primer comando lista todos los nuevos en JSON. El chat debe recoger solo los que llevan `automatico` a `false`. Los siguientes muestran cómo recoger y entregar un pedido de ejemplo.

```sh
node --import tsx scripts/panel-pedidos.mts
node --import tsx scripts/panel-pedidos.mts --estado 42 en_marcha
node --import tsx scripts/panel-pedidos.mts --estado 42 entregado
```

El envío automático puede consumir créditos. Para activarlo en la base de PRINCIPAL se usa un booleano JSON. Para apagarlo se sustituye `true` por `false`.

```sql
INSERT INTO settings (key, value)
VALUES ('conceptos.crear_lote', 'true'::jsonb)
ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = now();
```

«Copiar encargo» envía `soloChat: true` y guarda el pedido con `automatico: false`, incluso sin ángulo. El panel prepara el texto antes de enviar y solo vacía la selección si el guardado funciona. Si falla, el texto sigue disponible en el diálogo. Cada acción usa una clave distinta para evitar que una copia reanude un lote pendiente.

«Crear vídeos en la app» mantiene el ángulo obligatorio y consulta el ajuste al guardar cada pedido. Los pedidos anteriores conservan su modo. El automático crea y vincula el lote en una transacción y bloquea el pedido mientras añade las tarjetas y ejecuta `sendBatch`. Cada tarjeta lleva `desde_cero`, avatar automático y el modelo por defecto de la app, Muse Video 2.0. El texto activa `soloConcepto` de `tomas.ts`. En caso de fallo, usar Reintentar pedido. Se recupera el mismo lote y se comprueban tanto las referencias listas como las tareas de descarga. Un automático pendiente se reanuda desde su pedido para evitar la doble producción.
