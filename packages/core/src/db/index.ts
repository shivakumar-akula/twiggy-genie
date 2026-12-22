import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import pg from "pg";
import * as schema from "./schema.js";

const { Pool } = pg;

export type DbClient = NodePgDatabase<typeof schema>;

let poolInstance: pg.Pool | null = null;
let dbInstance: DbClient | null = null;

export function stripWrappingQuotes(value: string): string {
  const trimmed = value.trim();
  if (
    trimmed.length >= 2 &&
    ((trimmed.startsWith('"') && trimmed.endsWith('"')) ||
      (trimmed.startsWith("'") && trimmed.endsWith("'")))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

export function isTransientDbError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const e = error as { code?: string; message?: string; cause?: { code?: string; message?: string } };
  const code = e.cause?.code ?? e.code ?? "";
  if (["ECONNRESET", "ETIMEDOUT", "ENOTFOUND", "EAI_AGAIN", "EPIPE", "57P01", "53300", "08P01", "08006", "08001"].includes(code)) {
    return true;
  }
  const msg = `${e.message ?? ""} ${e.cause?.message ?? ""}`.toLowerCase();
  return (
    msg.includes("connection terminated") ||
    msg.includes("server shutting down") ||
    msg.includes("etimedout") ||
    msg.includes("econnreset") ||
    msg.includes("timeout exceeded when trying to connect")
  );
}

/**
 * Lightweight 1-retry wrapper for transient Neon pooler disconnects/timeouts.
 */
export async function withDbRetry<T>(fn: () => Promise<T>, maxRetries = 1): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      if (attempt < maxRetries && isTransientDbError(err)) {
        await new Promise((r) => setTimeout(r, 250 * (attempt + 1)));
        continue;
      }
      throw err;
    }
  }
  throw lastErr;
}

function buildPool(rawConnectionString: string): pg.Pool {
  const connectionString = stripWrappingQuotes(rawConnectionString);
  const pool = new Pool({
    connectionString,
    max: 10,
    connectionTimeoutMillis: 10_000,
    idleTimeoutMillis: 15_000,
    keepAlive: true,
    keepAliveInitialDelayMillis: 5_000,
  });
  pool.on("error", (err) => {
    console.error("[db] idle client error:", err.message);
  });
  // Crucial: prevent unhandled 'error' events on active checked-out clients from crashing Node
  pool.on("connect", (client) => {
    client.on("error", (err) => {
      console.error("[db] active client error:", err.message);
    });
  });
  return pool;
}

export function createDb(connectionString: string): { pool: pg.Pool; db: DbClient } {
  const pool = buildPool(connectionString);
  const db = drizzle(pool, { schema });
  return { pool, db };
}

export function getPool(): pg.Pool {
  if (!poolInstance) {
    const raw = process.env.DATABASE_URL;
    if (!raw || !stripWrappingQuotes(raw)) {
      throw new Error("DATABASE_URL is not set");
    }
    poolInstance = buildPool(raw);
  }
  return poolInstance;
}

export function getDb(): DbClient {
  if (!dbInstance) {
    dbInstance = drizzle(getPool(), { schema });
  }
  return dbInstance;
}

export async function checkDbHealth(db: DbClient = getDb()): Promise<boolean> {
  await withDbRetry(() => db.execute(sql`SELECT 1`));
  return true;
}

export async function closeDb(): Promise<void> {
  if (poolInstance) {
    await poolInstance.end();
    poolInstance = null;
    dbInstance = null;
  }
}

export async function withUserScope<T>(
  db: DbClient,
  userId: string,
  fn: (tx: Parameters<Parameters<DbClient["transaction"]>[0]>[0]) => Promise<T>,
): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`SELECT set_config('app.current_user_id', ${userId}, true)`);
    return fn(tx);
  });
}

export * from "./schema.js";
export { and, asc, desc, eq, gt, inArray, sql } from "drizzle-orm";
