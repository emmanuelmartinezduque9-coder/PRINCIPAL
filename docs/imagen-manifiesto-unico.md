# Imagen inicial: un solo manifiesto y validador antes de gastar (29/11/2026)

Origen: auditoría de GPT del 29/11/2026 (`reports/auditoria-claude-20261129/informe.md`, sección Imágenes). Dos
imágenes reales (coche `b8fd7fba…`, supermercado `2ea830a1…`) conservaron caras, cabina y pasillo de la referencia. Sus
prompts se habían ensamblado por capas: el del desglose («replicate it exactly», «as in the source») y después párrafos
correctivos (entorno, reparto, «this identity assignment overrides any earlier instruction») sin borrar lo anterior. Los
números no coincidían con los adjuntos: «image 2 es el conductor» con image 2 = foto de Pinterest; «image 3 es el
producto, image 4 su caja» con 3 y 4 = retratos. `checkImagePrompt` solo mira vocabulario y los dejó pasar.

## Causa de los números cambiados

El desglose numera su prompt contra el manifiesto de `manifestRefsFor(..., { forAnalysis: true })` (1 composición,
2 avatar, 3 artículo, 4 caja…). `frame.ts` remapeaba desde un manifiesto «antes del reparto» construido con las
referencias finales (método aprobado: Pinterest en image 2), así que «image 2» (avatar) se quedaba en el fondo y
«image 3» (producto) acababa en un retrato. Además, al pasar el texto remapeado a `framePromptFor`, su huella no
coincidía con la del prompt reescrito con el método aprobado y se caía al del desglose con párrafos añadidos.

## Diseño

- `src/server/videos/frame-manifest.ts` (puro): `frameSlots` convierte el manifiesto final en la lista de adjuntos reales,
  cada uno con id estable, UN papel (composición, avatar de la persona X, producto, caja, funcionamiento, entorno
  principal, textura, referencia a mano) y su número. Una sola referencia principal de entorno por toma (la del dueño o
  la primera de Pinterest); las demás, solo textura.
- `analysisImageManifest` reconstruye el manifiesto contra el que escribió el desglose y `resolveFrameCitations` traduce
  sus números al manifiesto final en una sola pasada; una cita sin adjunto (el producto que no se ve en la apertura) se
  lleva su frase.
- `assembleFramePrompt` quita lo incompatible (`sanitizeFramePrompt`: «use image 1 as the base and replicate it exactly»
  → «ONLY for the composition, camera and action»; fuera las frases que conservan ropa, personas o sitio del original
  cuando hay avatares o entorno nuevo) y añade UN párrafo de adjuntos sacado del manifiesto: image 1 solo composición,
  cámara, pose y acción; cada persona solo de su avatar (con requisitos y ropa de la tarjeta); entorno de su referencia
  principal; producto y caja de la variante. Con el prompt del método aprobado (Codex, tal cual) solo se añade lo que no
  cita y el reparto.
- `checkFramePrompt` (en `prompt-check.ts`) valida antes de gastar: números que no existen, adjuntos sin papel, un número
  con un papel que no es el suyo o sin su adjunto, un número con dos papeles y frases incompatibles. En `frame.ts` las
  frases se comprueban en el prompt sin las órdenes del dueño (preferencias, correcciones, plan de la tarjeta), que
  mandan; los números, en el prompt entero. Un error es un 400 `PROMPT_ERROR`: no se envía nada y el lote rehace el
  desglose (`redoPrompt`), sin preguntar al dueño.
- Se mantienen `phaseOrders` y `NO_FLOATING_LOGOS` al final del prompt, como antes.

## Límites

- Las descripciones libres del desglose (p. ej. «a woman … below a short cream knit sweater» en la composición) no se
  reescriben: solo se quitan las órdenes explícitas de conservar ropa, personas o sitio del original.
- El clip de Genjutsu y Wan tiene ya su propio manifiesto único y validador: `docs/clip-manifiesto-unico.md`
  (Seedance sigue con `remapPeopleReferences`).
- No hay vídeo real generado con este cambio: falta comprobarlo con una imagen real antes de darlo por hecho.
