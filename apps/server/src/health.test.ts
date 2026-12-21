import { afterAll, describe, expect, it } from "vitest";
import { HealthResponseSchema } from "@twiggy/shared";
import { buildServer } from "./app.js";

describe("GET /health", () => {
  const app = buildServer();

  afterAll(async () => {
    await app.close();
  });

  it("returns ok status with an ISO timestamp", async () => {
    const response = await app.inject({
      method: "GET",
      url: "/health",
    });

    expect(response.statusCode).toBe(200);
    const body = HealthResponseSchema.parse(response.json());
    expect(body.status).toBe("ok");
    expect(Number.isNaN(Date.parse(body.timestamp))).toBe(false);
  });
});
