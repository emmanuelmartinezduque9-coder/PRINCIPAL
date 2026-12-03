import { handle, HttpError } from "@/server/http";
import { approveVariantPackaging, generateVariantPackaging, packagingOf } from "@/server/packaging";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async (user) => Response.json({ packaging: await packagingOf(user!, Number((await params).id)) }));
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async (user) => {
    const productId = Number((await params).id);
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object") throw new HttpError(400, "Petición no válida.");
    const variantId = body.variantId;
    if (variantId !== null && (!Number.isSafeInteger(variantId) || variantId <= 0)) throw new HttpError(400, "Variante no válida.");
    if (body.action === "aprobar") {
      if (!Number.isSafeInteger(body.attemptId) || !Number.isSafeInteger(body.photoId)) throw new HttpError(400, "Intento no válido.");
      return Response.json(await approveVariantPackaging(user!, productId, variantId, body.attemptId, body.photoId));
    }
    if (body.action !== "generar") throw new HttpError(400, "Acción no válida.");
    return Response.json(await generateVariantPackaging(user!, productId, variantId, body.correction ?? ""), { status: 202 });
  });
}
