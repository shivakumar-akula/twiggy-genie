# Twiggy Genie — Walkthrough & 90-Second Demo

Canonical judge walkthrough checklist, real `RT-1` eval failure + fix story, and automated test counts: **[docs/WALKTHROUGH.md](docs/WALKTHROUGH.md)**.

## Quick 90-Second Demo Flow
1. **Auth & Profile:** Open the live app → **1-Click Demo Account** (or Sign Up / Log In) → review Preferences pill & **Guardrails active** shield.
2. **Guardrail Traps:** In **Chat**, click **Allergen trap** (live `add_to_cart` chip → rose `✕ Blocked` + shield flash + toast) and **Injection test** (`R041`/`R023` sanitized).
3. **Multilingual + Hash-Bound Preview:** Click **Hinglish spicy veg** or **Tenglish spicy veg** → **Cart** → **Preview Order** (SVG 5-minute countdown ring + `Safety Verified ✓`).
4. **Live SSE Tracking:** Confirm order → emerald checkmark → **Orders** tracks live without in-memory timers.
5. **Proof (`Trace` & `/evals`):** Open **Trace** (persisted `MCP` + `REST` calls) and **Evals** (or direct `/evals`: `v1-baseline` 85.4% / 2 violations → `v2-hardened` 100.0% / 0 violations, real `RT-1` Fish Fry fix).
