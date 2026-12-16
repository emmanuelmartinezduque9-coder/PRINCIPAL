import { isSharedSlot } from "@/connectors/higgsfield/account";
import { handle, HttpError } from "@/server/http";
import { parsePersonId } from "@/server/people";
import { assignHiggsfield } from "@/server/higgsfield-assignments";

export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async owner => {
    const body = await request.json().catch(() => null);
    if (!body || (body.slot !== null && !isSharedSlot(body.slot))) throw new HttpError(400, "Elige una cuenta válida.");
    const id = parsePersonId((await params).id);
    if (!Number.isSafeInteger(id)) throw new HttpError(404, "Persona no encontrada.");
    await assignHiggsfield(owner!, id, body.slot);
    return Response.json({ ok: true });
  }, { role: "dueno" });
}
