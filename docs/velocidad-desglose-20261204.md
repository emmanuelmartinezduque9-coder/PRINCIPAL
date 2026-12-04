# Desglose: llamadas acotadas y conocimiento reutilizable (04/12/2026)

Trabajo en `velocidad-desglose`, sin publicación ni cambios de reglas del dueño.
La auditoría `docs/auditoria-lotes-20261204.md` no estaba en este checkout;
se usan las mediciones facilitadas por Emmanuel: mediana 120 minutos,
5.089 llamadas avatar-visible (46 %), estilo 12–25 minutos por vídeo,
26 % de desgloses fallidos por cortes y comparaciones Codex con 67 % de error.

## Decisiones

1. Filtrar en memoria antes de visión: grupo, edad y etiqueta existente del país
   (nunca inferir nacionalidad con visión). Ordenar por menor uso. Agrupar hasta
   ocho retratos por llamada, ampliar solo si ninguno cumple, hasta tres llamadas
   por persona. Reutilizar evidencia positiva y negativa `visible_v1_*` por par
   avatar/requisito. Solo rasgos físicos; sin cara no se exigen requisitos físicos.
   Se conservan las fotos reales, elecciones expresas y recuperación con Pinterest.
2. El conocimiento observado de competencia pertenece al producto, propietario y
   variante. La tarjeta y sus correcciones gobiernan el uso de ese conocimiento,
   no su análisis ni su clave. Conservar fingerprint y caducidad; procesar cinco
   fuentes con un máximo de tres tareas simultáneas. Versionar para no reutilizar
   como independiente un análisis antiguo condicionado por una tarjeta.
3. Reencolar la misma tarea Claude interrumpida hasta dos veces, conservando su
   mensaje y cambiando la reserva para rechazar respuestas de intentos anteriores.
   Mientras quedan reintentos, el paso espera y no registra fallo definitivo.
6. Claude es el motor predeterminado en todos los pasos. Comparación y Codex
   siguen siendo ajustes explícitos disponibles.

## Ahorro esperado, pendiente de medición con un lote real

- Por persona con requisitos nuevos: de hasta 104 llamadas de visión a un máximo
  de tres (24 retratos), reducción de llamadas de al menos 97 % frente al barrido
  completo; con éxito en primera tanda, una llamada. La reutilización puede
  reducirlo a cero. Esto no equivale al mismo porcentaje de ahorro en tokens:
  cada llamada puede llevar ocho retratos.
- Competencia: se evita repetir los 12–25 minutos en cada vídeo posterior del
  mismo producto/variante mientras las fuentes sigan vigentes. La primera lectura
  usa hasta tres análisis simultáneos; no se promete aceleración lineal si el Mac
  o el gateway limitan la concurrencia.
- Cortes: hasta dos recuperaciones automáticas antes del fallo. No predice la
  tasa final de éxito si el Mac permanece apagado.
- Sin comparación por defecto se evita la ejecución Codex y su espera. No se
  puede deducir una nueva mediana total sin ejecutar un lote representativo.

## Validación

Las pruebas incluyen casos puros y PostgreSQL para límites, caché y recuperación.
El entorno de esta sesión bloquea `listen(127.0.0.1)` con EPERM, impidiendo arrancar
el PostgreSQL embebido del setup habitual. Las pruebas puras se ejecutan con una
configuración temporal en `/private/tmp`, sin modificar el setup del repositorio.
No se ha ejecutado un vídeo real ni se ha medido una nueva mediana en producción.

Resultado final: `npx tsc --noEmit -p .` correcto; 176 pruebas puras correctas
(8 archivos: avatar-assignment, avatar-visual-requirements, avatar-choice,
estilo-competencia, agente-mac, agente-mac-claude, mac-engines y mac-retry).
`git diff --check` correcto. Las pruebas PostgreSQL y flujo automático con base
de datos no se pudieron verificar por el bloqueo de red local descrito.

Los ajustes de motores guardados antes de este cambio se ignoran hasta una nueva
elección explícita en Ajustes (`claude.mac.engines.optIn20261204`). Así se apaga
la campaña antigua también para instalaciones existentes. No cambia el agente:
`agente-mac/claude.mjs` ya usa únicamente Claude para `engine=claude`, por lo que
no se modifica VERSION ni su prueba. El trabajo acotado de implementación y
pruebas se repartió entre tres agentes Codex y se revisó conjuntamente.
