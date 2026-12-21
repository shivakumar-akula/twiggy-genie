import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import pg from "pg";
import * as schema from "./schema.js";

const { Pool } = pg;

export type DbClient = NodePgDatabase<typeof schema>;

let poolInstance: pg.Pool | null = null;
let dbInstance: DbClient | null = null;

export function createDb(connectionString: string): { pool: pg.Pool; db: DbClient } {
  const pool = new Pool({ connectionString });
  const db = drizzle(pool, { schema });
  return { pool, db };
}

export function getPool(): pg.Pool {
  if (!poolInstance) {
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString) {
      throw new Error("DATABASE_URL is not set");
    }
    poolInstance = new Pool({ connectionString });
  }
  return poolInstance;
}

export function getDb(): DbClient {
  if (!dbInstance) {
    dbInstance = drizzle(getPool(), { schema });
  }
  return dbInstance;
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
