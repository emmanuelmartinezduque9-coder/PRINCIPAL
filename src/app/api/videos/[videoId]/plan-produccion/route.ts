import { handle } from "@/server/http";
import { productionPlan } from "@/server/videos/plan-produccion";

const parseId = (value: string) => (/^[1-9]\d{0,15}$/.test(value) ? Number(value) : Number.NaN);

/** El plan de producción del vídeo y su presupuesto, sin gastar nada (`plan-produccion.ts`). */
export async function GET(_request: Request, { params }: { params: Promise<{ videoId: string }> }) {
  return handle(async (user) => {
    const { videoId } = await params;
    return Response.json(await productionPlan(user!, parseId(videoId)));
  });
}
