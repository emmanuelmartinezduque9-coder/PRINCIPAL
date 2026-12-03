import { handle } from "@/server/http";
import { listAdaptationVideos } from "@/server/videos/adaptacion-cuentas";

/** Orígenes aprobados de todas las cuentas del dueño. */
export async function GET() {
  return handle(async (user) => Response.json({ videos: await listAdaptationVideos(user!) }));
}
