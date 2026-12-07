# Skill de aprobación de imágenes (07/12/2026)

Pedido: convertir lo que Emmanuel ha aprobado y rechazado en imágenes iniciales en conocimiento para Claude y para Muse.

- Contenido: `cerebro-productos/aprobacion-imagenes.md` (lo sirve el conector de Muse con `leer_cerebro`, que lee todos
  los `cerebro-productos/*.md` desde la rama del conector) y su copia como skill en `.claude/skills/aprobacion-imagenes/SKILL.md`.
- Fuente: base de producción, solo lectura (`BEGIN READ ONLY` por `railway ssh` en el servicio `principal`): 471
  generaciones de imagen, 304 aprobadas, 79 rechazos con motivo. Se miraron las imágenes en sí: unas 50 parejas de
  rechazada → aprobada y 5 aprobadas a la primera por producto.
- **Es conocimiento, no una regla.** No toca el motor ni el flujo: la imagen la sigue aprobando él y nada se aprueba ni
  se rechaza solo.
- Para ponerla al día: repetir la consulta (generaciones `frame%` con `reject_reason` que no empiece por
  `Corrección automática: `), mirar las imágenes nuevas y editar los dos archivos a la vez.
