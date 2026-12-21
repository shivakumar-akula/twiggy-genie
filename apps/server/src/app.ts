import Fastify from "fastify";
import type { HealthResponse } from "@twiggy/shared";

export function buildServer() {
  const app = Fastify({ logger: false });

  app.get<{ Reply: HealthResponse }>("/health", async () => {
    return {
      status: "ok",
      timestamp: new Date().toISOString(),
    };
  });

  return app;
}
