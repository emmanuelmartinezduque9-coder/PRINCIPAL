# Elegir canción (Emmanuel, 19/12/2026)

- Donde haya que elegir canción se elige **escuchándola**, como en la biblioteca, nunca en una lista de nombres. Un solo
  componente, `src/components/songs/song-list.tsx`: tocar la fila la reproduce desde su drop y «Elegir» la escoge. Lo usan la
  pregunta «¿Qué canción?», la tarjeta, el tablero, el lote nuevo y «Pedir un vídeo».
- **«Sin canción»** (`audio_mode = 'sin_cancion'`) existe en «Desde cero» y «Adaptar referencia»: no se vuelve a preguntar y el
  montaje suena con el audio de los clips, sin música de respaldo. En las réplicas sigue «Audio original».
