import { batchDraftFor } from "@/server/videos/batch-draft";
import { handle } from "@/server/http";
import { duplicateBatch } from "@/server/videos/batches";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async (user) => {
    const { id } = await params;
    const batchId = /^[1-9]\d{0,15}$/.test(id) ? Number(id) : Number.NaN;
    const body = await request.json().catch(() => null);
    return Response.json({ batch: await duplicateBatch(user!, batchId, body) }, { status: 201 });
  });
}

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async (user) => {
    const { id } = await params;
    if (!/^[1-9]\d*$/.test(id) || !Number.isSafeInteger(Number(id))) return new Response(null, { status: 404 });
    return Response.json(await batchDraftFor(user!, Number(id)), { headers: { "Cache-Control": "private, no-store" } });
  });
}
