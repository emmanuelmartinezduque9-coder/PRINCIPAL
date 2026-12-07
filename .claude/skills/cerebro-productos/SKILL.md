---
name: cerebro-productos
description: Cerebro de productos de Emmanuel (método de Sam Yatooma). Úsalo cuando pida elegir o evaluar un producto, buscar ángulos, nichos, audiencias o variantes ganadoras, calcular si un producto puede llegar a su objetivo (dinero por millón × vistas), analizar un competidor o su «burner», o cuando cuente un resultado de un producto («este hizo X», «esto no funcionó») para guardarlo.
---

# Cerebro de productos

Lee primero, en este orden: `cerebro-productos/README.md`, `cerebro-productos/metodo.md`,
`cerebro-productos/arquetipos.md` y, del producto del que se hable, su ficha en `cerebro-productos/productos.md` y sus
entradas en `cerebro-productos/diario.md`.

Después, lo que han apuntado Muse (y otros) en la base de la app (`cerebro_aprendizajes`, marcado [Muse]), con la misma
herramienta que usa Muse (`docs/conector-muse.md`). La clave está solo en Railway; léela sin imprimirla:

```bash
CLAVE=$(cd /Volumes/T7/PRINCIPAL-APP && railway variables --service principal --kv | sed -n 's/^MUSE_CONECTOR_CLAVE=//p')
curl -s https://principal-production-6265bcf2.up.railway.app/api/muse/mcp -H "x-api-key: $CLAVE" \
  -H 'content-type: application/json' -H 'accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"leer_cerebro","arguments":{"producto":"EisWerk"}}}'
```

Con `producto` o `nicho` devuelve el método y los arquetipos enteros y, de fichas, diario, documentos temáticos y
aprendizajes, solo lo que habla de eso. Sin argumentos trae los cinco documentos del método y el `indice` de todos; con
`"documentos":["split-testing"]` (o `["todos"]`) los trae enteros. En local también puedes leer directamente
`cerebro-productos/*.md`: son los mismos. Los documentos de la base son una copia de los del repositorio (se ponen al día solos tras cada
despliegue): se siguen escribiendo aquí, por PR.

## Al responder

- Responde en español, corto y sin tecnicismos.
- Razona con las tres piezas del método: nicho (congruencia, TAM, segmentación DE/AT/CH), efecto wow y uso.
- Da siempre la cuenta «dinero por millón × millones de vistas posibles» frente a su objetivo. Si no hay dato de dinero
  por millón, dilo y di cómo conseguirlo: doble pedido de prueba de Emmanuel o enlazar el reel con el pedido.
- Busca en `arquetipos.md` y en el diario lo que funcionó antes por la misma razón, y cítalo con su fecha y sus cifras.
- Separa lo medido de lo supuesto ([medido], [suyo], [vídeo], [supuesto]). Nunca inventes cifras ni ventas.
- Para cifras al día, la base de PRINCIPAL (`social_accounts`, `social_posts`, `social_metrics`) se lee por SSH en solo
  lectura. Finanzas solo se lee, nunca se escribe.
- Las ideas de ángulo y variante respetan las reglas fijas de `CLAUDE.md`: localizar al país, marcas de terceros
  permitidas en orgánico y personas reales.

## Al aprender

Cuando Emmanuel cuente un resultado, o salgan cifras nuevas:

1. Añade una entrada con fecha en `cerebro-productos/diario.md` (plantilla en el README). Si sale de algo que apuntó
   Muse, cítalo con su fecha y la marca [Muse].
2. Actualiza la ficha del producto en `productos.md`.
3. Si la razón se repite en dos o más productos, añádela o amplíala en `arquetipos.md`.
4. Publica el cambio con un PR, como todo en este repositorio. Es conocimiento, no reglas: nunca conviertas un
   aprendizaje en regla del motor sin su consentimiento expreso.
