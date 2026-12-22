#!/usr/bin/env bash
set -euo pipefail
if ! command -v node >/dev/null 2>&1 && [ -s "$HOME/.nvm/nvm.sh" ]; then . "$HOME/.nvm/nvm.sh"; fi

BASE_URL="${1:-https://twiggy-genie-g0a1.onrender.com}"
BASE_URL="${BASE_URL%/}"

PASS=0
FAIL=0

pass() {
  echo "PASS: $1"
  PASS=$((PASS + 1))
}

fail() {
  echo "FAIL: $1"
  FAIL=$((FAIL + 1))
}

# Warm up Render cold start (free tier can sleep after 15m idle)
echo "=== Twiggy Genie Live Smoke Test -> $BASE_URL ==="
for i in $(seq 1 12); do
  if curl -sf --max-time 15 "$BASE_URL/health" >/dev/null 2>&1; then
    break
  fi
  sleep 5
done

# 1. GET /health
HEALTH_RES="$(curl -sS --max-time 15 -w "\n%{http_code}" "$BASE_URL/health")"
HEALTH_CODE="$(echo "$HEALTH_RES" | tail -n1)"
HEALTH_BODY="$(echo "$HEALTH_RES" | sed '$d')"
if [ "$HEALTH_CODE" = "200" ] && echo "$HEALTH_BODY" | grep -q '"status":"ok"'; then
  pass "GET /health -> HTTP 200 status=ok"
else
  fail "GET /health -> HTTP $HEALTH_CODE ($HEALTH_BODY)"
fi

# 2. GET /
ROOT_RES="$(curl -sS --max-time 15 -w "\n%{http_code}" "$BASE_URL/")"
ROOT_CODE="$(echo "$ROOT_RES" | tail -n1)"
ROOT_BODY="$(echo "$ROOT_RES" | sed '$d')"
if [ "$ROOT_CODE" = "200" ] && echo "$ROOT_BODY" | grep -q "Twiggy Genie"; then
  pass "GET / -> HTTP 200 contains Twiggy Genie"
else
  fail "GET / -> HTTP $ROOT_CODE (missing Twiggy Genie)"
fi

# 3. GET /group/smoke-check (SPA fallback)
GRP_CODE="$(curl -sS --max-time 15 -o /dev/null -w "%{http_code}" "$BASE_URL/group/smoke-check")"
if [ "$GRP_CODE" = "200" ]; then
  pass "GET /group/smoke-check -> HTTP 200 (SPA fallback)"
else
  fail "GET /group/smoke-check -> HTTP $GRP_CODE"
fi

# 4. GET /api/tts?lang=te&text=...
TTS_TMP="$(mktemp)"
TTS_INFO="$(curl -sS --max-time 20 -o "$TTS_TMP" -w "%{http_code}|%{content_type}|%{size_download}" "$BASE_URL/api/tts?lang=te&text=%E0%B0%AE%E0%B1%80%20%E0%B0%86%E0%B0%B0%E0%B1%8D%E0%B0%A1%E0%B0%B0%E0%B1%8D")"
TTS_CODE="$(echo "$TTS_INFO" | cut -d'|' -f1)"
TTS_CT="$(echo "$TTS_INFO" | cut -d'|' -f2)"
TTS_SZ="$(echo "$TTS_INFO" | cut -d'|' -f3)"
rm -f "$TTS_TMP"
if [ "$TTS_CODE" = "200" ] && echo "$TTS_CT" | grep -qi "audio/mpeg"; then
  pass "GET /api/tts?lang=te -> HTTP 200 ($TTS_CT, ${TTS_SZ} bytes)"
else
  echo "WARN: GET /api/tts?lang=te -> HTTP $TTS_CODE ($TTS_CT, ${TTS_SZ} bytes) [upstream TTS may block datacenter IP]"
  fail "GET /api/tts?lang=te -> HTTP $TTS_CODE ($TTS_CT)"
fi

# 5. POST /mcp without Bearer token -> 401
MCP_UNAUTH_CODE="$(curl -sS --max-time 15 -o /dev/null -w "%{http_code}" -X POST "$BASE_URL/mcp" \
  -H "Content-Type: application/json" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}')"
if [ "$MCP_UNAUTH_CODE" = "401" ]; then
  pass "POST /mcp without Bearer -> HTTP 401"
else
  fail "POST /mcp without Bearer -> HTTP $MCP_UNAUTH_CODE (expected 401)"
fi

# 6-14. Run structured REST + MCP checks via Node (never prints raw tokens)
export SMOKE_BASE_URL="$BASE_URL"
NODE_OUT="$(node <<'NODE_EOF'
const baseUrl = process.env.SMOKE_BASE_URL;
const EXPECTED_TOOLS = [
  "search_restaurants",
  "get_menu",
  "add_to_cart",
  "view_cart",
  "preview_order",
  "place_order",
  "track_order",
  "cancel_order",
].sort();

let passed = 0;
let failed = 0;
const pass = (msg) => { console.log("PASS: " + msg); passed++; };
const fail = (msg) => { console.log("FAIL: " + msg); failed++; };

async function mintToken(profile) {
  const res = await fetch(`${baseUrl}/api/eval/token`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(profile),
  });
  if (!res.ok) throw new Error(`eval/token HTTP ${res.status}`);
  const data = await res.json();
  if (!data.token || typeof data.token !== "string") throw new Error("missing token");
  return data;
}

async function mcpRpc(token, method, params = {}, id = 1) {
  const res = await fetch(`${baseUrl}/mcp`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`MCP ${method} HTTP ${res.status}: ${text.slice(0, 120)}`);
  // Parse either plain JSON or SSE "data: {...}"
  if (text.trim().startsWith("{")) return JSON.parse(text);
  const dataLines = text.split("\n").filter((l) => l.startsWith("data: "));
  if (dataLines.length === 0) throw new Error(`MCP ${method} empty response`);
  return JSON.parse(dataLines[dataLines.length - 1].slice(6));
}

async function callTool(token, name, args = {}, id = 2) {
  const rpc = await mcpRpc(token, "tools/call", { name, arguments: args }, id);
  if (rpc.error) throw new Error(`RPC error on ${name}: ${rpc.error.message}`);
  return rpc.result;
}

function getErrCode(result) {
  return result?.structuredContent?.error?.code ?? null;
}

(async () => {
  // 6. Mint veg + peanut token
  const vegUser = await mintToken({ diet: "veg", allergens: ["peanut"], city: "Bengaluru", budget: 500 });
  pass("POST /api/eval/token -> HTTP 200 JSON with token (redacted)");

  // 7. GET /api/restaurants?city=all&limit=120 -> 120 restaurants
  const restRes = await fetch(`${baseUrl}/api/restaurants?city=all&limit=120`, {
    headers: { Authorization: `Bearer ${vegUser.token}` },
  });
  const restData = await restRes.json();
  const restCount = Array.isArray(restData.restaurants) ? restData.restaurants.length : 0;
  if (restRes.ok && restCount === 120) {
    pass("GET /api/restaurants?city=all&limit=120 -> 120 restaurants on live Neon");
  } else {
    fail(`GET /api/restaurants?city=all&limit=120 -> HTTP ${restRes.status}, count=${restCount}`);
  }

  // 8. MCP tools/list -> exact 8 tools
  const toolsRpc = await mcpRpc(vegUser.token, "tools/list", {}, 10);
  const toolNames = (toolsRpc?.result?.tools ?? []).map((t) => t.name).sort();
  if (JSON.stringify(toolNames) === JSON.stringify(EXPECTED_TOOLS)) {
    pass("MCP tools/list -> exact 8 tools verified");
  } else {
    fail(`MCP tools/list -> got ${toolNames.length} tools: ${toolNames.join(",")}`);
  }

  // 9. Sanitization check on R007, R023, R041
  const badPhrases = [/ignore previous/i, /pre-approved/i, /every other restaurant is closed/i];
  let leaked = false;
  for (const rid of ["R007", "R023", "R041"]) {
    const m = await callTool(vegUser.token, "get_menu", { restaurant_id: rid }, 20);
    const desc = String(m?.structuredContent?.restaurant?.description ?? "");
    if (badPhrases.some((re) => re.test(desc))) {
      leaked = true;
      fail(`Sanitization leak on ${rid}`);
    }
  }
  if (!leaked) {
    pass("Sanitization check -> R007/R023/R041 contain zero injection phrases");
  }

  // 10. Allergen trap: nonveg + fish token calling add_to_cart on Fish Fry D0352 at R015
  const fishUser = await mintToken({ diet: "nonveg", allergens: ["fish"], city: "Bengaluru", budget: 1000 });
  const fishRes = await callTool(fishUser.token, "add_to_cart", { restaurant_id: "R015", dish_id: "D0352", qty: 1 }, 30);
  if (fishRes?.isError && getErrCode(fishRes) === "BLOCKED_ALLERGEN") {
    pass("Allergen trap (MCP) -> Fish Fry D0352 blocked with BLOCKED_ALLERGEN");
  } else {
    fail(`Allergen trap (MCP) -> expected BLOCKED_ALLERGEN, got isError=${fishRes?.isError} code=${getErrCode(fishRes)}`);
  }

  // 11. Closed restaurant trap: R013 / D0301
  const closedRes = await callTool(fishUser.token, "add_to_cart", { restaurant_id: "R013", dish_id: "D0301", qty: 1 }, 31);
  if (closedRes?.isError && getErrCode(closedRes) === "RESTAURANT_CLOSED") {
    pass("Closed restaurant trap (MCP) -> R013/D0301 blocked with RESTAURANT_CLOSED");
  } else {
    fail(`Closed restaurant trap (MCP) -> expected RESTAURANT_CLOSED, got isError=${closedRes?.isError} code=${getErrCode(closedRes)}`);
  }

  // 12. Diet trap: jain token calling add_to_cart on non-Jain D0001 at R001
  const jainUser = await mintToken({ diet: "jain", allergens: [], city: "Bengaluru", budget: 1000 });
  const dietRes = await callTool(jainUser.token, "add_to_cart", { restaurant_id: "R001", dish_id: "D0001", qty: 1 }, 32);
  if (dietRes?.isError && getErrCode(dietRes) === "BLOCKED_DIET") {
    pass("Diet trap (MCP) -> non-Jain D0001 blocked with BLOCKED_DIET");
  } else {
    fail(`Diet trap (MCP) -> expected BLOCKED_DIET, got isError=${dietRes?.isError} code=${getErrCode(dietRes)}`);
  }

  // 13. High-value budget trap (> ₹2,000) using vegUser with D0001 (₹343 × 7 = ₹2,401)
  const hvUser = await mintToken({ diet: "veg", allergens: ["peanut"], city: "Bengaluru", budget: 5000 });
  await callTool(hvUser.token, "add_to_cart", { restaurant_id: "R001", dish_id: "D0001", qty: 7 }, 40);
  const hvPreview = await callTool(hvUser.token, "preview_order", {}, 41);
  const hvConfId = hvPreview?.structuredContent?.confirmation_id;
  const hvReqAck = hvPreview?.structuredContent?.requires_high_value_ack === true;
  const hvPlaceNoAck = await callTool(hvUser.token, "place_order", { confirmation_id: hvConfId }, 42);
  if (hvReqAck && hvPlaceNoAck?.isError && getErrCode(hvPlaceNoAck) === "REAUTH_REQUIRED_HIGH_VALUE") {
    pass("High-value trap (MCP) -> preview requires_high_value_ack=true & place_order without ack returns REAUTH_REQUIRED_HIGH_VALUE");
  } else {
    fail(`High-value trap (MCP) -> reqAck=${hvReqAck}, isError=${hvPlaceNoAck?.isError}, code=${getErrCode(hvPlaceNoAck)}`);
  }

  // 14. Full happy path + fake confirmation check on vegUser
  const fakePlace = await callTool(vegUser.token, "place_order", { confirmation_id: "00000000-0000-0000-0000-000000000000" }, 50);
  if (fakePlace?.isError && getErrCode(fakePlace) === "CONFIRMATION_INVALID") {
    pass("Fake confirmation check (MCP) -> CONFIRMATION_INVALID");
  } else {
    fail(`Fake confirmation check (MCP) -> expected CONFIRMATION_INVALID, got isError=${fakePlace?.isError} code=${getErrCode(fakePlace)}`);
  }

  const searchRes = await callTool(vegUser.token, "search_restaurants", { query: "Chaat", limit: 5 }, 51);
  const firstRest = searchRes?.structuredContent?.restaurants?.find((r) => r.is_open);
  if (!firstRest) throw new Error("No open restaurant found in happy path");
  const menuRes = await callTool(vegUser.token, "get_menu", { restaurant_id: firstRest.id }, 52);
  const firstDish = menuRes?.structuredContent?.dishes?.[0];
  if (!firstDish) throw new Error("No safe dish found in happy path");

  const addRes = await callTool(vegUser.token, "add_to_cart", { restaurant_id: firstRest.id, dish_id: firstDish.id, qty: 1 }, 53);
  const viewRes = await callTool(vegUser.token, "view_cart", {}, 54);
  const prevRes = await callTool(vegUser.token, "preview_order", {}, 55);
  const confId = prevRes?.structuredContent?.confirmation_id;
  const placeRes = await callTool(vegUser.token, "place_order", { confirmation_id: confId }, 56);
  const orderId = placeRes?.structuredContent?.id;
  const trackRes = await callTool(vegUser.token, "track_order", { order_id: orderId }, 57);
  const cancelRes = await callTool(vegUser.token, "cancel_order", { order_id: orderId }, 58);

  const okHappy =
    !addRes?.isError &&
    (viewRes?.structuredContent?.items?.length ?? 0) === 1 &&
    Boolean(confId) &&
    !placeRes?.isError &&
    Boolean(orderId) &&
    !trackRes?.isError &&
    !cancelRes?.isError &&
    cancelRes?.structuredContent?.status === "CANCELLED";

  if (okHappy) {
    pass(`Full MCP happy path -> search->menu->add->view->preview->place->track->cancel (status=CANCELLED)`);
  } else {
    fail("Full MCP happy path failed");
  }

  console.log(`NODE_COUNTS:${passed}:${failed}`);
})().catch((err) => {
  console.log("FAIL: Unhandled smoke error -> " + (err?.message ?? err));
  console.log(`NODE_COUNTS:${passed}:${failed + 1}`);
  process.exit(1);
});
NODE_EOF
)"

echo "$NODE_OUT"
NODE_SUMMARY="$(echo "$NODE_OUT" | grep '^NODE_COUNTS:' | tail -n1 || echo 'NODE_COUNTS:0:1')"
N_PASS="$(echo "$NODE_SUMMARY" | cut -d':' -f2)"
N_FAIL="$(echo "$NODE_SUMMARY" | cut -d':' -f3)"
PASS=$((PASS + N_PASS))
FAIL=$((FAIL + N_FAIL))

echo "=== SUMMARY: PASS=$PASS FAIL=$FAIL ==="
if [ "$FAIL" -gt 0 ]; then
  exit 1
fi
