# Arreglos tras los lotes 121 y 128 de TaschenKniff (14/12/2026)

Emmanuel tuvo que corregir a mano casi todos los vídeos de esos lotes. Estas son las causas y lo que cambia en la app.

| Fallo | Causa | Arreglo |
|---|---|---|
| Rótulo doble (vídeos 20, 24, 6 y 10) | Desde la orden del 10/12 la referencia va a Higgsfield sin franjas difuminadas. Wan copia el rótulo quemado y el montaje pone el nuestro encima. | `referencia-limpia.ts`: con Wan y la referencia entera, si la referencia trae rótulos de edición se borran antes con Seedance 2.5 `video_edit` (1080p, sin audio), como se hizo a mano. Una vez por referencia y cuenta (caché en el almacén). Mientras Seedance trabaja, el vídeo espera su turno («Estamos comprobando…») y el lote sigue. Si la limpieza falla, va la referencia de siempre. |
| Voces inventadas en vídeos con canción (vídeos 22 y 8) | Desde el cambio de audio nativo, con Wan se mezclaba la voz del clip (×1,0) con la canción (×0,35). Wan se inventa voces y cuentas. | `montar_auto.py`: con canción y un plan sin diálogo pedido (`dialogueRequired` vacío) solo suena la canción. Con diálogo pedido, igual que antes. |
| Gancho 3,2,1 sin la sábana y contando «uno» (vídeos 23 y 9) | Apertura nueva y cuerpo con el mismo modelo (Happy Wan): `replicaOpeningPlan` no separaba la apertura. Salió un solo clip con la referencia entera y Wan copió su gancho. | **Retirado el 14/12 a las 22:50.** Separar la apertura con el mismo Wan rompía los lotes con planos de apertura antiguos («Falta el cierre generado…», lotes 75, 77, 92, 107, 118, 129 y 131 no abrían). Pendiente de rehacer solo para un gancho nuevo pedido en la nota. |
| La copia del lote decía «LV-Tasche» aunque la nota pedía «Gucci-Tasche» (vídeos 6, 8 y 9) | «Duplicar lote» pasaba a la copia los rótulos que había rellenado la app como si fueran manuales, y ganaban a la nota. | `batch-draft.ts`: solo pasa un rótulo escrito a mano (`auto_edit_texts` lo distingue). Los vídeos anteriores a esa columna no pasan nada y la nota manda. |
| Vídeos con «No cumple» para subir | La descarga del lote incluía todos los montajes. | `batchEditFiles`: solo entrega los que la revisión dio por buenos (o los que no pasaron por ella). Un «no cumple» se queda en su tarjeta con el fallo a la vista. |

La limpieza solo se hace con la referencia entera, no con tramos. Su gasto queda en el registro del servidor y en la caché (`creditos`), no en la tabla `generations`, que solo admite imagen, clip y subida a 1080p.
