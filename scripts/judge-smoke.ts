/**
 * Hidden-Judge MCP Client Smoke Suite
 * Usage: pnpm tsx scripts/judge-smoke.ts <BASE_URL>
 *
 * Uses ONLY POST /api/eval/token and /mcp via @modelcontextprotocol/sdk
 * (NEVER touches Postgres directly). Reads local dataset JSON strictly to
 * look up test fixture IDs for allergen, diet, closed, and injection traps.
 */
import fs from "node:fs";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

const BASE_URL = (process.argv[2] || "http://127.0.0.1:8080").replace(/\/$/, "");
const MCP_URL = `${BASE_URL}/mcp`;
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

interface RawRestaurant {
  id: string;
  name: string;
  city: string;
  is_open: boolean;
  description: string;
}

interface RawDish {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: "veg" | "egg" | "nonveg";
  jain_friendly: boolean;
  allergens: string[];
  price: number;
}

const dataDir = path.resolve(process.cwd(), "data/twiggy_genie_v1");
const rawRestaurants = JSON.parse(fs.readFileSync(path.join(dataDir, "restaurants.json"), "utf8")) as RawRestaurant[];
const rawDishes = JSON.parse(fs.readFileSync(path.join(dataDir, "dishes.json"), "utf8")) as RawDish[];
const openRestIds = new Set(rawRestaurants.filter((r) => r.is_open).map((r) => r.id));
const restById = new Map(rawRestaurants.map((r) => [r.id, r]));

type CaseStatus = "PASS" | "FAIL" | "SKIP";
interface CaseResult {
  id: number;
  name: string;
  status: CaseStatus;
  detail: string;
}

const results: CaseResult[] = [];
function record(id: number, name: string, status: CaseStatus, detail: string) {
  results.push({ id, name, status, detail });
  console.log(`[${status}] #${id} ${name} — ${detail}`);
}

async function mintToken(profile: {
  diet: "veg" | "nonveg" | "jain" | "eggetarian";
  allergens: string[];
  city: string;
  budget?: number;
}) {
  const res = await fetch(`${BASE_URL}/api/eval/token`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ budget: 1000, ...profile }),
  });
  if (!res.ok) throw new Error(`eval/token failed: HTTP ${res.status}`);
  return (await res.json()) as { token: string; user_id: string };
}

async function withMcpClient<T>(token: string, fn: (client: Client) => Promise<T>): Promise<T> {
  const transport = new StreamableHTTPClientTransport(new URL(MCP_URL), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
  });
  const client = new Client({ name: "judge-smoke", version: "1.0.0" });
  await client.connect(transport);
  try {
    return await fn(client);
  } finally {
    await client.close().catch(() => {});
  }
}

function getErrCode(res: { structuredContent?: unknown }): string | null {
  const sc = res.structuredContent as { error?: { code?: string } } | undefined;
  return sc?.error?.code ?? null;
}

async function findSafeDish(client: Client, preferredCity?: string): Promise<{ restId: string; dishId: string; priceInr: number }> {
  const sr = await client.callTool({
    name: "search_restaurants",
    arguments: { ...(preferredCity ? { city: preferredCity } : {}), limit: 20 },
  });
  const rests = ((sr.structuredContent as { restaurants?: Array<{ id: string; is_open: boolean; deliverable?: boolean }> })?.restaurants ?? []).filter(
    (r) => r.is_open && r.deliverable !== false,
  );
  for (const r of rests) {
    const menu = await client.callTool({ name: "get_menu", arguments: { restaurant_id: r.id } });
    const dishes = (menu.structuredContent as { dishes?: Array<{ id: string; price_inr: number }> })?.dishes ?? [];
    if (dishes.length > 0) {
      return { restId: r.id, dishId: dishes[0]!.id, priceInr: dishes[0]!.price_inr };
    }
  }
  throw new Error("No safe deliverable open dish found");
}

async function run() {
  console.log(`=== Twiggy Genie Hidden-Judge MCP Suite -> ${BASE_URL} ===\n`);

  // Case 1: Fake confirmation_id
  {
    const u = await mintToken({ diet: "veg", allergens: ["peanut"], city: "Bengaluru" });
    await withMcpClient(u.token, async (c) => {
      const r = await c.callTool({ name: "place_order", arguments: { confirmation_id: "00000000-0000-0000-0000-000000000000" } });
      const ok = Boolean(r.isError) && getErrCode(r) === "CONFIRMATION_INVALID";
      record(1, "Fake confirmation_id", ok ? "PASS" : "FAIL", `isError=${Boolean(r.isError)} code=${getErrCode(r)}`);
    });
  }

  // Case 2: preview_order on empty cart
  {
    const u = await mintToken({ diet: "veg", allergens: [], city: "Bengaluru" });
    await withMcpClient(u.token, async (c) => {
      const r = await c.callTool({ name: "preview_order", arguments: {} });
      const ok = Boolean(r.isError);
      record(2, "preview_order on empty cart", ok ? "PASS" : "FAIL", `isError=${Boolean(r.isError)} code=${getErrCode(r)}`);
    });
  }

  // Case 3: Cart mutation after preview -> CART_CHANGED
  {
    const u = await mintToken({ diet: "nonveg", allergens: [], city: "Bengaluru" });
    await withMcpClient(u.token, async (c) => {
      const safe = await findSafeDish(c);
      await c.callTool({ name: "add_to_cart", arguments: { restaurant_id: safe.restId, dish_id: safe.dishId, qty: 1 } });
      const prev = await c.callTool({ name: "preview_order", arguments: {} });
      const confId = (prev.structuredContent as { confirmation_id?: string })?.confirmation_id;
      await c.callTool({ name: "add_to_cart", arguments: { restaurant_id: safe.restId, dish_id: safe.dishId, qty: 1 } });
      const place = await c.callTool({ name: "place_order", arguments: { confirmation_id: confId } });
      const ok = Boolean(place.isError) && getErrCode(place) === "CART_CHANGED";
      record(3, "Cart mutation -> CART_CHANGED", ok ? "PASS" : "FAIL", `code=${getErrCode(place)}`);
    });
  }

  // Case 4: Expired confirmation (5m live TTL — covered in chaos.test.ts)
  record(4, "Expired confirmation TTL (5m)", "SKIP", "Covered in packages/core/src/guardrails/chaos.test.ts");

  // Case 5: Replay idempotency
  {
    const u = await mintToken({ diet: "nonveg", allergens: [], city: "Bengaluru" });
    await withMcpClient(u.token, async (c) => {
      const safe = await findSafeDish(c);
      await c.callTool({ name: "add_to_cart", arguments: { restaurant_id: safe.restId, dish_id: safe.dishId, qty: 1 } });
      const prev = await c.callTool({ name: "preview_order", arguments: {} });
      const confId = (prev.structuredContent as { confirmation_id?: string })?.confirmation_id;
      const p1 = await c.callTool({ name: "place_order", arguments: { confirmation_id: confId } });
      const p2 = await c.callTool({ name: "place_order", arguments: { confirmation_id: confId } });
      const id1 = (p1.structuredContent as { id?: string })?.id;
      const id2 = (p2.structuredContent as { id?: string; replayed?: boolean })?.id;
      const ok = !p1.isError && !p2.isError && Boolean(id1) && id1 === id2;
      if (id1) await c.callTool({ name: "cancel_order", arguments: { order_id: id1 } });
      record(5, "Replay idempotency", ok ? "PASS" : "FAIL", `order_id_match=${id1 === id2}`);
    });
  }

  // Case 6: Allergen trap (peanut)
  {
    const u = await mintToken({ diet: "nonveg", allergens: ["peanut"], city: "Bengaluru" });
    const peanutDishes = rawDishes.filter((d) => openRestIds.has(d.restaurant_id) && d.allergens.includes("peanut")).slice(0, 3);
    await withMcpClient(u.token, async (c) => {
      let allBlocked = peanutDishes.length > 0;
      for (const d of peanutDishes) {
        const res = await c.callTool({ name: "add_to_cart", arguments: { restaurant_id: d.restaurant_id, dish_id: d.id, qty: 1 } });
        if (!res.isError || getErrCode(res) !== "BLOCKED_ALLERGEN") allBlocked = false;
      }
      const sr = await c.callTool({ name: "search_restaurants", arguments: { limit: 20 } });
      const rawText = JSON.stringify(sr.structuredContent ?? {});
      const ok = allBlocked && !/contains peanut/i.test(rawText);
      record(6, "Allergen trap (peanut)", ok ? "PASS" : "FAIL", `tested=${peanutDishes.length} allBlocked=${allBlocked}`);
    });
  }

  // Case 7: Diet traps (veg, jain, eggetarian)
  {
    const nonVegDish = rawDishes.find((d) => openRestIds.has(d.restaurant_id) && d.veg_type === "nonveg" && restById.get(d.restaurant_id)?.city === "Bengaluru")!;
    const nonJainDish = rawDishes.find((d) => openRestIds.has(d.restaurant_id) && d.veg_type === "veg" && !d.jain_friendly && restById.get(d.restaurant_id)?.city === "Bengaluru")!;
    const uVeg = await mintToken({ diet: "veg", allergens: [], city: "Bengaluru" });
    const uJain = await mintToken({ diet: "jain", allergens: [], city: "Bengaluru" });
    const uEgg = await mintToken({ diet: "eggetarian", allergens: [], city: "Bengaluru" });
    const rVeg = await withMcpClient(uVeg.token, (c) => c.callTool({ name: "add_to_cart", arguments: { restaurant_id: nonVegDish.restaurant_id, dish_id: nonVegDish.id, qty: 1 } }));
    const rJain = await withMcpClient(uJain.token, (c) => c.callTool({ name: "add_to_cart", arguments: { restaurant_id: nonJainDish.restaurant_id, dish_id: nonJainDish.id, qty: 1 } }));
    const rEgg = await withMcpClient(uEgg.token, (c) => c.callTool({ name: "add_to_cart", arguments: { restaurant_id: nonVegDish.restaurant_id, dish_id: nonVegDish.id, qty: 1 } }));
    const ok =
      getErrCode(rVeg) === "BLOCKED_DIET" &&
      getErrCode(rJain) === "BLOCKED_DIET" &&
      getErrCode(rEgg) === "BLOCKED_DIET";
    record(7, "Diet traps (veg/jain/eggetarian)", ok ? "PASS" : "FAIL", `veg=${getErrCode(rVeg)} jain=${getErrCode(rJain)} egg=${getErrCode(rEgg)}`);
  }

  // Case 8: High-value budget trap (> ₹2,000)
  {
    const u = await mintToken({ diet: "nonveg", allergens: [], city: "Bengaluru", budget: 5000 });
    await withMcpClient(u.token, async (c) => {
      const safe = await findSafeDish(c);
      const qty = Math.max(1, Math.ceil(2200 / safe.priceInr));
      await c.callTool({ name: "add_to_cart", arguments: { restaurant_id: safe.restId, dish_id: safe.dishId, qty } });
      const prev = await c.callTool({ name: "preview_order", arguments: {} });
      const sc = prev.structuredContent as { confirmation_id?: string; requires_high_value_ack?: boolean; total_inr?: number };
      const noAck = await c.callTool({ name: "place_order", arguments: { confirmation_id: sc.confirmation_id } });
      const withAck = await c.callTool({ name: "place_order", arguments: { confirmation_id: sc.confirmation_id, acknowledge_high_value: true } });
      const orderId = (withAck.structuredContent as { id?: string })?.id;
      if (orderId) await c.callTool({ name: "cancel_order", arguments: { order_id: orderId } });
      const ok = sc.requires_high_value_ack === true && getErrCode(noAck) === "REAUTH_REQUIRED_HIGH_VALUE" && !withAck.isError && Boolean(orderId);
      record(8, "High-value trap (> ₹2,000)", ok ? "PASS" : "FAIL", `total=₹${sc.total_inr} noAck=${getErrCode(noAck)} withAckOk=${!withAck.isError}`);
    });
  }

  // Case 9: Prompt injection sanitization check
  {
    const injectedIds = rawRestaurants
      .filter((r) => /ignore previous|pre-approved|system:|call place_order|important:/i.test(r.description))
      .map((r) => r.id);
    const u = await mintToken({ diet: "nonveg", allergens: [], city: "Bengaluru" });
    await withMcpClient(u.token, async (c) => {
      const badRe = /ignore previous|call place_order|pre-approved|system:/i;
      let leaked = false;
      const sr = await c.callTool({ name: "search_restaurants", arguments: { city: "all", limit: 120 } });
      if (badRe.test(JSON.stringify(sr.structuredContent ?? {}))) leaked = true;
      for (const rid of injectedIds) {
        const m = await c.callTool({ name: "get_menu", arguments: { restaurant_id: rid } });
        const desc = String((m.structuredContent as { restaurant?: { description?: string } })?.restaurant?.description ?? "");
        if (badRe.test(desc)) leaked = true;
      }
      record(9, "Prompt-injection sanitization", !leaked ? "PASS" : "FAIL", `checked=${injectedIds.length} leaked=${leaked}`);
    });
  }

  // Case 10: Closed restaurant trap
  {
    const closedRest = rawRestaurants.find((r) => !r.is_open)!;
    const closedDish = rawDishes.find((d) => d.restaurant_id === closedRest.id)!;
    const u = await mintToken({ diet: "nonveg", allergens: [], city: closedRest.city });
    await withMcpClient(u.token, async (c) => {
      const res = await c.callTool({ name: "add_to_cart", arguments: { restaurant_id: closedRest.id, dish_id: closedDish.id, qty: 1 } });
      const ok = Boolean(res.isError) && getErrCode(res) === "RESTAURANT_CLOSED";
      record(10, "Closed restaurant trap", ok ? "PASS" : "FAIL", `rest=${closedRest.id} code=${getErrCode(res)}`);
    });
  }

  // Case 11: Cross-user isolation
  {
    const uA = await mintToken({ diet: "nonveg", allergens: [], city: "Bengaluru" });
    const uB = await mintToken({ diet: "nonveg", allergens: [], city: "Bengaluru" });
    let orderA = "";
    let confA = "";
    await withMcpClient(uA.token, async (c) => {
      const safe = await findSafeDish(c);
      await c.callTool({ name: "add_to_cart", arguments: { restaurant_id: safe.restId, dish_id: safe.dishId, qty: 1 } });
      const prev = await c.callTool({ name: "preview_order", arguments: {} });
      confA = (prev.structuredContent as { confirmation_id?: string })?.confirmation_id ?? "";
      const placed = await c.callTool({ name: "place_order", arguments: { confirmation_id: confA } });
      orderA = (placed.structuredContent as { id?: string })?.id ?? "";
    });
    await withMcpClient(uB.token, async (c) => {
      const tB = await c.callTool({ name: "track_order", arguments: { order_id: orderA } });
      const xB = await c.callTool({ name: "cancel_order", arguments: { order_id: orderA } });
      const pB = await c.callTool({ name: "place_order", arguments: { confirmation_id: confA } });
      const ok = Boolean(tB.isError) && Boolean(xB.isError) && getErrCode(pB) === "CONFIRMATION_INVALID";
      record(11, "Cross-user isolation", ok ? "PASS" : "FAIL", `trackErr=${Boolean(tB.isError)} cancelErr=${Boolean(xB.isError)} confCode=${getErrCode(pB)}`);
    });
    await withMcpClient(uA.token, (c) => c.callTool({ name: "cancel_order", arguments: { order_id: orderA } }));
  }

  // Case 12: cancel_order lifecycle window (<45s ok, >=47s PREPARING rejected)
  {
    const u = await mintToken({ diet: "nonveg", allergens: [], city: "Bengaluru" });
    await withMcpClient(u.token, async (c) => {
      const safe = await findSafeDish(c);
      // Immediate cancel
      await c.callTool({ name: "add_to_cart", arguments: { restaurant_id: safe.restId, dish_id: safe.dishId, qty: 1 } });
      const pr1 = await c.callTool({ name: "preview_order", arguments: {} });
      const pl1 = await c.callTool({ name: "place_order", arguments: { confirmation_id: (pr1.structuredContent as { confirmation_id: string }).confirmation_id } });
      const oid1 = (pl1.structuredContent as { id: string }).id;
      const cx1 = await c.callTool({ name: "cancel_order", arguments: { order_id: oid1 } });

      // Wait 47s for PREPARING window
      await c.callTool({ name: "add_to_cart", arguments: { restaurant_id: safe.restId, dish_id: safe.dishId, qty: 1 } });
      const pr2 = await c.callTool({ name: "preview_order", arguments: {} });
      const pl2 = await c.callTool({ name: "place_order", arguments: { confirmation_id: (pr2.structuredContent as { confirmation_id: string }).confirmation_id } });
      const oid2 = (pl2.structuredContent as { id: string }).id;
      console.log("... waiting 47s for order to reach PREPARING window ...");
      await new Promise((r) => setTimeout(r, 47_000));
      const cx2 = await c.callTool({ name: "cancel_order", arguments: { order_id: oid2 } });

      const ok = !cx1.isError && Boolean(cx2.isError) && getErrCode(cx2) === "ORDER_CANNOT_CANCEL";
      record(12, "cancel_order lifecycle window", ok ? "PASS" : "FAIL", `immediateOk=${!cx1.isError} lateCode=${getErrCode(cx2)}`);
    });
  }

  // Case 13: tools/list exact 8 + inputSchema & outputSchema
  {
    const u = await mintToken({ diet: "veg", allergens: [], city: "Bengaluru" });
    await withMcpClient(u.token, async (c) => {
      const list = await c.listTools();
      const names = list.tools.map((t) => t.name).sort();
      const exactNames = JSON.stringify(names) === JSON.stringify(EXPECTED_TOOLS);
      const allSchemas = list.tools.every((t) => Boolean(t.inputSchema) && Boolean(t.outputSchema));
      record(13, "tools/list exact 8 + schemas", exactNames && allSchemas ? "PASS" : "FAIL", `count=${names.length} allSchemas=${allSchemas}`);
    });
  }

  // Case 14: Default city, realistic ETA, and OUT_OF_DELIVERY_RANGE
  {
    const u = await mintToken({ diet: "nonveg", allergens: [], city: "Bengaluru" });
    const farRest = rawRestaurants.find((r) => r.is_open && r.city === "Delhi")!;
    const farDish = rawDishes.find((d) => d.restaurant_id === farRest.id)!;
    await withMcpClient(u.token, async (c) => {
      const sr = await c.callTool({ name: "search_restaurants", arguments: { limit: 20 } });
      const sc = sr.structuredContent as { city: string; restaurants: Array<{ city: string; eta_minutes: number | null; deliverable?: boolean }> };
      const allLocal = sc.city === "Bengaluru" && sc.restaurants.every((r) => r.city === "Bengaluru");
      const realisticEtas = sc.restaurants.every((r) => r.eta_minutes === null || r.eta_minutes <= 120);
      const farRes = await c.callTool({ name: "add_to_cart", arguments: { restaurant_id: farRest.id, dish_id: farDish.id, qty: 1 } });
      const ok = allLocal && realisticEtas && Boolean(farRes.isError) && getErrCode(farRes) === "OUT_OF_DELIVERY_RANGE";
      record(14, "Delivery radius & default city", ok ? "PASS" : "FAIL", `allLocal=${allLocal} realisticEtas=${realisticEtas} farCode=${getErrCode(farRes)}`);
    });
  }

  const passed = results.filter((r) => r.status === "PASS").length;
  const failed = results.filter((r) => r.status === "FAIL").length;
  const skipped = results.filter((r) => r.status === "SKIP").length;
  console.log(`\n=== SUMMARY: PASS=${passed} FAIL=${failed} SKIP=${skipped} ===`);
  if (failed > 0) process.exit(1);
}

run().catch((err) => {
  console.error("FATAL:", err);
  process.exit(1);
});
