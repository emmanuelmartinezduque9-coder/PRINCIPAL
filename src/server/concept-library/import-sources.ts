import fs from "node:fs/promises";
import path from "node:path";
import { familyOf, hash, masterSections, validateCatalog, type Catalog, type ConceptVersion, type Origin } from "./catalog";

export const DEFAULT_SOURCE_ROOT = "/Volumes/AutomatizacionProyecto/AUTOMATIZACION IA VIDEOS";
const MASTER = "CEREBRO/prompts/BIBLIOTECA_PROMPTS.md";
const VERSIONS = "CEREBRO/prompts/conceptos/_versiones";
const MECHANICS: Record<string, string> = {
  "SACAR PRODUCTO DE LA CAJA": "Desde la caja ya abierta, extraer físicamente el artículo; conservar manos, recorrido, escala y continuidad hasta mostrarlo.",
  "ABRIR LA CAJA Y VER EL PRODUCTO DENTRO": "Empezar con caja cerrada; abrirla y revelar el artículo dentro sin anticiparlo ni extraerlo por teletransporte.",
  "COGER LA CAJA DEL ESTANTE": "La mano alcanza una caja apoyada en el estante y la retira con agarre y contacto continuos.",
  "LEVANTAR LA CAJA Y MOSTRARLA": "Levantar la caja con las manos y orientar su cara principal hacia la cámara; conservar embalaje y geometría.",
  "COLOCAR LA CAJA EN EL CARRITO POV": "En POV, transportar y depositar la caja en el carrito mediante contacto físico visible.",
  "ARRASAR CON LAS CAJAS DEL ESTANTE": "Recoger sucesivamente las cajas del estante; conservar el gesto de llevarse muchas y la reacción narrativa.",
  "DEJAR CAER CAFE": "Bebida, reacción de sorpresa, soltar el vaso y giro de cámara hacia aquello que provoca la reacción; orden y causalidad conservados.",
  "DEJAR CAER EL CAFE ANTE EL ESCAPARATE": "Reacción ante el escaparate, caída real del vaso y revelado de lo que la provoca; conservar relación espacial con la tienda.",
  "ESCUPIR EL CAFE Y GIRO AL ESTANTE": "Sorpresa, expulsión del café y barrido hacia el estante; mantener orden, dirección y continuidad.",
  "BOTELLA CAE Y GIRO AL MURO DE CAJAS": "La botella cae como reacción y la cámara gira hacia la exposición que causa la sorpresa; caída y revelado conectados.",
  "NO WAY REGALO (aleman)": "Reacción hablada al regalo con sorpresa y revelado, conservando el diálogo y los papeles del prompt seleccionado.",
  "REGALO DESENVOLVER MMS": "Desenvolver el regalo, revelar la heladera, activar y preparar la receta; demostración especializada, no transferir su función a otro aparato.",
  "TIENDA SENALA Y GIRO A LOS BUZOS": "Una persona señala y la cámara sigue esa dirección para revelar los buzos; conservar el motivo del giro.",
  "SORPRESA Y BARRIDO A LOS BUZOS": "Reacción de sorpresa seguida de barrido hacia las prendas; no anticipar el objeto que explica la reacción.",
  "COLA EN LA TIENDA CON LOS PERROS": "Fila de compradores esperando el producto con sus perros; conservar la fila como espera, no multitud sin función.",
  "POV ACERCARSE A LA TIENDA": "Aproximación continua en primera persona hacia la tienda y descubrimiento de su exposición.",
  "ESCANEAR LA CAJA EN LA CAJA REGISTRADORA": "La trabajadora pasa el lector de mano por el código de la caja que sostiene la clienta; después recibe la caja y la deja en la cinta. La clienta sigue siendo clienta y conserva su reacción de alegría.",
  "DISCO NEVERA": "Una mano toma el disco, lo inserta en la unidad, esta se ilumina y el disco gira; mantener el giro hasta el cierre. Solo productos con esa función acreditada.",
};
const VARIABLES = ["cuenta", "producto", "variante", "embalaje", "país", "idioma", "entorno", "avatares", "vestuario", "ambientación", "texto", "CTA"];

/** Solo lee las fuentes. No consulta IA, proveedores ni trabajos de la aplicación. */
export async function readSourceCatalog(root = DEFAULT_SOURCE_ROOT): Promise<Catalog> {
  const sources: Origin[] = [];
  const omissions: Catalog["omissions"] = [];
  const rows = new Map<string, ConceptVersion>();
  async function read(relative: string) {
    const absolute = path.resolve(root, relative);
    if (!absolute.startsWith(path.resolve(root) + path.sep)) throw new Error(`Ruta fuera de fuentes: ${relative}`);
    const text = await fs.readFile(absolute, "utf8");
    sources.push({ path: relative, section: "archivo íntegro", sha256: hash(text) });
    return text;
  }
  function add(name: string, prompt: string, origin: Origin, options: {
    family?: string; account?: string | null; model?: string | null; metadata?: Record<string, unknown>; validated?: boolean;
  } = {}) {
    const family = options.family ?? familyOf(name);
    const sourceAccount = options.account ?? null;
    const promptHash = hash(prompt);
    const version = hash(JSON.stringify({ family, promptHash, sourceAccount }));
    const existing = rows.get(version);
    if (existing) {
      existing.origins.push(origin);
      if (options.metadata) existing.registeredRecords.push(options.metadata);
      if (options.validated) {
        existing.validation.state = "documented_template";
        existing.validation.evidence.push(origin);
      }
      return;
    }
    const specialized = /RECETA|DISCO NEVERA|DISCOS|DESENVOLVER MMS/i.test(family);
    const metadata = options.metadata;
    const examples: ConceptVersion["examples"] = [];
    for (const [key, kind] of [["frame", "image"], ["job_video", "video"]] as const) {
      if (typeof metadata?.[key] === "string") examples.push({ kind, sourceId: metadata[key] as string, accessible: false });
    }
    rows.set(version, {
      id: version, family, name, type: /RECETA|DESENVOLVER MMS/i.test(family) ? "secuencia" : /DISCO NEVERA/i.test(family) ? "cuerpo" : "gancho",
      version, originalPrompt: prompt, promptHash, sourceAccount, origins: [origin], registeredRecords: metadata ? [metadata] : [],
      fixedMechanic: { description: family === "1,2,3" ? "Ocultación completa; tres movimientos sincronizados con la cuenta; frase de revelado; destape posterior y resultado visible. Conservar la sincronización específica documentada de cada versión." : MECHANICS[family] ?? (/^RECETA/.test(family) ? "Conservar la receta y su secuencia exacta de ingredientes, montaje, activación y resultado del prompt; exclusivamente para la función de heladera acreditada." : `Conservar orden, papeles, causa y resultado del prompt íntegro de «${family}». Extracción estructurada pendiente.`), source: `${origin.path}#${origin.section}`, reviewed: false },
      adaptableVariables: VARIABLES,
      compatibility: { mode: specialized ? "specialized" : sourceAccount ? "unreviewed" : "general", products: specialized ? [/DISCO|DISCOS/i.test(family) ? "DISCOMAGIA" : "EISWERK"] : [], evidence: specialized ? origin.path + "#" + origin.section : "Compatibilidad funcional de cada adaptación pendiente de comprobar" },
      models: { sourceModel: options.model ?? null, verifiedProviderModels: [] },
      referenceRequirements: ["producto y variante exactos", "embalaje correspondiente si aparece", "identidad elegida", "entorno real o referencia propia", ...(family === "1,2,3" ? ["apertura con tela opaca completamente cubriente", "cajas exactas para el revelado"] : [])],
      validation: { state: options.validated ? "documented_template" : "pending", scope: "prompt", evidence: options.validated ? [origin] : [], note: "Estado documental del prompt; no acredita revisión visual, audio, aprobación de adaptaciones ni rendimiento comercial." },
      examples,
    });
  }
  // Las tarjetas actuales aportan alias y relación con versiones; nunca sustituyen el texto del clip.
  const versionCards = new Map<string, Origin[]>();
  const conceptRoot = "CEREBRO/prompts/conceptos";
  const accounts = (await fs.readdir(path.join(root, conceptRoot), { withFileTypes: true }))
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith("_")).map((entry) => entry.name).sort();
  for (const account of accounts) {
    const directory = `${conceptRoot}/${account}`;
    for (const file of (await fs.readdir(path.join(root, directory))).filter((file) => /^CONCEPTO_.*\.md$/.test(file)).sort()) {
      const relative = `${directory}/${file}`;
      const card = await read(relative);
      let section = "Tarjeta de concepto";
      for (const line of card.split("\n")) {
        if (line.startsWith("## ")) section = line.slice(3);
        const embedded = line.match(/!\[\[prompts\/conceptos\/_versiones\/([a-f0-9]{64})\]\]/);
        if (embedded) {
          const origins = versionCards.get(embedded[1]) ?? [];
          origins.push({ path: relative, section, sha256: hash(card) });
          versionCards.set(embedded[1], origins);
        }
      }
    }
  }
  const master = await read(MASTER);
  const sections = masterSections(master);
  const known = new Map(sections.map((s) => [s.name, familyOf(s.name)]));
  for (const s of sections) {
    // Las entradas maestras iniciales son plantillas; el historial posterior permanece en cuarentena privada.
    const initial = s.line < 1055;
    add(s.name, s.prompt, { path: MASTER, section: s.name, line: s.line, sha256: hash(master) }, {
      account: initial ? null : "__historico_sin_propietario__", validated: /validado\s*✅/i.test(s.name),
    });
  }
  const files = (await fs.readdir(path.join(root, VERSIONS))).filter((f) => /^[a-f0-9]{64}\.md$/.test(f)).sort();
  for (const file of files) {
    const relative = `${VERSIONS}/${file}`;
    const text = await read(relative);
    const json = text.match(/```json\r?\n([\s\S]*?)\r?\n```/);
    if (!json) throw new Error(`Faltan metadatos: ${relative}`);
    const m = JSON.parse(json[1]) as Record<string, unknown>;
    if (m.estado_prompt === "sin_texto_literal_en_registro") {
      omissions.push({ path: relative, reason: "Sin texto literal; un nombre o referencia no acredita el prompt enviado" });
      continue;
    }
    let prompt: string;
    if (typeof m.prompt_archivo === "string") prompt = await read(m.prompt_archivo);
    else if (typeof m.prompt === "string") prompt = m.prompt;
    else { omissions.push({ path: relative, reason: String(m.estado_prompt ?? "Sin texto literal") }); continue; }
    if (typeof m.prompt_sha256 === "string" && hash(prompt) !== m.prompt_sha256) throw new Error(`Hash incorrecto: ${relative}`);
    if (typeof m.prompt_bytes_utf8 === "number" && Buffer.byteLength(prompt) !== m.prompt_bytes_utf8) throw new Error(`Longitud incorrecta: ${relative}`);
    const declared = String(m.prompt_origen ?? "").match(/BIBLIOTECA\s*«([^»]+)»/i)?.[1];
    const family = declared && known.has(declared) ? known.get(declared)! : `Registro ${String(m.cuenta)}/${String(m.concepto)}`;
    add(String(m.nombre ?? m.concepto ?? file), prompt, { path: relative, section: String(m.procedencia ?? "Prompt registrado"), sha256: hash(text) }, {
      family, account: String(m.cuenta ?? "__sin_cuenta__"), model: typeof m.motor === "string" ? m.motor : null, metadata: m,
      // literal_en_registro / job presente nunca equivalen a aprobado.
    });
    const id = hash(JSON.stringify({ family, promptHash: hash(prompt), sourceAccount: String(m.cuenta ?? "__sin_cuenta__") }));
    rows.get(id)!.origins.push(...(versionCards.get(file.slice(0, -3)) ?? []));
  }
  const catalog: Catalog = { format: 1, omissions, sources: [...new Map(sources.map((s) => [s.path, s])).values()].sort((a, b) => a.path.localeCompare(b.path)), versions: [...rows.values()].sort((a, b) => a.family.localeCompare(b.family) || a.id.localeCompare(b.id)) };
  validateCatalog(catalog);
  return catalog;
}
