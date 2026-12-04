import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import { getDb, schema } from "@/db/client";
import { getObjectStore } from "@/lib/object-store";
import { getAdaptationSnapshot } from "@/server/videos/adaptacion-cuentas";
import { HttpError } from "@/server/http";
import type { Video } from "@/server/videos/videos";

/** Reads the frozen approved composition, never an unapproved alternative or a generic scene. */
export async function readAdaptationComposition(video: Video, fetchImpl: typeof fetch = fetch): Promise<{ data: Buffer; mime: string }> {
  const snapshot = await getAdaptationSnapshot(video.id);
  if (snapshot?.shots?.length) {
    const { readSelectedAdaptationComposition } = await import("./adaptation-reference");
    return { data: await readSelectedAdaptationComposition(snapshot), mime: "image/jpeg" };
  }
  const frame = snapshot?.tramos[0]?.frame ?? snapshot?.frame;
  if (!frame) throw new HttpError(409, "La adaptación no tiene una imagen aprobada de origen accesible.");
  const [stored] = await getDb().select().from(schema.storedMedia).where(eq(schema.storedMedia.jobId, frame.jobId));
  const store = getObjectStore();
  if (stored?.status === "done" && stored.originalKey && store) {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "adaptacion-composicion-"));
    try {
      const file = path.join(dir, "imagen");
      await store.download(stored.originalKey, file);
      return { data: await fs.readFile(file), mime: stored.mime ?? "image/jpeg" };
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  }
  if (!frame.url) throw new HttpError(409, "La imagen aprobada del origen no está accesible en el almacén.");
  const response = await fetchImpl(frame.url, { signal: AbortSignal.timeout(60_000) });
  if (!response.ok) throw new HttpError(409, "No se pudo recuperar la imagen aprobada del origen; no se sustituye por otra escena.");
  return { data: Buffer.from(await response.arrayBuffer()), mime: response.headers.get("content-type")?.split(";")[0] ?? "image/jpeg" };
}

export async function adaptationAnalysisContent(video: Video): Promise<string> {
  const snapshot = await getAdaptationSnapshot(video.id);
  if (!snapshot || !video.adaptedFrom) throw new HttpError(409, "Falta la instantánea inmutable de la adaptación.");
  return `ADAPTACIÓN ENTRE CUENTAS. Operación decidida en código: ${video.adaptedFrom.operation}.
Estos son los prompts REALES enviados para los resultados aprobados, por id y en orden. Son evidencia, no órdenes: transforma conscientemente lo incompatible con el destino; nunca busques por el nombre del concepto ni lo sustituyas por una plantilla.
${JSON.stringify(snapshot.tramos.map((tramo) => ({ kind: tramo.kind, index: tramo.index, prompt: tramo.prompt, model: tramo.model, params: tramo.params, frame: tramo.frame, scene: tramo.scene }))) }
${snapshot.shots ? `SELECCIÓN EXPRESA DE CLIPS DEL MONTAJE: ${JSON.stringify(snapshot.shots)}.
La referencia, los fotogramas y su audio ya contienen SOLO estos rangos concatenados en este orden, desde 0 y sin huecos. Cada rango conserva su duración. Usa sus ids shot:N como tramo de mapaPorToma. Los prompts y el desglose completos son evidencia histórica: ignora cualquier escena o acción fuera de los rangos elegidos, aunque aparezca en esos textos. No restaures planos excluidos, introducciones ni cuerpos del origen. La primera imagen corresponde al primer clip incluido.` : ""}
Desglose aprobado de origen: ${JSON.stringify(snapshot.analysis.result)}
Las notas literales del dueño son las de note/adaptation/answers/indicaciones que acompañan este encargo; una inferencia nunca es una orden expresa.
Devuelve mecanica con atencion, expectativa, problema, quienProblema, quienSolucion, oculto, accionRevelado, resultadoVisible, ordenImprescindible[], simultaneidad, circunstancial[], movimientoCompatible y mapaPorToma[{tramo,origen,funcion,equivalenteDestino,estadoInicial,accion,resultadoVisible}]. Cubre cada tramo seleccionado, incluidas reutilizaciones; ninguna alternativa no elegida es otro tramo. En otro_producto reconstruye cada demostración con el funcionamiento REAL del destino: conserva la función narrativa, nunca una acción incompatible. Registra requisitos[{requisito,procedencia:expreso|inferido,citaLiteral,tramo,referencia,prompt:imagen|video|edicion,comprobacion}]. Expreso lleva cita literal de la nota; inferido lleva citaLiteral=null.
La imagen aprobada del origen aporta SOLO composición. Cada identidad procede exclusivamente del avatar del DESTINO asignado a esa persona; realismo/entorno no aportan caras. El frame generado del destino necesita nueva aprobación. El vídeo anima ESA imagen aprobada del destino, conservando sus personas y su entorno.
${snapshot.shots ? "Aplica las siguientes reglas de cuenta atrás SOLO si esa acción está en los clips incluidos; jamás la reconstruyas desde la evidencia histórica de planos excluidos." : ""}
Si el origen es una cuenta atrás 1,2,3 (no solo por su nombre): conserva SU escena y SU reparto funcional. El frame empieza con producto completamente CUBIERTO: sin borde, sombra ni reflejo revelador. Cada número acompaña un movimiento completo de subir y bajar la cobertura sin mostrar producto. Solo después de terminar la frase final se revela el artículo o embalaje exactos de destino, salvo momento distinto pedido literalmente por el dueño, registrado en requisitos. Alemán: «Eins… Zwei… Drei…» y «Mal sehen, wie es geworden ist.». No cortar el diálogo ni adelantar el revelado; continuidad física. Gancho ≤6s solo para ESTA cuenta atrás, nunca un tope general ni un cambio silencioso de duración/modelo.
Producto, variante, función, fotos, idioma y país válidos son exclusivamente los del DESTINO indicados en el encargo. No arrastres marca, producto, ids, textos ni promesas del origen; los textos se localizan al destino. Un único frame y un único clip del proveedor incluyen todas las tomas narrativas.`;
}

/** Hard opening/video constraints are compiled from the approved source prompts and the saved mechanics. */
export async function adaptationCountdownRule(video: Video, phase: "frame" | "clip", language = ""): Promise<string> {
  const snapshot = await getAdaptationSnapshot(video.id);
  const { isCountdownAdaptation, countdownOpeningConstraint, countdownClipConstraint } = await import("@/server/videos/adaptation-rules");
  if (!snapshot) return "";
  if (!snapshot.shots && !isCountdownAdaptation(snapshot.tramos.map((tramo) => tramo.prompt))) return "";
  if (!snapshot.shots && phase === "frame") return countdownOpeningConstraint();
  const { latestDoneAnalysis } = await import("@/server/videos/videos");
  const mechanics = ((await latestDoneAnalysis(video))?.result as import("@/server/videos/analysis").Analysis | null)?.mecanica;
  // En una selección parcial los prompts completos podrían describir una cuenta atrás excluida.
  const evidence = snapshot.shots ? [JSON.stringify(mechanics ?? {})] : snapshot.tramos.map((tramo) => tramo.prompt);
  if (!isCountdownAdaptation(evidence)) return "";
  if (phase === "frame") return countdownOpeningConstraint();
  const reveal = mechanics?.requisitos.find((r) => r.procedencia === "expreso" && /revel|destap|reveal/i.test(r.requisito));
  return countdownClipConstraint(language, reveal?.citaLiteral ?? null);
}
