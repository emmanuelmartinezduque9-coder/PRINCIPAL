import { handle, HttpError } from "@/server/http";
import { testProduct } from "@/server/viral-concepts";

export async function POST(request: Request) {
  return handle(async user => {
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new HttpError(400, "Datos no válidos.");
    return Response.json(await testProduct(user!, body), { status: 201 });
  });
}
