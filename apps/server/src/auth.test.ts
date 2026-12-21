import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { apiTokens, closeDb, eq, getDb, hashToken, users } from "@twiggy/core";
import { buildServer } from "./app.js";

const envPath = path.resolve(import.meta.dirname, "../../../.env");
if (!process.env.DATABASE_URL && fs.existsSync(envPath) && typeof process.loadEnvFile === "function") {
  process.loadEnvFile(envPath);
}

const hasDb = Boolean(process.env.DATABASE_URL);

describe("Auth & profile routes", () => {
  const app = buildServer();
  const createdUserIds: string[] = [];

  beforeAll(async () => {
    await app.ready();
  });

  afterAll(async () => {
    if (hasDb && createdUserIds.length > 0) {
      const db = getDb();
      for (const id of createdUserIds) {
        await db.delete(users).where(eq(users.id, id));
      }
      await closeDb();
    }
    await app.close();
  });

  it("returns 401 when Authorization header is missing on GET /api/profile", async () => {
    const res = await app.inject({ method: "GET", url: "/api/profile" });
    expect(res.statusCode).toBe(401);
    expect(res.json().code).toBe("UNAUTHORIZED");
  });

  it("returns 401 when Authorization header is malformed on PUT /api/profile", async () => {
    const res = await app.inject({
      method: "PUT",
      url: "/api/profile",
      headers: { authorization: "Basic invalid" },
      payload: { city: "Mumbai" },
    });
    expect(res.statusCode).toBe(401);
    expect(res.json().code).toBe("UNAUTHORIZED");
  });

  it.skipIf(!hasDb)("creates eval token storing ONLY SHA-256 hash in DB, rejects invalid token, and serves profile", async () => {
    const createRes = await app.inject({
      method: "POST",
      url: "/api/eval/token",
      payload: { diet: "veg", allergens: ["Peanut"], city: "Bengaluru", budget: 450 },
    });
    expect(createRes.statusCode).toBe(201);
    const body = createRes.json() as {
      token: string;
      user_id: string;
      profile: { user_id: string; diet: string; allergens: string[]; city: string; default_budget: number };
    };
    createdUserIds.push(body.user_id);

    expect(typeof body.token).toBe("string");
    expect(body.token.length).toBeGreaterThan(20);
    expect(body.profile.diet).toBe("veg");
    expect(body.profile.allergens).toEqual(["peanut"]);
    expect(body.profile.city).toBe("Bengaluru");
    expect(body.profile.default_budget).toBe(450);

    const db = getDb();
    const tokenRows = await db.select().from(apiTokens).where(eq(apiTokens.userId, body.user_id));
    expect(tokenRows).toHaveLength(1);
    expect(tokenRows[0]!.tokenHash).not.toBe(body.token);
    expect(tokenRows[0]!.tokenHash).toBe(hashToken(body.token));
    expect(tokenRows[0]!.kind).toBe("eval");

    const badRes = await app.inject({
      method: "GET",
      url: "/api/profile",
      headers: { authorization: "Bearer not-a-real-token" },
    });
    expect(badRes.statusCode).toBe(401);

    const getRes = await app.inject({
      method: "GET",
      url: "/api/profile",
      headers: { authorization: `Bearer ${body.token}` },
    });
    expect(getRes.statusCode).toBe(200);
    expect(getRes.json().user_id).toBe(body.user_id);

    const putRes = await app.inject({
      method: "PUT",
      url: "/api/profile",
      headers: { authorization: `Bearer ${body.token}` },
      payload: { user_id: "00000000-0000-0000-0000-000000000000", city: "Pune", allergens: ["Dairy"] },
    });
    expect(putRes.statusCode).toBe(200);
    expect(putRes.json().user_id).toBe(body.user_id);
    expect(putRes.json().city).toBe("Pune");
    expect(putRes.json().allergens).toEqual(["dairy"]);
  });
});
