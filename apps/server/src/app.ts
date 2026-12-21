import Fastify from "fastify";
import { resolveGuardrailsMode, TwiggyError, type DbClient } from "@twiggy/core";
import { ZodError, type HealthResponse } from "@twiggy/shared";
import { registerAuthRoutes } from "./routes/auth.js";
import { registerCommerceRoutes } from "./routes/commerce.js";

export interface BuildServerOptions {
  db?: DbClient;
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
    const status = err.statusCode && err.statusCode >= 400 && err.statusCode < 600 ? err.statusCode : 500;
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
  });

  return app;
}
