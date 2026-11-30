# «¿Qué quieres cambiar?» puede volver a generar el vídeo (30/11/2026)

**Orden expresa de Emmanuel (30/11/2026).** Un vídeo montado salió con los textos quemados del vídeo de referencia:
Genjutsu/Motion Transfer copió los rótulos del original. Él quiere escribir en la caja de corrección del montaje
algo como «quita los textos del vídeo original y vuelve a hacer la edición» y que salga un clip nuevo con esa
corrección y después el montaje otra vez. Y añadió: «eso se tiene que organizar desde la base, que es la generación
de vídeo». Por eso la frase fija del clip va como regla suya, no inventada.

## Qué hace

- `requestEditChange` (`src/server/videos/cambio-montaje.ts`) decide antes de montar si el cambio toca lo que se ve
  **dentro** del clip:
  - textos, subtítulos, rótulos o marcas de agua quemados del original;
  - personas, objetos, el producto, el entorno, la luz o la acción.

  Lo nuestro (rótulos del montaje, emojis, CTA, música, doblaje, voz, tiempos y cortes) se sigue arreglando montando.
  - Lo decide Claude (`clipCorrectionFor`, paso pequeño `montaje:<id>:clip-o-montaje:<reporte>`), que devuelve
    también la parte del cambio que va al clip.
  - Sin Claude, `clipChangeHint` solo reconoce los textos quemados del original y las marcas de agua; nunca
    nuestros rótulos.
- **Si toca el clip**, se usa el mismo camino que «Rehacer vídeo» de la tarjeta (`redoFromCard`, kind `clip`):
  - un intento nuevo, con la corrección guardada en el anterior («rechazar es corregir», correcciones acumuladas);
  - después Topaz y el montaje, que salen solos (`advanceOwnerRedo`);
  - un lote `listo` o `montado` vuelve a `clips`, como al volver a incluir un vídeo (PR 28).

  El cambio queda en `edit_override.pendiente` con su parte del clip (`clip`). Así el montaje de después:
  - conserva los rótulos, la voz y los cambios anteriores;
  - aplica lo que sea de montaje;
  - no da por «no aplicable» la parte del clip;
  - en el historial lo apunta como «Clip generado otra vez con la corrección «…»».
- **«Volver a generar el vídeo con esta corrección»** es un botón del diálogo (`edit-parts.tsx`, `{ regenerar: true }`)
  que lo fuerza sin preguntar a Claude; la corrección es el texto entero.
- **Quién puede pedirlo:**
  - Volver a generar es del dueño, como «Rehacer vídeo».
  - Un cambio de montaje lo puede pedir cualquiera que vea el vídeo.
  - Si una colaboradora pide algo del clip, se monta como antes y el montaje dice que no se pudo aplicar.
- **Coste:**
  - Un clip nuevo gasta créditos de Higgsfield y va sin confirmación, porque lo pide él (regla 3 de CLAUDE.md).
  - Mismo trato que «Rehacer vídeo»: el intento manual (`ownerOverride`) no cuenta en el máximo de regeneraciones
    ni en el presupuesto del lote.
  - El saldo de Higgsfield se comprueba siempre.
  - El modelo es siempre el de la tarjeta.

## La base: el clip nunca copia los textos de la referencia

`NO_SOURCE_TEXT` (`src/server/videos/clip.ts`) va al final del prompt de todo clip: Genjutsu, Wan y Seedance. Pide
que no se reproduzcan los textos quemados del vídeo fuente:

- subtítulos, títulos y cajas de texto;
- pegatinas, emojis y usuarios;
- marcas de agua.

Donde tapaban la imagen se ve la escena, y el clip no lleva ningún texto encima, porque los rótulos los pone el
montaje. Los letreros que son parte física del sitio (tienda, etiquetas del estante, la caja impresa del producto)
se quedan, porque las marcas de terceros están permitidas en orgánico.

## Pendiente de decidir: limpiar los textos del vídeo fuente antes del Motion Transfer

No está activado (el coordinador lo confirma con Emmanuel). Opciones valoradas sin probar:

1. **Local con ffmpeg, 0 créditos.**
   - Cómo: se detectan las cajas de texto con OCR en fotogramas muestreados y se tapan con `delogo` o un desenfoque.
   - Riesgo: deja manchas borrosas que Motion Transfer también puede copiar.
   - Sirve sobre todo para rótulos fijos en la misma zona.
2. **Borrado con IA de vídeo (inpainting).**
   - Más limpio.
   - Cuesta créditos por segundo de vídeo en un servicio aparte; no hay precio comprobado aquí.
   - Añade un paso de pago antes de cada clip.

Recomendación: primero ver si `NO_SOURCE_TEXT` basta en los próximos vídeos. Si Genjutsu sigue copiando textos,
probar la opción 1 sobre una copia (sin gastar) antes de pensar en la 2.

## Límite de la caja

`MAX_CHANGE_CHARS` pasa de 2 000 a 20 000, como el motivo del rechazo (PR 19, «sin límite»). El reporte de «Mejoras»
guarda los primeros 4 000 caracteres (`MAX_REPORT_CHARS`); el cambio entero va al montaje y al clip.

Pruebas: `tests/edicion-referencia.test.ts` (bloque «volver a generar el vídeo desde la caja de corrección»),
`tests/flujo-automatico.test.ts` y `tests/seedance-request.test.ts` (`NO_SOURCE_TEXT` en el prompt real).
