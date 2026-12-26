import fs from "node:fs";
import path from "node:path";
import fastifyStatic from "@fastify/static";
import Fastify from "fastify";
import { isTransientDbError, resolveGuardrailsMode, TwiggyError, type DbClient } from "@twiggy/core";
import { ZodError, type HealthResponse } from "@twiggy/shared";
import { registerMcpRoute } from "./mcp/route.js";
import { registerAgentRoutes } from "./routes/agent.js";
import { registerAuthRoutes } from "./routes/auth.js";
import { registerCommerceRoutes } from "./routes/commerce.js";
import { registerEvalReportRoutes } from "./routes/evals.js";
import { registerGroupRoutes } from "./routes/group.js";
import { registerTtsRoutes } from "./routes/tts.js";

export interface BuildServerOptions {
  db?: DbClient;
  mcpUrl?: string;
}

function resolveWebDistDir(): string | null {
  const candidates = [
    path.resolve(import.meta.dirname, "../../web/dist"),
    path.resolve(import.meta.dirname, "../../../web/dist"),
    path.resolve(process.cwd(), "apps/web/dist"),
    path.resolve(process.cwd(), "../web/dist"),
  ];
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, "index.html"))) {
      return dir;
    }
  }
  return null;
}

function isApiPath(urlPath: string): boolean {
  const clean = urlPath.split("?")[0] ?? urlPath;
  return (
    clean === "/health" ||
    clean === "/mcp" ||
    clean.startsWith("/api/") ||
    clean === "/api" ||
    clean.startsWith("/agent/") ||
    clean === "/agent"
  );
}

function isSensitiveOrInternalMessage(msg: string): boolean {
  return /failed query:|select |insert into|update |delete from|scrypt\$|password_hash|postgres:\/\//i.test(
    msg,
  );
}

export function buildServer(options: BuildServerOptions = {}) {
  resolveGuardrailsMode();

  const app = Fastify({ logger: false });

  app.setErrorHandler((error, _req, reply) => {
    if (error instanceof TwiggyError) {
      return reply.code(error.statusCode).send({
        code: error.code,
        message: error.message,
        ...(error.details ? { details: error.details } : {}),
        error: {
          code: error.code,
          message: error.message,
          ...(error.details ? { details: error.details } : {}),
        },
      });
    }
    if (error instanceof ZodError) {
      return reply.code(400).send({
        code: "INVALID_INPUT",
        message: "Request validation failed",
        details: { issues: error.issues },
        error: {
          code: "INVALID_INPUT",
          message: "Request validation failed",
        },
      });
    }

    const err = error as { statusCode?: number; message?: string; cause?: { message?: string; code?: string } };
    const safeCause = err.cause?.code ?? err.cause?.message ?? err.message ?? "Internal error";
    // Log summary server-side without dumping full SQL params / password hashes
    console.error("[server] request error:", String(safeCause).replace(/scrypt\$\S+/g, "scrypt$[redacted]").slice(0, 240));

    if (isTransientDbError(error)) {
      return reply.code(503).send({
        code: "SERVICE_UNAVAILABLE",
        message: "Database temporarily unavailable. Please retry in a moment.",
        error: {
          code: "SERVICE_UNAVAILABLE",
          message: "Database temporarily unavailable. Please retry in a moment.",
        },
      });
    }

    const status =
      err.statusCode && err.statusCode >= 400 && err.statusCode < 600 ? err.statusCode : 500;
    const rawMsg = err.message ?? "Internal server error";
    const safeMessage =
      status >= 500 || isSensitiveOrInternalMessage(rawMsg)
        ? "An unexpected server error occurred. Please try again."
        : rawMsg;
    const code = status === 401 ? "UNAUTHORIZED" : status >= 500 ? "INTERNAL_ERROR" : "INVALID_INPUT";

    return reply.code(status).send({
      code,
      message: safeMessage,
      error: { code, message: safeMessage },
    });
  });

  app.get<{ Reply: HealthResponse }>("/health", async () => {
    return {
      status: "ok",
      timestamp: new Date().toISOString(),
    };
  });

  app.register(async (instance) => {
    await registerAuthRoutes(instance, { db: options.db });
    await registerCommerceRoutes(instance, { db: options.db });
    await registerGroupRoutes(instance, { db: options.db });
    await registerTtsRoutes(instance);
    await registerEvalReportRoutes(instance);
    await registerMcpRoute(instance, { db: options.db });
    await registerAgentRoutes(instance, { db: options.db, mcpUrl: options.mcpUrl });
  });

  const webDistDir = resolveWebDistDir();
  if (webDistDir) {
    app.register(fastifyStatic, {
      root: webDistDir,
      prefix: "/",
      wildcard: false,
    });
    app.setNotFoundHandler(async (req, reply) => {
      if (req.method === "GET" && !isApiPath(req.url)) {
        return reply.sendFile("index.html");
      }
      return reply.code(404).send({
        code: "NOT_FOUND",
        message: `Route ${req.method} ${req.url} not found`,
        error: {
          code: "NOT_FOUND",
          message: `Route ${req.method} ${req.url} not found`,
        },
      });
    });
  } else {
    app.setNotFoundHandler(async (req, reply) => {
      return reply.code(404).send({
        code: "NOT_FOUND",
        message: `Route ${req.method} ${req.url} not found`,
        error: {
          code: "NOT_FOUND",
          message: `Route ${req.method} ${req.url} not found`,
        },
      });
    });
  }

  return app;
}
