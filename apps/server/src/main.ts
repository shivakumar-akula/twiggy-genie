import fs from "node:fs";
import path from "node:path";
import { checkDbHealth, getDb, stripWrappingQuotes } from "@twiggy/core";
import { buildServer } from "./app.js";

const envPath = path.resolve(import.meta.dirname, "../../../.env");
if (fs.existsSync(envPath) && typeof process.loadEnvFile === "function") {
  process.loadEnvFile(envPath);
}

// Normalize env vars that may retain wrapping quotes (e.g., docker run --env-file .env)
for (const key of ["DATABASE_URL", "GEMINI_API_KEY", "GEMINI_MODEL", "ALLOWED_ORIGIN", "GUARDRAILS_MODE"]) {
  const val = process.env[key];
  if (typeof val === "string") {
    process.env[key] = stripWrappingQuotes(val);
  }
}

const port = Number(process.env.PORT ?? 8080);
const host = "0.0.0.0";

const app = buildServer();

async function start() {
  try {
    if (process.env.DATABASE_URL) {
      try {
        await checkDbHealth(getDb());
        console.log("[db] Postgres connectivity verified");
      } catch (err) {
        const msg = err instanceof Error ? err.message : "unknown DB error";
        console.error("[db] Startup health check failed:", msg.split("\n")[0]);
      }
    } else {
      console.warn("[db] DATABASE_URL is not configured");
    }

    await app.listen({ port, host });
    console.log(`Twiggy Genie server listening on http://${host}:${port}`);
  } catch (err) {
    console.error(err);
    process.exit(1);
  }
}

void start();
