import { badRequest, handle } from "@/server/http";
import { conceptsForProduct, groupConceptFamilies } from "@/server/concept-library/selection";

/** Families and exact versions, scoped to the authorized destination product. */
export async function GET(request: Request) {
  return handle(async (user) => {
    const productId = Number(new URL(request.url).searchParams.get("productId"));
    if (!Number.isSafeInteger(productId) || productId <= 0) return badRequest("Elige el producto de destino.");
    const { versions } = await conceptsForProduct(user!, productId);
    return Response.json({ families: groupConceptFamilies(versions) });
  });
}
