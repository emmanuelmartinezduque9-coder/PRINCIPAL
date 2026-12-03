# Alta de producto: camino básico y trabajo posterior

Cambios sin commit en `colaboradores-como-dueno`.

## Archivos y comportamiento

- `src/server/product-intake.ts`: una cuenta pasa del perfil directamente a identificar el producto, elegir nombre y producir recursos. Usa cabecera, dos miniaturas y fotos de la tienda; no espera ni extrae fotogramas de reels completos. La lectura del perfil usa `quick: true` (sin enriquecimiento individual de cada reel). Si ya hay evidencia visual, no se habilita búsqueda web de Claude; cuando falta, hasta dos búsquedas y una lectura, limitadas a identificar el producto. No pide estudio de competencia.
- Se registra la cuenta competidora y sus publicaciones con el circuito del cerebro existente. No se reasigna una cuenta que ya pertenece a otro producto. El índice de cuentas sigue siendo global por red y usuario; compartir exactamente la misma referencia entre productos conserva esa limitación preexistente.
- Mockup y logo circular avanzan en paralelo con `product_brand_assets`, sin nueva cola ni ejecutor. El alta normal llega a `listo` cuando mockup y logo están guardados. Logo web, caja y análisis de competencia no son requisitos para ese estado. El cerebro y `video.estilo-competencia.pasada` continúan el análisis y las descargas de competencia en sus trabajos existentes.
- El Mac se resuelve para quien pidió el alta; los pedidos de perfil y vídeo conservan su identificador. Mensajes neutrales: «el Mac», sin atribuirle al colaborador el ordenador o la sesión del dueño.
- Perfil fallido: mínimo 30 segundos antes del siguiente intento (el barrido sigue siendo cada minuto), motivo visible según sesión, aviso, navegador o falta de reels; conserva el máximo de seis fallos. Las esperas no bloquean un proceso durmiendo.
- Hasta tres altas progresan a la vez en cada grupo del barrido existente. La reserva se renueva cada minuto mientras trabaja el proceso, para que una llamada larga no permita otra ejecución del mismo alta al vencer los cinco minutos iniciales.
- `tests/product-intake.test.ts`: actualizadas las pruebas de mockup para filtrar los envíos del logo; cuenta lista con mockup y logo sin filas de descarga ni análisis de competencia, mientras logo web y caja siguen pendientes. También comprueba que el mockup por sí solo no anuncia el alta completa.

## Dónde se iba el tiempo

Los tiempos comunicados de producción (4 min, 34 min, 1 h, 6 h 43 min) no son nuevas mediciones ni permiten atribuir cada caso sin sus registros. La lectura del código muestra estos presupuestos acumulables:

1. Instagram enriquecía hasta 12 reels uno por uno, con peticiones de hasta 45 s: hasta 9 min antes de entregar el perfil. El modo rápido del alta devuelve la cuadrícula sin ese enriquecimiento.
2. Después, el alta esperaba dos descargas completas de reels hasta 10 min, aunque ya tuviera cuenta, miniaturas y tienda. Esta espera sale del camino básico.
3. Claude podía hacer cinco búsquedas y tres lecturas, además de esperar su turno y respuesta del Mac. Ahora, con una cuenta y fotos disponibles, recibe únicamente esa evidencia; la búsqueda de respaldo es menor. El tiempo del plan o de la cola del Mac sigue siendo externo.
4. El mockup tenía un máximo de 30 min, con hasta dos reintentos por filtro y polling cada minuto. Sigue siendo una generación real y no se promete un plazo fijo del proveedor. El logo ya no espera a terminar el mockup para enviarse.
5. Hasta veinte altas se avanzaban secuencialmente: varias llamadas largas podían acumular horas para las últimas. Los grupos de tres reducen ese bloqueo conservando concurrencia limitada. El barrido por minuto, las fotos que esperan subirse y los recursos pendientes añaden sus esperas propias.

Hay registros `[altas]` por identificador con milisegundos de lectura/descarga, preparación de entradas (con cantidades de fotos), ficha Claude, consulta/envío del mockup, duración de cada pasada y edad total del alta. Permiten distinguir trabajo activo y espera entre pasadas, y correlacionar con `agent_tasks` y trabajos de Higgsfield. El tiempo «ficha Claude» incluye la cola del Mac o la recuperación de `runStep`, por lo que no equivale solo a inferencia. No se han consultado credenciales, datos ni registros privados de producción.

## Validación y límites

- `npx tsc --noEmit`: correcto en la primera comprobación; el coordinador repite la comprobación final con todos los cambios integrados.
- `npx eslint src/server/product-intake.ts tests/product-intake.test.ts`: correcto.
- No se ejecutó Vitest: Emmanuel lo ejecuta con PostgreSQL, según su instrucción.
- No se ejecutó un alta real ni se consumieron créditos. Hay que verificar en producción sus tiempos por fase con los nuevos registros.
- Los estados de excepción anteriores (`listo` con mockup omitido/fallido o presupuesto pendiente) se conservan para sus botones y explicación explícita; no significan que se hayan fabricado recursos que faltan. El camino normal sí espera mockup y logo reales. Una sesión cerrada, Mac apagado, saldo insuficiente o generación pendiente del proveedor todavía requieren su condición externa; no se inventa una foto o identidad para marcar éxito.
- La competencia continúa por el barrido existente (hasta la próxima pasada horaria), no empieza mediante un ejecutor nuevo. YouTube usa también el índice social existente tras aplicar la migración 0077 que admite esa red.
