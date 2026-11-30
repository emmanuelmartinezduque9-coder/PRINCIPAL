# Seedance y comprobaciones internas — 30/11/2026

Encargo acotado al lote 21, vídeo 171 y a los fallos internos anteriores a gastar.

Seedance conserva el orden físico de los adjuntos. Al traducir los números del desglose,
los huecos de avatar se emparejan primero con las personas de apertura. Los avatares del
reparto que el texto aún no cita reciben una frase `@ImageN` con identidad, posición en la
fuente, intervalos, requisitos y ropa. En el 171, el hombre pasa de `@Image2` a `@Image3`,
la mujer usa `@Image2` y el artículo pasa a `@Image4`.

Los errores de prompt, referencias y falta de avatar pasan por `redoPrompt` con su límite
existente. Si persisten, se guarda `autoStop` con el prefijo propio `Comprobación interna: `
y `autoSkipped: false`. No se pide otra generación mientras espera. La pregunta única usa
`cumplimiento`, texto libre y el motivo en español; se publica y admite respuesta también
en imágenes, revisión y clips. La respuesta entra en `ownerAnswers` con `inBrief: true`,
limpia la parada y pide otro desglose mediante el mecanismo existente. El clip espera al
desglose en marcha. El presupuesto automático conserva el código del error para aplicar
el mismo tratamiento antes de pedir la imagen. No se cambian los demás errores ni los
reintentos de fallos de pago.

Pruebas sin PostgreSQL ni proveedores de pago:

`npx vitest run --config vitest.comprobaciones.config.mts --configLoader native`

Incluye la construcción de la petición del clip 171 con subidas simuladas y la persistencia,
lectura y respuesta de la pregunta con dobles de base de datos en las cuatro fases. También
incluye las regresiones de manifiestos, reparto, persona pendiente y sitios del clip.
La integración con PostgreSQL queda para Emmanuel (EPERM del sandbox). No se ha generado
ni revisado un vídeo real; queda pendiente validar visualmente un resultado real.
