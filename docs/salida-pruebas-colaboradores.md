# UI y pruebas de colaboradores

- `use-mac.ts` distingue propiedad de disponibilidad (`available = own || online`). `new-batch.tsx`, `batch-board.tsx` y `step-reference.tsx` muestran el campo con el Mac compartido conectado, también al cambiar/reintentar referencias. Los avisos del Mac desconectado usan texto neutro.
- `tests/mac-links-ui.test.ts` renderiza la zona real de referencias con la respuesta que recibe un colaborador (`{ online: true }`) y comprueba que el campo de enlaces está habilitado.
- `tests/agent.test.ts` comprueba que el agente del dueño reclama el enlace de una colaboradora, conserva su autoría y no amplía su lista de productos ni acceso a vídeos ajenos.
- También cubre que otro dueño no recoge esa tarea, una colaboradora desactivada no obtiene ejecución y un Mac propio tiene preferencia hasta su revocación.
- `tests/claude-mac.test.ts` sustituye las expectativas antiguas de API por la ruta compartida: respuesta por el agente del dueño, ninguna llamada API y gasto a nombre de la colaboradora con `via: mac`, 0 $.
- Las invitaciones de prueba quedan vinculadas al dueño mediante `invites.invitedBy`, como las invitaciones reales. Vitest con PostgreSQL queda a cargo de Emmanuel, según su instrucción.
- ESLint pasó en todos los archivos de UI y pruebas de este bloque. La comprobación de tipos pasó durante la implementación; el coordinador vuelve a verificar el conjunto final.
