# Reparto de la apertura con la tarjeta aplicada — 01/12/2026

## Caso

Vídeo 191 («Vídeo 38», lote 32, producto 12, `solo_gancho`, Genjutsu Motion Transfer, avatar «Automático»). Tarjeta:
«replica el primer clip de este video y cambia los niños por mujeres adultas de 35-45 años…». Se paró con
«Comprobación interna: No he podido asignar una foto real a cada persona…».

## Causa exacta

1. El desglose (análisis 314) ya había aplicado la tarjeta: 3 personas `p1`–`p3`, mujeres de 40, 37 y 43 años, con
   avatares 8, 35 y 59.
2. Antes de la imagen, `ensureAutomaticCast` (`src/server/videos/frame-cast.ts`) hace un inventario con visión de las
   caras del primer fotograma (`opening-cast-v2:314`). Devolvió 10 personas de la REFERENCIA: niños de 5–7 años
   (`p1`–`p10`, tres de ellos niños varones).
3. La fusión hacía `{ ...persona_del_desglose, ...persona_del_inventario }`: el sexo y la edad del inventario pisaban
   los del desglose (`p1`–`p3` pasaban a niñas/niño de 6 años) y `p4`–`p10` entraban como niños.
4. `assignPeople` busca un avatar por persona con su sexo y su edad (`avatarTarget` con `texts: []`, así que la
   tarjeta no corrige a cada persona). Para niños de 6 años la biblioteca tiene 1 niña y 1 niño, Pinterest no da
   niños y, ya en modo relajado, salta `MissingPersonAvatarError` → `autoAvatars: []` → «Falta un avatar real
   distinto para cada persona» → vídeo parado.

No es el modo de avatar ni un límite de avatares: es que se pedían 10 avatares de niños que la tarjeta mandó quitar.

## Decisión (la más conservadora con las reglas)

Se mantiene que **cada cara visible lleva una foto real distinta** (regla de personas reales; la comprobación visual
posterior rechaza cualquier cara de la referencia). Se descartó dejar a los secundarios «sin cara reconocible» en el
prompt: chocaría con esa comprobación y sería una regla nueva sin su consentimiento.

Lo que cambia es **qué persona se busca**:

- Las personas que ya estaban en el desglose conservan su sexo y su edad (el desglose ya aplicó la tarjeta). El
  inventario solo aporta que se ven y dónde están (`notes`, que en el prompt solo sirven para situar).
- El inventario pasa a `opening-cast-v3`: `gender`/`approxAge` son los de la persona que SALE, con las indicaciones
  del dueño aplicadas y con su alcance exacto.
- Red de seguridad en código (`mergeOpeningCast`): si el inventario sigue dando, para las personas conocidas, el grupo
  de la referencia (niña de 6 donde el desglose pone mujer de 40), a las caras añadidas de ese mismo grupo se les
  aplica el mismo cambio que hizo el desglose (sexo y edad media). Solo si el cambio es coherente: todas las
  conocidas de ese grupo cambiaron al mismo grupo y ninguna se quedó igual. Sin cambio en la tarjeta, las añadidas
  conservan lo que se ve.

Con eso el vídeo 191 pide 10 mujeres de 35–45 años, que salen de la biblioteca y Pinterest como siempre
(`assignPeople`). Nada se inventa con IA ni se copia de la referencia.

## Pruebas

`tests/frame-cast.test.ts`: caso del vídeo 191 (3 mujeres en el desglose, 10 niños en el inventario → 10 mujeres de
35–45, las tres primeras con su edad) y caso sin cambio (el hijo añadido sigue siendo un niño de 7).

Sin probar en un vídeo real en esta rama: tras desplegar, el vídeo 191 tiene que rehacer su paso (`opening-cast-v3`
es una clave nueva) y pasar la imagen.
