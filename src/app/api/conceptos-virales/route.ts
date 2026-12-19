import { handle, HttpError } from "@/server/http";
import { createViralConcept, listViralConcepts } from "@/server/viral-concepts";

export async function GET() {
  return handle(async user => Response.json({ concepts: await listViralConcepts(user!) }));
}
export async function POST(request: Request) {
  return handle(async user => {
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new HttpError(400, "Datos no válidos.");
    return Response.json({ concept: await createViralConcept(user!, body) }, { status: 201 });
  });
}
