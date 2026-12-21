import fs from "node:fs";
import path from "node:path";
import { buildServer } from "./app.js";

const envPath = path.resolve(import.meta.dirname, "../../../.env");
if (fs.existsSync(envPath) && typeof process.loadEnvFile === "function") {
  process.loadEnvFile(envPath);
}

const port = Number(process.env.PORT ?? 8080);
const host = "0.0.0.0";

const app = buildServer();

async function start() {
  try {
    await app.listen({ port, host });
    console.log(`Twiggy Genie server listening on http://${host}:${port}`);
  } catch (err) {
    console.error(err);
    process.exit(1);
  }
}

void start();
