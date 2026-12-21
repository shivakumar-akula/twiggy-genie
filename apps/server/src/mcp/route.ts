import type { FastifyInstance } from "fastify";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { getDb, type DbClient } from "@twiggy/core";
import { createRequireAuth } from "../routes/auth.js";
import { createTwiggyMcpServer } from "./server.js";

export interface McpRouteOptions {
  db?: DbClient;
}

export async function registerMcpRoute(
  app: FastifyInstance,
  options: McpRouteOptions = {},
): Promise<void> {
  const resolveDb = () => options.db ?? getDb();
  const requireAuth = createRequireAuth(resolveDb);

  app.post("/mcp", { preHandler: requireAuth }, async (req, reply) => {
    const db = resolveDb();
    const userId = req.authUserId!;

    const server = createTwiggyMcpServer(db, userId);
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
    });

    reply.hijack();

    let closed = false;
    const cleanup = () => {
      if (closed) return;
      closed = true;
      void transport.close();
      void server.close();
    };
    reply.raw.on("close", cleanup);

    try {
      await server.connect(transport);
      await transport.handleRequest(req.raw, reply.raw, req.body);
    } catch (err) {
      cleanup();
      if (!reply.raw.headersSent) {
        reply.raw.writeHead(500, { "content-type": "application/json" });
        reply.raw.end(
          JSON.stringify({
            jsonrpc: "2.0",
            error: {
              code: -32603,
              message: err instanceof Error ? err.message : "Internal MCP server error",
            },
            id: null,
          }),
        );
      }
    }
  });

  // Stateless mode does not maintain SSE sessions for GET/DELETE
  for (const method of ["get", "delete"] as const) {
    app[method]("/mcp", { preHandler: requireAuth }, async (_req, reply) => {
      return reply.code(405).send({
        jsonrpc: "2.0",
        error: {
          code: -32000,
          message: "Method not allowed in stateless Streamable HTTP mode.",
        },
        id: null,
      });
    });
  }
}
