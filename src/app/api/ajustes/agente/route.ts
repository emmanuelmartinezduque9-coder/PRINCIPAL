import { scrapeCreatorsReady } from "@/connectors/scrapecreators/client";
import { agentStatus, createAgentToken, listAgents, revokeAgent } from "@/server/agent";
import { handle } from "@/server/http";

/**
 * `enlaces`: hay un Mac dado de alta, así que se pueden pegar enlaces aunque ahora esté desconectado (esperan en cola).
 * Si quien pregunta tiene un Mac disponible (propio o de su organización, `{ online }`), puede pegar enlaces. El dueño
 * ve además cuándo dio señales por última vez y sus Mac con ficha en vigor.
 */
export async function GET() {
  return handle(async (user) => {
    const status = await agentStatus(user!);
    const enlaces = status.lastSeenAt !== null || scrapeCreatorsReady();
    const body = user!.role === "dueno" ? { ...status, enlaces, agents: await listAgents(user!) } : { online: status.online, enlaces };
    return Response.json(body, { headers: { "Cache-Control": "no-store" } });
  });
}

/** Crea la ficha de un Mac (`name`): `{ agentId, token }`. La ficha solo se enseña aquí. Solo el dueño. */
export async function POST(request: Request) {
  return handle(
    async (owner) => {
      const body = (await request.json().catch(() => null)) as { name?: unknown } | null;
      const created = await createAgentToken(owner!, typeof body?.name === "string" ? body.name : "");
      return Response.json(created, { status: 201, headers: { "Cache-Control": "no-store" } });
    },
    { role: "dueno" },
  );
}

/** Revoca la ficha de un Mac (`agentId`). Solo el dueño. */
export async function DELETE(request: Request) {
  return handle(
    async (owner) => {
      const body = (await request.json().catch(() => null)) as { agentId?: unknown } | null;
      await revokeAgent(owner!, typeof body?.agentId === "number" ? body.agentId : Number.NaN);
      return Response.json({ ok: true });
    },
    { role: "dueno" },
  );
}
