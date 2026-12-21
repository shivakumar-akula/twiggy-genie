import fs from "node:fs";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { buildServer } from "./app.js";

const webIndex = path.resolve(import.meta.dirname, "../../web/dist/index.html");
const hasWebDist = fs.existsSync(webIndex);

describe("SPA static serving", () => {
  const app = buildServer();

  afterAll(async () => {
    await app.close();
  });

  it("never intercepts unknown /api/* routes with HTML", async () => {
    const res = await app.inject({ method: "GET", url: "/api/does-not-exist" });
    expect(res.statusCode).toBe(404);
    expect(res.json().code).toBe("NOT_FOUND");
  });

  it.skipIf(!hasWebDist)("serves apps/web/dist/index.html at GET /", async () => {
    const res = await app.inject({ method: "GET", url: "/" });
    expect(res.statusCode).toBe(200);
    expect(res.body).toContain("Twiggy Genie");
  });
});
