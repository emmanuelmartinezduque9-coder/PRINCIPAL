# Idiomas y países al crear el lote

Orden de Emmanuel, 23/12/2026: al activar «Traducción» se elige el país (Alemania, Francia, Italia, Austria, Suiza o
Estados Unidos), para todo el lote o vídeo a vídeo. Sin elegir, el del producto, como siempre.

- Lista de países e idiomas: `src/lib/mercados.ts`.
- Se guarda en `videos.target_country`. `getVideoProduct` (`src/server/products.ts`) devuelve el producto con ese país e
  idioma, y de ahí lo leen desglose, imagen, avatares, clip, voz, rótulos, CTA, descripción y localización. En código de
  vídeos se usa siempre `getVideoProduct`, no `getProductFor`, para no volver al país del producto.
- Con «Traducción» apagada no se guarda país.
- Al duplicar viaja con el vídeo; un desglose solo se reutiliza si el país es el mismo.
- El país se elige al crear; después no se cambia, porque el desglose ya está hecho en ese idioma.
