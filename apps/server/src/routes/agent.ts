import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { getDb, isTransientDbError, TwiggyError, type DbClient } from "@twiggy/core";
import { runAgentTurn, type AgentEvent } from "../agent/orchestrator.js";
import { createRequireAuth } from "./auth.js";

const AgentChatBodySchema = z.object({
  messages: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        content: z.string().min(1),
      }),
    )
    .min(1),
  conversation_id: z.string().optional(),
  acknowledge_high_value: z.boolean().optional(),
  clarified: z.boolean().optional(),
});

export interface AgentRoutesOptions {
  db?: DbClient;
  mcpUrl?: string;
}

function writeSse(raw: NodeJS.WritableStream, evt: AgentEvent): void {
  raw.write(`event: ${evt.event}\ndata: ${JSON.stringify(evt.data)}\n\n`);
}

export async function registerAgentRoutes(
  app: FastifyInstance,
  options: AgentRoutesOptions = {},
): Promise<void> {
  const resolveDb = () => options.db ?? getDb();
  const requireAuth = createRequireAuth(resolveDb);

  app.post("/agent/chat", { preHandler: requireAuth }, async (req, reply) => {
    const body = AgentChatBodySchema.parse(req.body);
    const authHeader = req.headers.authorization ?? "";
    const rawToken = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";

    const port = Number(process.env.PORT ?? 8080);
    const mcpUrl = options.mcpUrl ?? process.env.MCP_INTERNAL_URL ?? `http://127.0.0.1:${port}/mcp`;

    reply.hijack();
    reply.raw.writeHead(200, {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    });

    try {
      await runAgentTurn({
        db: resolveDb(),
        userId: req.authUserId!,
        rawToken,
        messages: body.messages,
        mcpUrl,
        acknowledgeHighValue: body.acknowledge_high_value,
        clarified: body.clarified,
        emit: (evt) => writeSse(reply.raw, evt),
      });
    } catch (err) {
      const e = err as { name?: string; status?: number; code?: string | number; message?: string };
      console.error("[agent] chat failed:", {
        name: e?.name ?? "Error",
        status: e?.status ?? e?.code ?? null,
        message: String(e?.message ?? err).replace(/scrypt\$\S+/g, "scrypt$[redacted]").slice(0, 300),
      });
      const code = err instanceof TwiggyError ? err.code : isTransientDbError(err) ? "SERVICE_UNAVAILABLE" : "INTERNAL_ERROR";
      const message =
        err instanceof TwiggyError
          ? err.message
          : isTransientDbError(err)
            ? "Database temporarily unavailable. Please retry in a moment."
            : "Something went wrong while running Genie. Please retry.";
      writeSse(reply.raw, { event: "error", data: { message, code } });
    } finally {
      reply.raw.end();
    }
  });
}
