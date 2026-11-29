import { handle } from "@/server/http";
import { caseProposalMarkdown, caseProposals } from "@/server/videos/aprendizaje/ejemplos";

export async function GET(request: Request) {
  return handle(async () => new URL(request.url).searchParams.get("format") === "json"
    ? Response.json(await caseProposals())
    : new Response(await caseProposalMarkdown(), { headers: { "Content-Type": "text/markdown; charset=utf-8" } }), { role: "dueno" });
}
