import { and, desc, eq, inArray, isNull } from "drizzle-orm";
import { replacedRedoPatch } from "./paradas";
import { getDb, schema } from "@/db/client";
import { SEEDANCE_26, SEEDANCE_26_NAME, SEEDANCE_25_NAME, HAPPY_WAN, MUSE_VIDEO, MOTION_TRANSFER, OBJECT_SWAP, SEEDANCE, WAN_PRIME, type ClipModel } from "@/lib/clip-models";
import type { AuthUser } from "@/server/auth";
import type { VideoKind } from "@/server/videos/brief";
import type { Video } from "@/server/videos/videos";

/**
 * Una corrección del dueño que pide otro MODO o MODELO para todo el vídeo («vuélvelo a generar en el modo replicar con
 * Wan 3.0 Prime»). Antes la app la trataba como un texto más y rehacía las 8 tomas «desde cero» con el mismo modo
 * (Vídeo 80 de EisWerk, lote 63, 08/12/2026). Ahora se cambian el tipo y el modelo como si los eligiera en la tarjeta,
 * se conserva su primera imagen aprobada y el clip sale con lo que pidió.
 */
export interface ModeChange {
  kind?: VideoKind;
  clipModel?: ClipModel;
}

const plain = (text: string) => text.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

/** Un modo pedido expresamente («modo replicar», «en replicar», «tipo desde cero»…), no un «repliques este vídeo» suelto. */
const KINDS: Array<[VideoKind, RegExp]> = [
  ["replicar", /\b(modo|funcion|tipo|opcion|forma)\s+(de\s+)?(replicar|replica)\b|\ben\s+(el\s+)?(modo\s+)?replicar\b|\bcomo\s+(una\s+)?replica\b/],
  ["desde_cero", /\b(modo|funcion|tipo|opcion)\s+(de\s+)?desde\s+cero\b|\ben\s+(el\s+)?modo\s+desde\s+cero\b/],
  ["solo_gancho", /\b(modo|funcion|tipo|opcion)\s+(de\s+)?solo\s+(el\s+)?gancho\b/],
];

const MODELS: Array<[ClipModel, RegExp]> = [
  [HAPPY_WAN, /\bhapp?y\s*(wan|one|guan)\b/],
  [MUSE_VIDEO, /\bmuse\s*(video|v[ií]deo|2(\.0)?\b)/],
  [WAN_PRIME, /\bwan\b(\s*3(\.0)?)?(\s*prime)?|\bone\s*3(\.0)?\s*prime\b/],
  [MOTION_TRANSFER, /\bg[ea]n?t?jutsu\b|\bmotion\s*(transfer|control)\b/],
  [OBJECT_SWAP, /\bobject\s*swap\b|\breplace\s*object\b/],
  [SEEDANCE_26, SEEDANCE_26_NAME],
  [SEEDANCE, SEEDANCE_25_NAME],
];

/** Lo que pide el texto (o `null` si no pide cambiar modo ni modelo). Solo cuenta un modelo si nombra uno solo. */
export function requestedModeChange(text: string): ModeChange | null {
  const t = plain(text);
  const kind = KINDS.find(([, re]) => re.test(t))?.[0];
  const models = MODELS.filter(([, re]) => re.test(t)).map(([model]) => model);
  const clipModel = models.length === 1 ? models[0] : undefined;
  return kind || clipModel ? { ...(kind ? { kind } : {}), ...(clipModel ? { clipModel } : {}) } : null;
}

/**
 * ¿Cambia el vídeo ENTERO? Un cambio de tipo, siempre. Un cambio de modelo solo si no se limita a una parte («el
 * gancho», «la toma 2», «del segundo 3 al 5»): eso lo sigue llevando la corrección por tomas.
 */
export function wholeVideoChange(video: Pick<Video, "kind" | "clipModel">, change: ModeChange | null, text: string): ModeChange | null {
  if (!change) return null;
  const kindChanges = change.kind !== undefined && change.kind !== video.kind;
  const partial = /\b(gancho|toma|escena|plano|segundo|seg\.?|tramo|principio|final|inicio)\b/.test(plain(text));
  const modelChanges = change.clipModel !== undefined && change.clipModel !== video.clipModel && (kindChanges || !partial);
  if (!kindChanges && !modelChanges) return null;
  return { ...(kindChanges ? { kind: change.kind } : {}), ...(change.clipModel !== undefined && (kindChanges || modelChanges) ? { clipModel: change.clipModel } : {}) };
}

const ACTIVE = ["intent", "submitting", "submitted", "unknown"] as const;

/**
 * Aplica el cambio como la tarjeta («Tipo» y «Modelo»): el desglose se rehace para el modo nuevo y el clip sale con él.
 * Su primera imagen aprobada se conserva (la de la escena 1 en «desde cero» es la apertura de la referencia). Los clips
 * y montajes del modo anterior se apartan para que no entren en el vídeo nuevo.
 */
export async function applyModeChange(user: AuthUser, video: Video, change: ModeChange, text: string): Promise<void> {
  const db = getDb();
  const { updateVideoChoices } = await import("@/server/videos/videos");
  const { SYSTEM_REJECT_PREFIX } = await import("@/server/videos/generations");
  const reason = `${SYSTEM_REJECT_PREFIX}del dueño: ${text}`.slice(0, 300);
  const rows = await db.select().from(schema.generations).where(eq(schema.generations.videoId, video.id)).orderBy(desc(schema.generations.id));
  if (rows.some((g) => (ACTIVE as readonly string[]).includes(g.status))) {
    const { HttpError } = await import("@/server/http");
    throw new HttpError(409, "Ya hay una generación en marcha.");
  }
  // Los clips y Topaz del modo anterior dejan de valer.
  const stale = rows.filter((g) => /^(clip|upscale)(:\d+)?$/.test(g.kind) && !g.rejectReason).map((g) => g.id);
  if (stale.length) await db.update(schema.generations).set({ rejectReason: reason }).where(inArray(schema.generations.id, stale));
  await db.update(schema.editRuns).set({ status: "failed", error: "Sustituido por el cambio de modo pedido por el dueño.", finishedAt: new Date() })
    .where(and(eq(schema.editRuns.videoId, video.id), inArray(schema.editRuns.status, ["queued", "running"])));
  await updateVideoChoices(user, video.id, { ...(change.kind ? { kind: change.kind } : {}), ...(change.clipModel ? { clipModel: change.clipModel } : change.kind && video.clipModel === SEEDANCE ? { clipModel: MUSE_VIDEO } : {}) });
  // Se queda solo la primera imagen aprobada; las aprobaciones por toma o escena eran del modo anterior.
  // La revisión del vídeo anterior («No cumple») ya no vale: con ella puesta el lote no pide nada (vídeo 80, 08/12).
  await db.update(schema.videos).set({ ...replacedRedoPatch(), review: null, tramoApprovals: {}, approvedClipResultId: null, editStatus: null, editRunId: null, autoSkipped: false, updatedAt: new Date() })
    .where(eq(schema.videos.id, video.id));
  if (video.batchId !== null) {
    await db.update(schema.batches).set({ status: "clips", pause: null })
      .where(and(eq(schema.batches.id, video.batchId), inArray(schema.batches.status, ["listo", "montado"]), isNull(schema.batches.pause)));
  }
  console.log(`[videos] Vídeo ${video.id}: el dueño pidió otro modo/modelo (${JSON.stringify(change)}); aplicado como en la tarjeta.`);
}
