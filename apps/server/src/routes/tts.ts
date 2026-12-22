import type { FastifyInstance } from "fastify";

const ALLOWED_LANGS = new Set(["te", "hi", "en"]);
const MAX_TEXT_CHARS = 200;
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX = 40;

const ipBuckets = new Map<string, { count: number; resetAt: number }>();

function checkRateLimit(ip: string): boolean {
  const now = Date.now();
  const bucket = ipBuckets.get(ip);
  if (!bucket || now >= bucket.resetAt) {
    ipBuckets.set(ip, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
    return true;
  }
  if (bucket.count >= RATE_LIMIT_MAX) {
    return false;
  }
  bucket.count += 1;
  return true;
}

export async function registerTtsRoutes(app: FastifyInstance): Promise<void> {
  app.get("/api/tts", async (req, reply) => {
    const ip = req.ip || "unknown";
    if (!checkRateLimit(ip)) {
      return reply.code(429).send({
        code: "RATE_LIMITED",
        message: "Too many TTS requests. Please wait a moment and try again.",
      });
    }

    const q = (req.query ?? {}) as Record<string, unknown>;
    const rawLang = typeof q.lang === "string" ? q.lang.trim().toLowerCase() : "en";
    const lang = rawLang.startsWith("te")
      ? "te"
      : rawLang.startsWith("hi")
        ? "hi"
        : ALLOWED_LANGS.has(rawLang)
          ? rawLang
          : null;

    if (!lang) {
      return reply.code(400).send({
        code: "INVALID_INPUT",
        message: "Unsupported language. Use lang=te, hi, or en.",
      });
    }

    const text = typeof q.text === "string" ? q.text.trim() : "";
    if (!text) {
      return reply.code(400).send({
        code: "INVALID_INPUT",
        message: "Query parameter 'text' is required.",
      });
    }
    if (text.length > MAX_TEXT_CHARS) {
      return reply.code(400).send({
        code: "INVALID_INPUT",
        message: `Text chunk exceeds ${MAX_TEXT_CHARS} characters.`,
      });
    }

    const upstreamUrl =
      `https://translate.googleapis.com/translate_tts?ie=UTF-8&client=tw-ob&tl=${encodeURIComponent(lang)}&q=${encodeURIComponent(text)}`;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10_000);
    try {
      const res = await fetch(upstreamUrl, {
        signal: controller.signal,
        headers: {
          "User-Agent": "Mozilla/5.0 (compatible; TwiggyGenie/1.0)",
        },
      });
      if (!res.ok) {
        return reply.code(502).send({
          code: "TTS_UNAVAILABLE",
          message: "Speech service temporarily unavailable.",
        });
      }
      const arrayBuf = await res.arrayBuffer();
      const buffer = Buffer.from(arrayBuf);
      return reply
        .header("Content-Type", "audio/mpeg")
        .header("Cache-Control", "public, max-age=86400")
        .header("Content-Length", String(buffer.length))
        .send(buffer);
    } catch {
      return reply.code(502).send({
        code: "TTS_UNAVAILABLE",
        message: "Speech service timed out or could not be reached.",
      });
    } finally {
      clearTimeout(timer);
    }
  });
}
