import { handle, HttpError } from "@/server/http";
import { deleteViralConcept, updateViralConcept } from "@/server/viral-concepts";

type Context = { params: Promise<{ id: string }> };
async function conceptId(context: Context) {
  const { id } = await context.params;
  if (!/^[1-9]\d*$/.test(id) || !Number.isSafeInteger(Number(id))) throw new HttpError(404, "Concepto no encontrado.");
  return Number(id);
}
export async function PATCH(request: Request, context: Context) {
  return handle(async user => {
    const id = await conceptId(context);
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new HttpError(400, "Datos no válidos.");
    return Response.json({ concept: await updateViralConcept(user!, id, body) });
  });
}
export async function DELETE(_request: Request, context: Context) {
  return handle(async user => {
    await deleteViralConcept(user!, await conceptId(context));
    return Response.json({ ok: true });
  });
}
