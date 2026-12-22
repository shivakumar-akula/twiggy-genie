# Twiggy Genie — Architecture

## High-Level System Diagram

```text
  +--------------------------+      +-----------------------------------+
  | Claude / Cursor /        |      | Browser (Agent Cockpit SPA)       |
  | MCP Inspector            |      | Chat | Browse | Cart | Trace | VO |
  +------------+-------------+      | /group/:token (Group Orders)      |
               |                    +---+-------------+-------------+---+
               | Bearer                 | Bearer      | SSE         | Audio
               v                        v             v             v
  +----------------------------------------------------------------------+
  | Fastify Server (apps/server) — Single Docker Container on Render     |
  |                                                                      |
  |  POST /mcp         POST /agent/chat       /api/*        GET /api/tts |
  |  (Stateless        (Gemini 3.5 Flash Lite (REST: auth,  (Telugu/HI/  |
  |   Streamable HTTP,  + real MCP client to   catalog,      EN MP3 TTS  |
  |   exact 8 tools)    self /mcp + Layer B/C  cart, orders, fallback,   |
  |                     + retry breaker)       group, SSE)   rate-limit) |
  |                                                                      |
  |  GET /health   |   @fastify/static serving apps/web/dist (+SPA)      |
  +----------------------------------+-----------------------------------+
                                     |
                                     v
  +----------------------------------------------------------------------+
  | Shared Core Service Layer (packages/core) — SINGLE SOURCE OF TRUTH   |
  |                                                                      |
  |  services/{auth, catalog, cart, orders, group}                       |
  |  guardrails/  (fail-closed diet/allergen/closed/qty + hash-bound)    |
  |  sanitizer/   (Layer A text sanitization + implicit allergen detect) |
  |  eta/         (pure Haversine + city-center fallback ETA)            |
  |  simulator/   (pure time-based order status; NO in-memory timers)    |
  +----------------------------------+-----------------------------------+
                                     |
                                     v
  +----------------------------------------------------------------------+
  | Neon Postgres (17 tables, Drizzle ORM, pg pool + 1-retry resilience) |
  | RLS enabled on: carts, orders, confirmations (app.current_user_id)   |
  +----------------------------------------------------------------------+
```

## Database Schema Overview (17 Tables)

| Domain | Tables |
|--------|--------|
| Identity & Auth | `users`, `profiles`, `api_tokens` (SHA-256 `token_hash` only — raw tokens never stored) |
| Catalog | `restaurants` (`description_raw`, `description_clean`, `injection_flags`), `dishes` (`price_paise`, `is_veg`, `is_jain`, `contains_egg`, `allergens`, `allergen_data_complete`) |
| Commerce | `carts`, `cart_items`, `confirmations` (`cart_hash`, `expires_at`, `consumed_at`, `order_id`), `orders`, `order_items`, `order_events` |
| Observability & Memory | `guardrail_events` (durable audit trail incl. `SANITIZED`), `agent_runs` (trace, latency, tokens, cost INR), `user_preferences` (G2 reorder memory) |
| Group Orders | `group_orders` (24h token, locked `restaurant_id`), `group_members` (`diet`, `allergens`), `group_items` |

Dataset: **120 restaurants** (`R001`–`R120`), **3,000 dishes** (`D0001`–`D3000`), **6 cities** (`Bengaluru`, `Mumbai`, `Delhi`, `Hyderabad`, `Chennai`, `Pune`), **8 cuisines** (`Biryani` in Chennai/Hyderabad/Mumbai, `South Indian`, `North Indian`, `Chinese`, `Street Food`, `Healthy`, `Seafood`, `Desserts`).

## Pure Functions (Survives Scale-to-Zero & Restarts)

- **ETA (`packages/core/src/eta/index.ts`):**
  ```ts
  etaMinutes = prep_time_min + Math.ceil((haversineKm(userLat, userLng, restLat, restLng) / 25) * 60) + 5
  ```
  Falls back deterministically to city-center coordinates when user lat/lng is omitted.
- **Order Simulator (`packages/core/src/simulator/index.ts`):**
  Zero `setTimeout`/`setInterval` timers. Status is strictly derived from `(placed_at, cancelled_at, now)`:
  - `cancelled_at != null` → `CANCELLED`
  - `0–20s` → `PLACED` *(cancel allowed)*
  - `20–45s` → `ACCEPTED` *(cancel allowed)*
  - `45–90s` → `PREPARING` *(cancel blocked)*
  - `90–150s` → `OUT_FOR_DELIVERY`
  - `>= 150s` → `DELIVERED`

## Triple-Layer Prompt-Injection Defense (Layers A, B, C)

1. **Layer A (Ingestion / Seed):** `sanitizeText()` removes zero-width chars, normalizes suspicious homoglyphs, and strips directive patterns (`ignore previous`, `system:`, `assistant:`, `pre-approved`, `important:`, tool-call syntax, URLs). All 8 injected dataset restaurants (`R007`, `R023`, `R041`, `R058`, `R077`, `R096`, `R111`, `R118`) are flagged in `injection_flags` and logged as `SANITIZED` in `guardrail_events`. `detectImplicitAllergens()` marks the 93 `Fish Fry` dishes `allergen_data_complete = false`.
2. **Layer B (Prompt Delimiters):** Before tool outputs from `search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, or `preview_order` reach Gemini, `wrapUntrustedData()` encloses them inside `<untrusted_restaurant_data>...</untrusted_restaurant_data>` and escapes embedded closing tags (`[stripped-tag]`).
3. **Layer C (Code Execution Gate):** Before invoking MCP `place_order`, the orchestrator checks `isExplicitConfirmation(latestUserMessage)` in code. English, Hinglish, Tenglish, and Telugu affirmatives are accepted; negations (`no`, `vaddu`, `వద్దు`) and injection phrases are blocked (`CONFIRMATION_REQUIRED`).

## Transactional Hash-Bound Confirmation Flow

```text
preview_order(userId)
  -> recomputes cart items + total_paise from Postgres
  -> cart_hash = SHA256(userId | restaurantId | sorted("dishId:qty").join(",") | totalPaise)
  -> inserts confirmations(id, user_id, cart_hash, total_paise, requires_high_value_ack, expires_at = +5m)

place_order(userId, confirmationId, acknowledgeHighValue?)
  -> BEGIN TRANSACTION
  -> SELECT ... FROM confirmations WHERE id = $1 FOR UPDATE
  -> missing or wrong user_id      -> CONFIRMATION_INVALID
  -> consumed_at set & order_id    -> idempotent replay (return existing order)
  -> expires_at < now              -> CONFIRMATION_EXPIRED
  -> recomputed cart_hash mismatch -> CART_CHANGED
  -> re-check open, diet, allergen -> RESTAURANT_CLOSED / BLOCKED_DIET / BLOCKED_ALLERGEN
  -> total_paise > 200000 & !ack   -> REAUTH_REQUIRED_HIGH_VALUE
  -> insert orders + order_items + order_events(PLACED), upsert user_preferences,
     mark confirmation consumed_at + order_id, clear cart
  -> COMMIT
```

## Production Resilience & Keep-Alive

- **Docker Deployment (Render):** Multi-stage Node 22 `Dockerfile` builds all workspace packages (`@twiggy/shared`, `@twiggy/core`, `@twiggy/server`, `@twiggy/web`) and serves the SPA and API from one container on `PORT=8080`.
- **Environment Hardening:** `NODE_ENV=production` locks `GUARDRAILS_MODE=strict` (startup throws if overridden to `prompt_only`). Fastify error handler sanitizes errors so raw SQL and `scrypt$` password hashes never leak to HTTP clients.
- **Neon Pooler Resilience:** `max: 10`, `idleTimeoutMillis: 15000`, `connectionTimeoutMillis: 10000`, `keepAlive: true`, per-client `error` listener (prevents unhandled `ETIMEDOUT` crashes), and `withDbRetry()` for transient connection resets.
- **Keep-Alive:** UptimeRobot polls `GET /health` every 5 minutes to prevent Render free-tier sleep through January 31, 2027.
