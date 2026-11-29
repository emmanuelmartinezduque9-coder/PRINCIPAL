# Comprobación (29/11/2026)

Queja de Emmanuel: «¿cómo me aseguro de que la aplicación sí aprende y de que los cambios sí se aplican, en vez de confiar
en un chatbot que me da la razón?». Caso real: en los vídeos 143 y 144 del lote 17 se le dijo que su nota «mandaba en todas
las fases» y era falso. En el 144 pidió replicar con Genjutsu solo los 2 primeros clips y el resto con Seedance 2.5, y se
replicó la referencia entera con Genjutsu, sin ningún clip de Seedance.

La pantalla **Comprobación** (`/comprobacion`, en el menú y con un clic desde el lote y desde cada fila del lote) enseña
pruebas sacadas de la base, no frases. Solo lee: no genera ni gasta nada.

## Por vídeo (`?video=` o `?lote=`)

- **Lo que pediste:** su texto tal cual (tarjeta, adaptación, indicaciones del lote, respuestas) y las órdenes numeradas del
  plan de la tarjeta (`video_analyses.result.cardPlan`), que son cómo se entendió ese texto.
- **Lo que se hizo:** sale de las generaciones pagadas (`generations`), no del plan:
  - la réplica, con su modelo y el tramo que se mandó (lo dice el prompt del clip: «WHOLE reference (0 s to 13.1 s)»);
  - las tomas `clip:N`, con su modelo y sus segundos;
  - las rondas de imagen y de Topaz;
  - los créditos en total y los gastados en rondas rechazadas;
  - el montaje entregado y si se comprobó.
- **Veredicto de cada orden** (`src/lib/comprobacion.ts`):
  - **Medida:** si la orden nombra un modelo (Genjutsu, Motion Transfer, Seedance, «2.5», Wan), se mira si hay clips pagados
    con ese modelo. Si pide «los N primeros/últimos clips», el tramo replicado se compara con los cortes reales
    (`lastOrFirstShots`).
  - **Fotogramas:** la comprobación del montaje entregado (`card-plan-check.ts`, guardada como paso
    `video.tarjeta.comprobacion:<montaje>`, o en sus notas).
  - **Reglas:**
    - La peor evidencia manda: un ❌ medido no lo tapa un ✅ de la visión.
    - Una visión que reconoce duda («no se puede verificar», «parece», «concluyente»…) cuenta como **sin comprobar**.
    - La comprobación de un montaje anterior al entregado, también **sin comprobar**.
    - Sin evidencia, **sin comprobar**. Nunca hay ✅ sin evidencia.
- **Plan previsto antes de gastar:** lo pide a `GET /api/videos/<id>/plan-produccion` (de la sesión «Vídeos desde cero con
  Seedance»). Mientras esa ruta no esté en `main`, dice «Aún no disponible».

## Indicadores (por semana ISO de creación del vídeo y por producto)

- **% de órdenes cumplidas:** sobre todas las órdenes, también las que están sin comprobar.
- **Imagen y clip a la primera:** la primera ronda no se rechazó, ni por él ni por el sistema. No cuentan las rondas
  invalidadas por error («(no cuenta)»).
- **Créditos por vídeo terminado:** todo lo enviado, también las rondas rechazadas.
- **Vídeos sin terminar.**
- **Aprobados a la primera:** imagen y clip, con y sin ejemplos aprobados (`video_analyses.example_ids`).
- **Tendencia:** ▲ mejor, ▼ peor o = igual frente a la semana anterior con datos del mismo producto.

## Cambios aplicados

- **Qué lista:** los últimos 20 cambios de `main`. Los lee de la API pública de GitHub: la lista cada 10 minutos y cada cambio
  una sola vez.
- **Lo fija:** los `tests/*.test.ts`, `casos-aprobados/*.json` y `montador/test_*.py` que entraron con el cambio. Si no
  entró ninguno, se dice en rojo.
- **Confirmado:** el paso del cambio se saca del comienzo de su título (Imagen, Clip y el resto, Montaje). Queda confirmado
  si, después de publicarlo, él aprobó algo de ese paso generado más tarde: una imagen o un clip, o un montaje
  (`edit_review = aprobado`). Si no, «sin confirmar», con los vídeos hechos después que aún no ha aprobado.

## Tus rechazos

Cada rechazo suyo con motivo ya se guarda como señal (`learning_signals`) y como ejemplo «evitar» (`approved_examples`).

- **Qué no cuenta como suyo:**
  - los del sistema (`Corrección automática:` sin «del dueño»);
  - los que el sistema anuló después;
  - los mensajes «Plan de la tarjeta: …».
- **Dónde se aplicó:** cada rechazo lista los vídeos posteriores que lo recibieron, como ejemplo «evitar» en el desglose o
  por una preferencia aprendida de él, y si ese vídeo se aprobó o se corrigió.

## Código

| Qué | Dónde |
| --- | --- |
| Funciones puras | `src/lib/comprobacion.ts` |
| Lectura de la base y GitHub | `src/server/videos/comprobacion.ts` |
| Lectura de los pasos | `doneStepResults` en `src/jobs/steps.ts` (solo `src/jobs` toca esa tabla) |
| API | `src/app/api/comprobacion/*` |
| Vista | `src/components/comprobacion/comprobacion-view.tsx` |
| Pruebas | `tests/comprobacion.test.ts` (con los datos reales del vídeo 144) |
