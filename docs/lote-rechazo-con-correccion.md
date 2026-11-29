# Lote: rechazo con corrección (29/11/2026)

Aplicación del encargo de Emmanuel de esta fecha, sin cambiar `CLAUDE.md` ni las reglas del motor.

- La tarjeta enseña «¿Qué corrijo?» y exige una línea. Un envío usa `redoFromCard`: rechaza la ronda y persiste una sola petición con `ownerOverride`. Conserva el icono con menú para rehacer desde las acciones.
- `stageOf` separa el rechazo del dueño (`correction`) de los fallos y las correcciones internas. El avance espera ese envío explícito: ni genera ni excluye por ese rechazo, aunque se acumulen rondas. Los reintentos técnicos y las preguntas de saldo, conexión y presupuesto conservan su camino.
- Pinterest recibe la corrección como antes; la imagen también la lleva literal al final de la petición. El clip ya la incluía. Cada corrección pertenece al vídeo, sin convertirla en una regla general.
- Las tarjetas del vídeo suelto usan la misma pieza, admitiendo lote nulo. Las rutas antiguas de rechazo conservan la operación de solo rechazar; el formulario solicita explícitamente la corrección y el intento juntos.
- `listo` exige todos los clips y Topaz resueltos, sin peticiones manuales ni vídeos excluidos pendientes. `montado` exige todos los montajes hechos, sin exclusiones, peticiones ni rondas sustituidas pendientes. Un montaje fallido sigue visible y pendiente.
- El tablero cuenta pendientes incluso con un montaje anterior o fuera del envío; muestra su acción y mantiene estado, coste y acciones en celdas independientes. Las cajas viven en la celda del título, con espacio para escribir; las acciones del menú conservan sus iconos.

Validación: Vitest sin Postgres para límites de arquitectura, estados del tablero y rondas de personas. Las pruebas de integración con los dobles existentes quedan preparadas para ejecutarlas con Postgres fuera del sandbox. No se solicita contenido real ni de pago; tampoco se valida un vídeo real ni el tablero renderizado con datos reales.
