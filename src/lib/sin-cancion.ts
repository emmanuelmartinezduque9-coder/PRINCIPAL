/**
 * «Sin canción» en los vídeos por tomas (orden de Emmanuel, 19/12/2026): no se pone música; suena el propio clip (voces y
 * ruidos). Es una elección, distinta de no haber elegido todavía: con ella no se pregunta la canción. Viaja en `songId`.
 */
export const NO_SONG = "sin_cancion";
export type SongChoice = number | typeof NO_SONG | null;
