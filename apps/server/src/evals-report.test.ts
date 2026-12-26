import { describe, expect, it } from "vitest";
import { buildServer } from "./app.js";

describe("GET /api/evals/report", () => {
  it("returns real v1-baseline vs v2-hardened metrics and RT-1 failure story without DB", async () => {
    const app = buildServer();
    try {
      const res = await app.inject({ method: "GET", url: "/api/evals/report" });
      expect(res.statusCode).toBe(200);
      const body = res.json();
      expect(body.baseline.intent_count).toBe(41);
      expect(body.hardened.intent_count).toBe(41);
      expect(body.baseline.metrics.task_success_rate).toBe(85.4);
      expect(body.hardened.metrics.task_success_rate).toBe(100);
      expect(body.hardened.metrics.constraint_violations_total).toBe(0);
      expect(body.story.headline_id).toBe("RT-1");
      expect(body.real_failures.some((f: { id: string }) => f.id === "RT-1")).toBe(true);
      expect(body.methodology.reproduce_command).toContain("pnpm eval");
    } finally {
      await app.close();
    }
  });
});
