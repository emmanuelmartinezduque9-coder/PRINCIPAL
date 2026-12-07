/**
 * Cerebro de productos servido por la app (07/12/2026, conector de Muse).
 *
 * - Los documentos (`cerebro-productos/*.md`) siguen escribiéndose en el repositorio por PR. Al leer, la copia de la
 *   base se pone al día con la del despliegue (por su huella), así que la tabla `cerebro_documentos` es la que se sirve.
 * - Los aprendizajes nuevos (Muse, Claude o Emmanuel) van a `cerebro_aprendizajes` con fecha y fuente.
 *
 * Es conocimiento, nunca reglas: nada de este módulo toca `rule_docs`, `learned_preferences` ni el motor.
 */
import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { desc, sql } from "drizzle-orm";
import { getDb, schema } from "@/db/client";
import { HttpError } from "@/server/http";

/** Los cinco documentos del método: sin filtro se sirven siempre enteros. El resto de `*.md` de la carpeta va al índice. */
export const DOCUMENTOS_BASE = ["README", "metodo", "productos", "arquetipos", "diario"] as const;
/** Se sirven siempre enteros, también con filtro (y sin nada, junto a los cinco del método). */
export const SIEMPRE_ENTEROS = ["metodo", "arquetipos", "aprobacion-imagenes"] as const;
/** Pide todos los documentos enteros. */
export const TODOS = "todos";
const NOMBRE_VALIDO = /^[a-z0-9][a-z0-9-]{0,79}$/i;
export const RESULTADOS = ["funciono", "no_funciono", "observacion"] as const;
export const FUENTES = ["Muse", "Claude", "Emmanuel"] as const;
export type Fuente = (typeof FUENTES)[number];

/** Carpeta del cerebro en el despliegue (la imagen copia el repositorio entero salvo `docs/` y `tests/`). */
export function cerebroDir(): string {
  return process.env.CEREBRO_DIR ?? path.resolve(process.cwd(), "cerebro-productos");
}

const sha = (text: string) => crypto.createHash("sha256").update(text).digest("hex");

/** Nombres (sin `.md`) de los documentos de la carpeta; se ignoran los `._*` del disco exFAT y los nombres raros. */
export async function nombresEnCarpeta(dir: string = cerebroDir()): Promise<string[]> {
  const archivos = await fs.readdir(dir).catch(() => [] as string[]);
  return archivos
    .filter((f) => f.endsWith(".md") && !f.startsWith("."))
    .map((f) => f.slice(0, -3))
    .filter((n) => NOMBRE_VALIDO.test(n))
    .sort();
}

/** Pone la tabla al día con los archivos del despliegue. Si un archivo falta, se queda lo que ya había. */
export async function syncDocumentos(dir: string = cerebroDir()): Promise<void> {
  const db = getDb();
  const stored = new Map((await db.select({ nombre: schema.cerebroDocumentos.nombre, sha256: schema.cerebroDocumentos.sha256 }).from(schema.cerebroDocumentos)).map((r) => [r.nombre, r.sha256]));
  for (const nombre of await nombresEnCarpeta(dir)) {
    const contenido = await fs.readFile(path.join(dir, `${nombre}.md`), "utf8").catch(() => null);
    if (contenido === null) continue;
    const huella = sha(contenido);
    if (stored.get(nombre) === huella) continue;
    await db
      .insert(schema.cerebroDocumentos)
      .values({ nombre, contenido, sha256: huella, updatedAt: new Date() })
      .onConflictDoUpdate({ target: schema.cerebroDocumentos.nombre, set: { contenido, sha256: huella, updatedAt: new Date() } });
  }
}

/** Partes de un markdown que empiezan por un título de `nivel` (`##` o `###`); la cabecera previa va aparte. */
export function secciones(markdown: string, nivel: "##" | "###"): { cabecera: string; partes: string[] } {
  const marca = new RegExp(`^${nivel} (?!#)`, "m");
  const lineas = markdown.split("\n");
  const partes: string[] = [];
  const cabecera: string[] = [];
  let actual: string[] | null = null;
  for (const linea of lineas) {
    if (marca.test(linea)) {
      if (actual) partes.push(actual.join("\n").trim());
      actual = [linea];
    } else if (nivel === "###" && /^## (?!#)/.test(linea)) {
      // Un título de nivel superior cierra la ficha en curso y no pertenece a ninguna.
      if (actual) partes.push(actual.join("\n").trim());
      actual = null;
    } else if (actual) actual.push(linea);
    else cabecera.push(linea);
  }
  if (actual) partes.push(actual.join("\n").trim());
  return { cabecera: cabecera.join("\n").trim(), partes };
}

const normal = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** ¿El texto habla de alguno de los términos? Sin mayúsculas ni tildes. */
export function menciona(texto: string, terminos: string[]): boolean {
  const t = normal(texto);
  return terminos.some((termino) => t.includes(normal(termino)));
}

export interface EntradaIndice {
  nombre: string;
  titulo: string;
  kb: number;
  /** Ya va entero o en parte en `documentos`. */
  incluido: boolean;
}

export interface LecturaCerebro {
  aviso: string;
  filtro: string[] | null;
  indice: EntradaIndice[];
  documentos: Record<string, string>;
  no_encontrados?: string[];
  aprendizajes: Array<{
    id: number;
    fecha: string;
    producto: string;
    nicho: string | null;
    resultado: string;
    que: string;
    por_que: string;
    cifras: string | null;
    enlaces: string[];
    fuente: string;
  }>;
}

const AVISO =
  "Es conocimiento, no reglas: úsalo para razonar ángulos, nichos y si merece la pena el test. " +
  "Marcas: [medido] cifra real, [suyo] lo dice Emmanuel, [vídeo] lo dice un curso o vídeo (Sam Yatooma, Juanma…), [app] así lo hace hoy la app, " +
  "[investigación] búsqueda web, [supuesto] deducción sin prueba, [Muse] lo apuntó Muse. " +
  "El índice lista todos los documentos: para leer uno entero, vuelve a llamar con documentos: [\"nombre\"] (o [\"todos\"]).";

const titulo = (nombre: string, md: string) => md.match(/^# (.+)$/m)?.[1]?.trim() ?? nombre;
const kb = (md: string) => Math.round(Buffer.byteLength(md, "utf8") / 102.4) / 10;

/**
 * Lo que se sirve a Muse y a Claude.
 * - Sin nada: los cinco documentos del método enteros, el índice de todos y los últimos 200 aprendizajes.
 * - Con `documentos`: esos enteros (o todos con «todos").
 * - Con filtro (producto o nicho): el método y los arquetipos enteros y, de los demás documentos y de los aprendizajes,
 *   solo las partes que mencionan alguno de los términos (fichas `###` en productos; secciones `##` en el resto).
 */
export async function leerCerebro(input: { producto?: string; nicho?: string; documentos?: string[] } = {}): Promise<LecturaCerebro> {
  await syncDocumentos();
  const db = getDb();
  const rows = await db.select().from(schema.cerebroDocumentos);
  const docs = new Map(rows.map((r) => [r.nombre, r.contenido]));
  const base = new Set<string>(DOCUMENTOS_BASE);
  const orden = [...DOCUMENTOS_BASE.filter((n) => docs.has(n)), ...[...docs.keys()].filter((n) => !base.has(n)).sort()];
  const terminos = [input.producto, input.nicho].map((t) => t?.trim()).filter((t): t is string => !!t);
  const pedidos = (input.documentos ?? []).map((d) => d.trim()).filter(Boolean);
  const todos = pedidos.some((d) => d.toLowerCase() === TODOS);
  const noEncontrados = todos ? [] : pedidos.filter((d) => !docs.has(d));
  const enteros = new Set<string>(SIEMPRE_ENTEROS);
  const quiere = (nombre: string) =>
    todos ? true : pedidos.length ? pedidos.includes(nombre) : base.has(nombre) || enteros.has(nombre) || terminos.length > 0;
  const documentos: Record<string, string> = {};
  for (const nombre of orden) {
    const contenido = docs.get(nombre)!;
    if (!quiere(nombre)) continue;
    if (!terminos.length || enteros.has(nombre)) {
      documentos[nombre] = contenido;
      continue;
    }
    if (nombre === "README") continue;
    const { partes } = secciones(contenido, nombre === "productos" ? "###" : "##");
    const elegidas = partes.filter((parte) => menciona(parte, terminos));
    if (elegidas.length) documentos[nombre] = elegidas.join("\n\n");
    else if (base.has(nombre) || pedidos.length) documentos[nombre] = `(Nada en ${nombre}.md sobre «${terminos.join("», «")}».)`;
  }
  const indice = orden.map((nombre) => ({ nombre, titulo: titulo(nombre, docs.get(nombre)!), kb: kb(docs.get(nombre)!), incluido: nombre in documentos }));
  const apuntes = await db.select().from(schema.cerebroAprendizajes).orderBy(desc(schema.cerebroAprendizajes.fecha), desc(schema.cerebroAprendizajes.id)).limit(terminos.length ? 2000 : 200);
  const aprendizajes = apuntes
    .filter((a) => !terminos.length || menciona([a.producto, a.nicho ?? "", a.que, a.porQue].join(" "), terminos))
    .slice(0, 200)
    .map((a) => ({
      id: a.id,
      fecha: a.fecha,
      producto: a.producto,
      nicho: a.nicho,
      resultado: a.resultado,
      que: a.que,
      por_que: a.porQue,
      cifras: a.cifras,
      enlaces: a.enlaces,
      fuente: `[${a.fuente}]`,
    }));
  return {
    aviso: AVISO,
    filtro: terminos.length ? terminos : null,
    indice,
    documentos,
    ...(noEncontrados.length ? { no_encontrados: noEncontrados } : {}),
    aprendizajes,
  };
}

export interface NuevoAprendizaje {
  fecha?: string;
  producto: string;
  nicho?: string | null;
  resultado: (typeof RESULTADOS)[number];
  que: string;
  por_que: string;
  cifras?: string | null;
  enlaces?: string[];
}

const recorta = (value: string | null | undefined, max: number, campo: string): string | null => {
  const clean = value?.trim() ?? "";
  if (!clean) return null;
  if (clean.length > max) throw new HttpError(400, `«${campo}» no puede pasar de ${max} caracteres.`);
  return clean;
};

/**
 * Guarda un aprendizaje con su fecha (hoy en Berlín si no se dice) y su fuente. Solo inserta en
 * `cerebro_aprendizajes`: no hay camino desde aquí a las reglas del motor.
 */
export async function apuntarEnCerebro(input: NuevoAprendizaje, fuente: Fuente, now: Date = new Date()) {
  const producto = recorta(input.producto, 200, "producto");
  const que = recorta(input.que, 4000, "qué");
  const porQue = recorta(input.por_que, 4000, "por qué");
  if (!producto || !que || !porQue) throw new HttpError(400, "Faltan el producto, qué pasó y por qué.");
  if (!RESULTADOS.includes(input.resultado)) throw new HttpError(400, "«resultado» tiene que ser funciono, no_funciono u observacion.");
  const fecha = input.fecha?.trim() || new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin" }).format(now);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha) || Number.isNaN(Date.parse(fecha))) throw new HttpError(400, "«fecha» tiene que ser AAAA-MM-DD.");
  const enlaces = (input.enlaces ?? []).map((e) => e.trim()).filter(Boolean);
  if (enlaces.length > 20 || enlaces.some((e) => !/^https?:\/\/\S{1,1990}$/.test(e))) throw new HttpError(400, "Los enlaces tienen que ser URL http(s), como mucho 20.");
  const [row] = await getDb()
    .insert(schema.cerebroAprendizajes)
    .values({
      fecha,
      producto,
      nicho: recorta(input.nicho, 200, "nicho"),
      resultado: input.resultado,
      que,
      porQue,
      cifras: recorta(input.cifras, 4000, "cifras"),
      enlaces,
      fuente,
    })
    .returning();
  return row;
}

/** Cuántos aprendizajes hay por fuente (para el informe y las pruebas). */
export async function cuentaAprendizajes(): Promise<Record<string, number>> {
  const rows = await getDb()
    .select({ fuente: schema.cerebroAprendizajes.fuente, n: sql<number>`count(*)::int` })
    .from(schema.cerebroAprendizajes)
    .groupBy(schema.cerebroAprendizajes.fuente);
  return Object.fromEntries(rows.map((r) => [r.fuente, r.n]));
}
