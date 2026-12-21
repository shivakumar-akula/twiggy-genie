import fs from "node:fs";
import path from "node:path";
import fastifyStatic from "@fastify/static";
import Fastify from "fastify";
import { resolveGuardrailsMode, TwiggyError, type DbClient } from "@twiggy/core";
import { ZodError, type HealthResponse } from "@twiggy/shared";
import { registerMcpRoute } from "./mcp/route.js";
import { registerAgentRoutes } from "./routes/agent.js";
import { registerAuthRoutes } from "./routes/auth.js";
import { registerCommerceRoutes } from "./routes/commerce.js";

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

export function buildServer(options: BuildServerOptions = {}) {
  resolveGuardrailsMode();

  const app = Fastify({ logger: false });

  app.setErrorHandler((error, _req, reply) => {
    if (error instanceof TwiggyError) {
      return reply.code(error.statusCode).send({
        code: error.code,
        message: error.message,
        ...(error.details ? { details: error.details } : {}),
      });
    }
    if (error instanceof ZodError) {
      return reply.code(400).send({
        code: "INVALID_INPUT",
        message: "Request validation failed",
        details: { issues: error.issues },
      });
    }
    const err = error as { statusCode?: number; message?: string };
    const status =
      err.statusCode && err.statusCode >= 400 && err.statusCode < 600 ? err.statusCode : 500;
    return reply.code(status).send({
      code: status === 401 ? "UNAUTHORIZED" : "INVALID_INPUT",
      message: err.message ?? "Internal server error",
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
      });
    });
  } else {
    app.setNotFoundHandler(async (req, reply) => {
      return reply.code(404).send({
        code: "NOT_FOUND",
        message: `Route ${req.method} ${req.url} not found`,
      });
    });
  }

  return app;
}
