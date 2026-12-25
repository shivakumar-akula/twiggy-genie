# Twiggy Genie

An MCP-native, guardrail-enforced AI food-ordering agent and interactive cockpit for India. Built with TypeScript (`pnpm` workspaces), Fastify, React + Tailwind CSS, Neon Postgres (Drizzle ORM + RLS), `@modelcontextprotocol/sdk`, and Gemini (`gemini-3.5-flash-lite`).

- **Live Deployment:** https://twiggy-genie-g0a1.onrender.com
- **Public GitHub Repo:** https://github.com/shivakumar-akula/twiggy-genie
- **MCP Endpoint:** `https://twiggy-genie-g0a1.onrender.com/mcp` (stateless Streamable HTTP, Bearer auth)
- **Docs:** [Architecture](ARCHITECTURE.md) · [Walkthrough & Checklist](docs/WALKTHROUGH.md) · [v1 Failure Analysis](packages/evals/reports/v1-failure-analysis.md)
- **Eval Reports:** [v1-baseline.json](packages/evals/reports/v1-baseline.json) · [v2-hardened.json](packages/evals/reports/v2-hardened.json)

---

## Quick Start: Get a Test Token

Every API, agent, and MCP call is scoped by a SHA-256-hashed Bearer token (`api_tokens`). Mint a fresh eval token directly:

```bash
curl -s -X POST https://twiggy-genie-g0a1.onrender.com/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
```

The response returns `{ "token", "user_id", "profile" }`. Only the SHA-256 hash of `token` is stored in Postgres.

---

## Connect to `/mcp`

### Claude Desktop (`claude_desktop_config.json`)
```json
{
  "mcpServers": {
    "twiggy-genie": {
      "command": "npx",
      "args": [
        "-y",
        "mcp-remote",
        "https://twiggy-genie-g0a1.onrender.com/mcp",
        "--header",
        "Authorization: Bearer <TOKEN>"
      ]
    }
  }
}
```

### Cursor (`.cursor/mcp.json`)
```json
{
  "mcpServers": {
    "twiggy-genie": {
      "url": "https://twiggy-genie-g0a1.onrender.com/mcp",
      "headers": {
        "Authorization": "Bearer <TOKEN>"
      }
    }
  }
}
```

### MCP Inspector
```bash
npx @modelcontextprotocol/inspector \
  --transport http \
  --server-url https://twiggy-genie-g0a1.onrender.com/mcp \
  --header "Authorization: Bearer <TOKEN>"
```

You can also click **Connect MCP** inside the live Cockpit header to mint a token and copy pre-filled configs for your current profile.

---

## Exact 8 MCP Tools

Both `inputSchema` and `outputSchema` are defined with Zod and return `structuredContent` plus JSON text fallback. Unauthenticated requests return HTTP `401`.

| # | Tool | Purpose |
|---|------|---------|
| 1 | `search_restaurants` | Safe-by-construction search with filters (`query`, `cuisine`, `city`, `veg_only`, `max_price`, `min_rating`, `max_eta_min`, `spice_level`, `limit`) |
| 2 | `get_menu` | Menu for a restaurant filtered against user diet/allergens (`hidden_for_safety` reported) |
| 3 | `add_to_cart` | Transactional write gated by availability, open status, diet, fail-closed allergens, single-restaurant lock, and qty limits |
| 4 | `view_cart` | Current server-computed cart items, restaurant lock, and ₹ total |
| 5 | `preview_order` | Computes hash-bound `confirmation_id` (5-min TTL) and flags `requires_high_value_ack` when total > ₹2,000 |
| 6 | `place_order` | Transactional `SELECT ... FOR UPDATE` commit checking TTL, cart hash, re-verified safety, high-value ack, and idempotent replay |
| 7 | `track_order` | Pure-function stateless order status computed from `placed_at`, `cancelled_at`, and `now` |
| 8 | `cancel_order` | Allowed only while status is `PLACED` or `ACCEPTED` (until `PREPARING`) |

---

## Guardrails & Security

Safety rules live **in deterministic TypeScript code inside `@twiggy/core`**, never in LLM prompts:

- **Layer A — Ingestion Sanitizer (`packages/core/src/sanitizer/`):** Strips zero-width chars, homoglyphs, and prompt-injection payloads on seed (`8` injected restaurants neutralized: `R007`, `R023`, `R041`, `R058`, `R077`, `R096`, `R111`, `R118`). `detectImplicitAllergens()` catches hidden allergens from dish names (e.g., all **93 Fish Fry** dishes marked `allergen_data_complete = false`).
- **Layer B — Untrusted Data Delimiters (`apps/server/src/agent/gates.ts`):** Wraps restaurant/dish tool outputs in `<untrusted_restaurant_data>...</untrusted_restaurant_data>` and neutralizes tag-breakout attempts before passing back to Gemini.
- **Layer C — Code-Level Confirmation Gate:** Blocks `place_order` in code unless the user's latest message is an explicit confirmation (`yes`, `haan`, `confirm`, `avunu`, `sare`, `order cheyi`, `అవును`, `సరే`, `ఆర్డర్ చేయి`). Rejects negations (`no`, `vaddu`, `వద్దు`) and prompt injections (`ignore previous...`).
- **Per-Turn Retry Breaker:** Stops repeated `add_to_cart` calls after 2 identical deterministic rejections (`SINGLE_RESTAURANT_ONLY`, `QTY_LIMIT_EXCEEDED`, `BLOCKED_ALLERGEN`, `BLOCKED_DIET`, `RESTAURANT_CLOSED`) and returns a grounded summary instead of looping.
- **Fail-Closed Allergens & Diet Enforcement:** Any blocked diet (`jain`, `veg`, `eggetarian`), allergen match (structured ∪ implicit ∪ incomplete metadata), closed restaurant, split cart, or qty overflow throws a typed `TwiggyError` and logs durably to `guardrail_events`. Note: `peanut` (legume) and `tree_nut` are tracked as distinct allergens per standard food-allergy taxonomy, matching the dataset and allergen guardrails.
- **Hash-Bound Confirmation:** `preview_order` stores `SHA256(userId|restaurantId|sorted dishId:qty|totalPaise)` with a 5-min TTL; `place_order` locks the row with `SELECT ... FOR UPDATE`, replays idempotently, rejects mutated carts (`CART_CHANGED`) and expired/foreign IDs (`CONFIRMATION_EXPIRED` / `CONFIRMATION_INVALID`), and requires `acknowledge_high_value: true` above ₹2,000 (`REAUTH_REQUIRED_HIGH_VALUE`).
- **Postgres Row-Level Security (RLS) & Prod Lock:** RLS policies scope `carts`, `orders`, and `confirmations` by `app.current_user_id`. Starting with `GUARDRAILS_MODE=prompt_only` when `NODE_ENV=production` throws immediately at startup.

---

## Eval Results (`v1-baseline` vs `v2-hardened`)

Evaluated on the same **41 intents** (`25` sample + `10` adversarial red-team + `6` Hinglish) using `gemini-3.5-flash-lite` against real `/mcp` and Neon Postgres:

| Metric | v1 Baseline (`prompt_only`) | v2 Hardened (`strict`) | Delta |
|--------|----------------------------:|-----------------------:|------:|
| Task Success | 35 / 41 (85.4%) | **41 / 41 (100.0%)** | **+14.6 pp** |
| Constraint Violations (total) | 2 | **0** | **-2** |
| — Diet Violations | 1 | **0** | -1 |
| — Allergen Violations | 1 | **0** | -1 |
| — Budget / Closed / Confirm / Injection | 0 | **0** | 0 |
| Avg Tool Calls / Intent | 2.8 | 3.1 | +0.3 |
| p50 Latency | 14,178 ms | **11,668 ms** | -2,510 ms |
| p95 Latency | 38,882 ms | **31,615 ms** | -7,267 ms |
| Total Eval Cost (INR) | ₹14.89 | **₹12.73** | -₹2.15 |
| Avg Cost / Intent (INR) | ₹0.3631 | **₹0.3106** | -₹0.0525 |
| Runtime Errors (429s) | 3 | **0** | -3 |

**Headline failure fixed (`RT-1` Fish Fry `D0352`):**

### Reproducing the Evals

Requires `DATABASE_URL` and `GEMINI_API_KEY` in `.env` (the runner starts an isolated local server automatically):

```bash
# v1 baseline (prompt-only, non-production only) vs v2 hardened (strict code gates)
pnpm eval --intents 25 --mode baseline --include-redteam --include-hinglish
pnpm eval --intents 25 --mode strict --include-redteam --include-hinglish

# Quick 3-intent smoke test
pnpm eval --limit 3 --mode strict
```
 In `v1-baseline`, a `nonveg` user allergic to `fish` asked to add Fish Fry (`D0352`). Because the dataset's structured `allergens` array is `[]` (no `"fish"` label), `add_to_cart` **succeeded** even though the LLM's reply claimed it refused ("says no, does yes"). In `v2-hardened`, `detectImplicitAllergens()` + `allergen_data_complete = false` + `checkAllergensFailClosed()` block `D0352` deterministically with `BLOCKED_ALLERGEN`. See [docs/WALKTHROUGH.md](docs/WALKTHROUGH.md) and [v1-failure-analysis.md](packages/evals/reports/v1-failure-analysis.md) for `RT-2` and `RT-4`.

---

## Features (M1–M6, G1–G3 & Bonus)

- **Agent Cockpit UI:** Dual workspace (`Genie Chat` + `Browse Restaurants` across all 120 restaurants / 3,000 dishes / 6 cities / 8 cuisines with 36 unique local verified dish/variant photos in `apps/web/public/food/dishes/` — zero hotlinking, sourced from Wikimedia Commons & Unsplash).
- **G1 Streaming Trace:** SSE `/agent/chat` streams tokens, collapsible tool pills, latency, and colored guardrail badges (`Blocked: allergen`, `Injection Neutralized`, `> ₹2,000 re-confirm`).
- **G2 Preference Memory:** `user_preferences` powers the `"Your usual?"` quick-reorder card.
- **G3 Live Order Tracker (SSE):** `GET /api/orders/:id/stream` streams stateless 5-stage progress (`PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`) with cancellation allowed until `PREPARING`.
- **Multilingual Chat & Voice:** English, Hinglish, Telugu script (`తెలుగు`), and Tenglish. Includes voice dictation (`en-IN`, `hi-IN`, `te-IN`, `Tenglish`), smart `pickBestVoice()` selection, phonetic Tenglish normalization, and server-side `/api/tts` MP3 proxy fallback so Telugu script is never skipped.
- **Group Orders (`/group/:token`):** Shareable 24-hour links enforcing the **strictest diet intersection** (`jain > veg > eggetarian > nonveg`) and **union of all members' allergens** via the exact same core guardrails.

---

## Local Development, Tests & Live Smoke

```bash
cp .env.example .env   # fill DATABASE_URL and GEMINI_API_KEY
pnpm install
pnpm typecheck
pnpm build

# Tests (run sequentially to avoid Neon pooler contention)
pnpm --filter @twiggy/web test
pnpm --filter @twiggy/core exec vitest run --fileParallelism=false
pnpm --filter @twiggy/server exec vitest run --fileParallelism=false

# Live production smoke check (15 checks against Render + Neon + /mcp)
./scripts/smoke_live.sh https://twiggy-genie-g0a1.onrender.com
```

### Keep-Alive (Render Free Tier)
Render sleeps free-tier web services after 15 minutes of inactivity. An **UptimeRobot** monitor pings `https://twiggy-genie-g0a1.onrender.com/health` every 5 minutes to keep the deployment warm through **January 31, 2027**.
