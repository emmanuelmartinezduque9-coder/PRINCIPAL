import { handle, HttpError } from "@/server/http";
import { setPreferenceActive } from "@/server/videos/comprobacion";

/** Activa o desactiva lo aprendido de una corrección suya: `{ "activa": true | false }`. Solo el dueño. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async (user) => {
    const id = Number((await params).id);
    if (!Number.isInteger(id) || id <= 0) throw new HttpError(400, "Preferencia no válida.");
    const body = (await request.json().catch(() => null)) as { activa?: unknown } | null;
    return Response.json(await setPreferenceActive(user!, id, body?.activa));
  });
}
