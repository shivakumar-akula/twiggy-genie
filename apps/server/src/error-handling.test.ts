import { afterAll, describe, expect, it } from "vitest";
import { stripWrappingQuotes } from "@twiggy/core";
import { buildServer } from "./app.js";

describe("Error sanitization & env quote stripping", () => {
  it("strips wrapping quotes from DATABASE_URL values", () => {
    expect(stripWrappingQuotes('"postgresql://user:pass@host/db"')).toBe(
      "postgresql://user:pass@host/db",
    );
    expect(stripWrappingQuotes("'postgresql://user:pass@host/db'")).toBe(
      "postgresql://user:pass@host/db",
    );
    expect(stripWrappingQuotes("postgresql://user:pass@host/db")).toBe(
      "postgresql://user:pass@host/db",
    );
  });

  const app = buildServer();
  app.get("/api/test-sql-leak", async () => {
    throw new Error(
      'Failed query: insert into "users" ("password_hash") values ($1)\nparams: scrypt$deadbeef$secret',
    );
  });

  afterAll(async () => {
    await app.close();
  });

  it("never leaks raw SQL or scrypt password hashes to HTTP responses", async () => {
    const res = await app.inject({ method: "GET", url: "/api/test-sql-leak" });
    expect(res.statusCode).toBe(500);
    expect(res.body).not.toContain("Failed query");
    expect(res.body).not.toContain("insert into");
    expect(res.body).not.toContain("scrypt$");
    expect(res.json().error.code).toBe("INTERNAL_ERROR");
  });
});
