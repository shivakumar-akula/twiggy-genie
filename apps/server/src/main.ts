import { buildServer } from "./app.js";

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
