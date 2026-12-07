# Cerebro de productos

Pedido de Emmanuel (07/12/2026), a partir del vídeo de Sam Yatooma «LEAKING the product research method that makes me
$272,921/month» (https://www.youtube.com/watch?v=JTWAcGC_JHY, 35:49, publicado el 05/12/2026). Al final del vídeo
[31:00–33:00] Sam explica su «segundo cerebro»: un chat de Claude Code al que lleva más de tres meses contándole cada
producto, por qué ganó o perdió, cuánto convirtió por millón de vistas y por qué se hizo viral. Luego le pregunta
«¿cómo le cambio el ángulo?», «¿a qué nicho lo llevo?», «¿qué funcionó antes que se parezca?».

Este es ese cerebro para los productos de Emmanuel: orgánico en Instagram, sobre todo Alemania (DE/AT/CH), reels con
CTA «Kommentiere „…“».

**Es conocimiento, no reglas.** Nada de lo que hay aquí cambia el motor de vídeos ni crea reglas nuevas: para eso hace
falta su orden expresa (ver `CLAUDE.md`).

## Qué hay

| Archivo | Para qué |
| --- | --- |
| [`metodo.md`](metodo.md) | El método del vídeo, adaptado a su negocio: nicho, TAM, segmentación, efecto wow, uso, dinero por millón × viralidad, cuándo copiar 1:1, cuándo cambiar variante o nicho, y cómo sacar productos nuevos de una «prueba de concepto». |
| [`productos.md`](productos.md) | Una ficha por producto suyo y de cada competidor medido: nicho, cliente, efecto wow, uso, cifras reales y el porqué. |
| [`arquetipos.md`](arquetipos.md) | Mecánicas que ganan (proyector interactivo, broma navideña, regalo de destape…) y las cadenas de productos que salen de una misma idea. |
| [`diario.md`](diario.md) | Lo que se aprende cada día: ganadores, perdedores y por qué. Se escribe siempre con fecha. |
| [`aprobacion-imagenes.md`](aprobacion-imagenes.md) | Qué imágenes iniciales aprobaría Emmanuel y cómo corregir las malas: lista de revisión, fallo → corrección para «¿Qué corrijo?», ejemplos reales y diferencias por producto (07/12/2026). También es la skill `aprobacion-imagenes`. |

Documentos temáticos (07/12/2026, cargados para Muse a partir de `reglas/`, `docs/`, `reports/`, `research_notes/`, el
proyecto antiguo de Codex y la base de producción; separan [medido] de [supuesto]):

| Archivo | Para qué |
| --- | --- |
| [`drop-organico.md`](drop-organico.md) | Qué es el drop orgánico y cómo trabaja Emmanuel: ciclo completo (producto → alta → tienda → cuentas → lotes → publicar → medir → escalar o matar), economía y huecos. |
| [`split-testing.md`](split-testing.md) | Cómo se testea (bases, variantes, qué se cambia, calendario, cuándo hay ganador), textos ganadores y resultados medidos. |
| [`angulos-y-ganchos.md`](angulos-y-ganchos.md) | Método de ángulos (Juan Ma), tipos de ángulo y audiencia, ganchos que funcionan y casos de EisWerk y otros. |
| [`conceptos-validados-1.md`](conceptos-validados-1.md), [`-2`](conceptos-validados-2.md) | Catálogo de conceptos de vídeo aprobados, por qué funcionan, cómo se adaptan y qué falta medir. |
| [`nichos-y-paises-1.md`](nichos-y-paises-1.md), [`-2`](nichos-y-paises-2.md) | Nichos con datos, localización por país, avatares, nombres de marca, alta y ficha breve por cuenta. |
| [`produccion-con-la-app-1.md`](produccion-con-la-app-1.md), [`-2`](produccion-con-la-app-2.md) | Qué pedir a la app y cómo: modos (Genjutsu, Wan, desde cero), tarjeta, imagen, Pinterest, personas, textos, canción, doblaje, montaje, costes. |
| [`lo-que-no-funciono-1.md`](lo-que-no-funciono-1.md), [`-2`](lo-que-no-funciono-2.md) | Lo que falló (productos, vídeos, lotes, proceso) agrupado por causa, con el caso real y la cifra. |
| [`cifras-medidas.md`](cifras-medidas.md) | Cifras de la base: vistas, mediana y comentarios por cuenta y producto, reels top propios y de la competencia, aprobaciones y motivos de rechazo. |
| [`investigaciones-1.md`](investigaciones-1.md), [`-2`](investigaciones-2.md) | Investigaciones: marcas humanas virales, vídeos IA con marcas y filtros, apps de vídeo IA, Marketing Machine. |

Cualquier `*.md` nuevo de esta carpeta aparece solo en el índice de `leer_cerebro` (sin tocar código).

## Cómo se alimenta

Cada vez que Emmanuel cuente un resultado («este producto hizo X», «esto no funcionó porque…»), o que la app tenga cifras
nuevas, se añade en `diario.md` con la plantilla de abajo y se actualiza la ficha del producto en `productos.md`. Lo
que se repite en varios productos sube a `arquetipos.md`.

```
## AAAA-MM-DD · Producto · GANADOR / PERDEDOR / EN PRUEBA
- Qué: producto, variante, cuenta, país.
- Cifras: vistas, comentarios (y si son de demanda), ventas o € por millón de vistas si se saben. Fuente.
- Por qué (su explicación o la nuestra, marcando cuál es cuál): nicho, efecto wow, uso, ángulo, segmentación.
- Qué haríamos distinto / qué probar después.
```

Marcas: **[medido]** = cifra de la app, de Finanzas o de Instagram; **[suyo]** = lo dice Emmanuel; **[vídeo]** = lo dice
Sam; **[supuesto]** = deducción nuestra sin prueba.

## En la app y en Muse (07/12/2026)

La app sirve este cerebro desde su base (`cerebro_documentos`, copia de estos archivos que se pone al día sola) y guarda
los aprendizajes nuevos en `cerebro_aprendizajes` con fecha y fuente. Muse lo lee y lo alimenta con el conector
PRINCIPAL (`leer_cerebro`, `apuntar_en_cerebro`; ver `docs/conector-muse.md`); lo que apunta Muse sale marcado
**[Muse]**. Sigue siendo conocimiento, no reglas.

## Cómo se usa

En cualquier chat de este proyecto: «usa el cerebro de productos» (skill `cerebro-productos`) y pregunta, por ejemplo:

- «¿Por qué crees que funciona este producto de mi burner?» (pasando el enlace).
- «¿A qué otro nicho o audiencia lo llevarías?» / «¿Qué variante mejor hay?»
- «¿Puede este producto llegar a 100 mil € al mes?» (dinero por millón × vistas posibles).
- «Dame 10 ángulos para MuffelGrün que se parezcan a lo que ya nos funcionó.»

## Fuentes de esta primera carga (07/12/2026)

- Transcripción completa del vídeo, leída entera (subtítulos automáticos en inglés).
- Base de PRINCIPAL en producción, solo lectura: 37 productos, sus nichos y públicos, 60 cuentas de Instagram (propias
  y competidores) y la última lectura de vistas y comentarios de cada reel.
- `docs/eiswerk-angulos-audiencias.md` (ventas de EisWerk de una copia de Finanzas hasta el 21/11/2026).
- Memoria y reglas del proyecto (`CLAUDE.md`, memoria del coordinador).

**Huecos conocidos:** no hay ventas por producto después del 21/11 ni de los demás productos; varias cuentas no tienen
vistas leídas de todos sus meses; ningún reel está enlazado a su pedido (sin `utm_content` por reel). Por eso el
«dinero por millón» solo se puede estimar para EisWerk.
