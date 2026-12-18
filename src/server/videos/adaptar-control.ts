import type { ReferenceTake, ShotPlace } from "./tomas";

export const ERROR_ADAPTACION = "Adaptación detenida tras dos desgloses.";
export type Tramo = { desde: number; hasta: number; quePasa: string };
export type DatosAdaptacion = {
  papel?: "gancho" | "cuerpo" | "cta";
  tramos?: Tramo[];
  fuenteCuerpo?: "body_recipe" | "competencia" | "ficha";
  revisionFps?: number;
  fotogramaInicio?: number;
  cuentaAtrasConManta?: boolean;
  generateAudio?: boolean;
};

type Toma = DatosAdaptacion & Pick<ShotPlace, "startS" | "endS" | "action" | "videoPrompt" | "speech">;
export const marca = (t: Tramo) => `${t.desde}-${t.hasta} s:`;
export const conVideo = (t: DatosAdaptacion) => t.papel === "gancho" && !t.cuentaAtrasConManta;
export const rangoGancho = (t: Toma) => conVideo(t) ? { startMs: 0, endMs: Math.round(t.endS * 1000) } : null;
export const frasesFijas = "ORGANIC VIDEO FILMED WITH AN iPHONE, NOT AN AD. natural fast movements at real speed, no slow motion, every action already under way. No text, no subtitles.";

export function revisarAdaptacion(tomas: Toma[]): string[] {
  const errores: string[] = [];
  if (tomas[0]?.papel !== "gancho") errores.push("Falta el gancho inicial.");
  if (!tomas.some(t => t.papel === "cuerpo")) errores.push("Falta el cuerpo del producto.");
  for (const [i, t] of tomas.entries()) {
    const fallo = (texto: string) => errores.push(`Toma ${i + 1}: ${texto}`);
    if (!t.action?.trim()) fallo("falta la acción.");
    if (!["gancho", "cuerpo", "cta"].includes(t.papel ?? "")) fallo("falta el papel.");
    if (t.papel === "cuerpo" && !["body_recipe", "competencia", "ficha"].includes(t.fuenteCuerpo ?? "")) fallo("falta la fuente del cuerpo.");
    if (typeof t.speech !== "string") fallo("falta speech, vacío si nadie habla.");
    if (t.speech?.trim() && (!t.generateAudio || !t.videoPrompt.includes(t.speech.trim()) || /\b(no (speech|talking|dialogue|voices?)|nobody (speaks|talks)|silent)\b/i.test(t.videoPrompt))) fallo("la voz debe ser literal y con audio nativo.");
    if (t.papel !== "gancho") continue;
    if (i || t.startS !== 0 || t.endS > 6) fallo("el gancho debe empezar en 0 y durar como máximo seis segundos.");
    if (!(Number.isFinite(t.revisionFps) && t.revisionFps! >= 6)) fallo("faltan los 6 fps del gancho.");
    if (!(t.fotogramaInicio! >= 0 && t.fotogramaInicio! <= 0.3)) fallo("se necesita el fotograma inicial entre 0 y 0,3 s.");
    const marcas = new Set(t.videoPrompt.match(/(?<![\d.])\d+(?:\.\d+)?-\d+(?:\.\d+)? s:/g));
    let fin = 0;
    for (const tramo of t.tramos ?? []) {
      if (tramo.desde !== fin || !(tramo.hasta > fin) || !tramo.quePasa.trim()) fallo(`tramo incompleto o discontinuo desde ${fin} s.`);
      if (!marcas.has(marca(tramo))) fallo(`falta ${marca(tramo)} en el prompt.`);
      fin = tramo.hasta;
    }
    if (!fin || Math.abs(t.endS - fin) > 0.001) fallo("los tramos deben cubrir todo el gancho desde 0.");
  }
  return errores;
}

export function tiemposRevision(duracionMs: number, finMs = 6000) {
  const tiempos = new Set<number>();
  for (let ms = 0; ms < duracionMs; ms += 500) tiempos.add(ms);
  for (let i = 0; i * 1000 / 6 < Math.min(finMs, duracionMs); i++) tiempos.add(Math.round(i * 1000 / 6));
  return [...tiempos].sort((a, b) => a - b);
}

/** El proveedor recibe el intervalo exacto, también si contiene cortes internos. */
export async function referenciaGancho(toma: Toma, recortar: (rango: { startMs: number; endMs: number }) => Promise<string>) {
  const rango = rangoGancho(toma);
  if (!rango) return null;
  return { role: "video_references" as const, value: await recortar(rango) };
}

/** Conserva los cortes internos en el relato del primer clip y los externos como límites del montaje. */
export function agruparGancho(tomas: ReferenceTake[], revelacion: number) {
  const duracion = tomas.at(-1)!.hastaS;
  // La detección visual propone el corte y ffmpeg lo afina unos fotogramas.
  const corte = tomas.slice(0, -1).map(t => t.hastaS)
    .sort((a, b) => Math.abs(a - revelacion) - Math.abs(b - revelacion))[0];
  const fin = Math.min(6, Math.abs(corte - revelacion) <= 0.5 ? corte : revelacion, duracion);
  const inicio = tomas.filter(t => t.desdeS < fin);
  return [{
    desdeS: 0, hastaS: fin, duracionS: fin,
    queSeVe: inicio.map(t => `${t.desdeS}-${Math.min(fin,t.hastaS)} s: ${t.queSeVe}`).join(" "),
    camara: inicio.map(t => t.camara).join(" "),
    rotulos: inicio.flatMap(t => t.rotulos ?? []),
  }, ...tomas.filter(t => t.hastaS > fin).map(t => t.desdeS >= fin ? t : { ...t, desdeS: fin, duracionS: t.hastaS - fin })];
}

export function palabraComentario(nombre: string) {
  if (/TaschenKniff/i.test(nombre)) return "TASCHE";
  if (/WimpernSchwung/i.test(nombre)) return "WIMPERN";
  if (/GrummelBall/i.test(nombre)) return "BALL";
  if (/EisWerk/i.test(nombre)) return "EisWerk";
  return nombre;
}

export const soloVozNativa = (kind: string) => kind === "adaptar_referencia";

/**
 * Una imagen por sitio: las tomas con el mismo id de sitio comparten escena (y su imagen), aunque cambie el plano o
 * se vuelva al sitio después de un corte. Lote 174 (18/12/2026): agrupar por la descripción del sitio dio seis
 * imágenes y salones distintos para las tomas del mismo sofá.
 */
export function escenasPorSitio<T extends { sitio?: string; place: string; sceneIndex?: number }>(tomas: T[]): T[] {
  const sitios = new Map<string, number>();
  for (const toma of tomas) {
    const sitio = (toma.sitio || toma.place).trim().toLowerCase();
    if (!sitios.has(sitio)) sitios.set(sitio, sitios.size);
    toma.sceneIndex = sitios.get(sitio);
  }
  return tomas;
}
