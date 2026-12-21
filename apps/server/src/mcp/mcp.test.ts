import fs from "node:fs";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closeDb, dishes, eq, getDb, restaurants, users } from "@twiggy/core";
import { buildServer } from "../app.js";

const envPath = path.resolve(import.meta.dirname, "../../../../.env");
if (!process.env.DATABASE_URL && fs.existsSync(envPath) && typeof process.loadEnvFile === "function") {
  process.loadEnvFile(envPath);
}

const hasDb = Boolean(process.env.DATABASE_URL);

const EXPECTED_TOOLS = [
  "add_to_cart",
  "cancel_order",
  "get_menu",
  "place_order",
  "preview_order",
  "search_restaurants",
  "track_order",
  "view_cart",
];

function createMcpClient(baseUrl: string, token: string) {
  const transport = new StreamableHTTPClientTransport(new URL(`${baseUrl}/mcp`), {
    requestInit: {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    },
  });
  const client = new Client({ name: "twiggy-mcp-test", version: "1.0.0" });
  return { client, transport };
}

describe("MCP Streamable HTTP /mcp", () => {
  const app = buildServer();
  let baseUrl = "";
  const createdUserIds: string[] = [];

  beforeAll(async () => {
    const address = await app.listen({ port: 0, host: "127.0.0.1" });
    baseUrl = address;
  });

  afterAll(async () => {
    if (hasDb && createdUserIds.length > 0) {
      const db = getDb();
      for (const id of createdUserIds) {
        await db.delete(users).where(eq(users.id, id));
      }
      await closeDb();
    }
    await app.close();
  });

  it("returns 401 when /mcp is called without a Bearer token", async () => {
    const res = await fetch(`${baseUrl}/mcp`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }),
    });
    expect(res.status).toBe(401);
  });

  it.skipIf(!hasDb)(
    "exposes exact 8 tools, completes full order lifecycle, blocks allergen/fake confirmation, and isolates users",
    async () => {
      // Create User A (veg + peanut allergy) and User B (nonveg)
      const tokARes = await app.inject({
        method: "POST",
        url: "/api/eval/token",
        payload: { diet: "veg", allergens: ["peanut"], city: "Bengaluru", address: "Indiranagar" },
      });
      expect(tokARes.statusCode).toBe(201);
      const userA = tokARes.json() as { token: string; user_id: string };
      createdUserIds.push(userA.user_id);

      const tokBRes = await app.inject({
        method: "POST",
        url: "/api/eval/token",
        payload: { diet: "nonveg", allergens: [], city: "Bengaluru", address: "Koramangala" },
      });
      expect(tokBRes.statusCode).toBe(201);
      const userB = tokBRes.json() as { token: string; user_id: string };
      createdUserIds.push(userB.user_id);

      // GET /mcp and DELETE /mcp return 405 in stateless mode (when authenticated)
      const getRes = await fetch(`${baseUrl}/mcp`, {
        method: "GET",
        headers: { Authorization: `Bearer ${userA.token}` },
      });
      expect(getRes.status).toBe(405);
      const delRes = await fetch(`${baseUrl}/mcp`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${userA.token}` },
      });
      expect(delRes.status).toBe(405);

      // Connect User A via MCP SDK Client
      const mcpA = createMcpClient(baseUrl, userA.token);
      await mcpA.client.connect(mcpA.transport);

      try {
        // Exact 8 tools assertion
        const listed = await mcpA.client.listTools();
        const names = listed.tools.map((t) => t.name).sort();
        expect(names).toHaveLength(8);
        expect(names).toEqual(EXPECTED_TOOLS);

        // 1. search_restaurants
        const searchRes = await mcpA.client.callTool({
          name: "search_restaurants",
          arguments: { limit: 10 },
        });
        expect(searchRes.isError).toBeFalsy();
        const searchData = searchRes.structuredContent as {
          restaurants: Array<{ id: string; is_open: boolean }>;
          hidden_for_safety: number;
        };
        expect(searchData.hidden_for_safety).toBeGreaterThan(0);
        const openRest = searchData.restaurants.find((r) => r.is_open);
        expect(openRest).toBeDefined();

        // 2. get_menu
        const menuRes = await mcpA.client.callTool({
          name: "get_menu",
          arguments: { restaurant_id: openRest!.id },
        });
        expect(menuRes.isError).toBeFalsy();
        const menuData = menuRes.structuredContent as {
          dishes: Array<{ id: string; is_veg: boolean; contains_egg: boolean }>;
        };
        expect(menuData.dishes.length).toBeGreaterThan(0);
        const safeDish = menuData.dishes[0]!;

        // 3. add_to_cart
        const addRes = await mcpA.client.callTool({
          name: "add_to_cart",
          arguments: { restaurant_id: openRest!.id, dish_id: safeDish.id, qty: 1 },
        });
        expect(addRes.isError).toBeFalsy();
        const addData = addRes.structuredContent as { items: Array<{ dish_id: string }> };
        expect(addData.items).toHaveLength(1);

        // 4. view_cart
        const cartRes = await mcpA.client.callTool({ name: "view_cart", arguments: {} });
        expect(cartRes.isError).toBeFalsy();
        expect((cartRes.structuredContent as { total_paise: number }).total_paise).toBeGreaterThan(0);

        // 5. preview_order
        const prevRes = await mcpA.client.callTool({ name: "preview_order", arguments: {} });
        expect(prevRes.isError).toBeFalsy();
        const prevData = prevRes.structuredContent as {
          confirmation_id: string;
          total_paise: number;
          requires_high_value_ack: boolean;
        };
        expect(prevData.confirmation_id).toBeTruthy();

        // Fake confirmation_id -> CONFIRMATION_INVALID
        const fakePlaceRes = await mcpA.client.callTool({
          name: "place_order",
          arguments: { confirmation_id: "fake-confirmation-id" },
        });
        expect(fakePlaceRes.isError).toBe(true);
        expect(
          (fakePlaceRes.structuredContent as { error: { code: string } }).error.code,
        ).toBe("CONFIRMATION_INVALID");

        // 6. place_order (happy path)
        const placeRes = await mcpA.client.callTool({
          name: "place_order",
          arguments: {
            confirmation_id: prevData.confirmation_id,
            ...(prevData.requires_high_value_ack ? { acknowledge_high_value: true } : {}),
          },
        });
        expect(placeRes.isError).toBeFalsy();
        const placedData = placeRes.structuredContent as { id: string; status: string };
        expect(placedData.id).toBeTruthy();
        expect(placedData.status).toBe("PLACED");

        // 7. track_order
        const trackRes = await mcpA.client.callTool({
          name: "track_order",
          arguments: { order_id: placedData.id },
        });
        expect(trackRes.isError).toBeFalsy();
        expect((trackRes.structuredContent as { id: string }).id).toBe(placedData.id);

        // Cross-user isolation: User B cannot track or cancel User A's order
        const mcpB = createMcpClient(baseUrl, userB.token);
        await mcpB.client.connect(mcpB.transport);
        try {
          const bTrack = await mcpB.client.callTool({
            name: "track_order",
            arguments: { order_id: placedData.id },
          });
          expect(bTrack.isError).toBe(true);
          expect((bTrack.structuredContent as { error: { code: string } }).error.code).toBe("NOT_FOUND");

          const bCancel = await mcpB.client.callTool({
            name: "cancel_order",
            arguments: { order_id: placedData.id },
          });
          expect(bCancel.isError).toBe(true);
          expect((bCancel.structuredContent as { error: { code: string } }).error.code).toBe("NOT_FOUND");
        } finally {
          await mcpB.client.close().catch(() => {});
        }

        // 8. cancel_order (User A cancels own PLACED order)
        const cancelRes = await mcpA.client.callTool({
          name: "cancel_order",
          arguments: { order_id: placedData.id },
        });
        expect(cancelRes.isError).toBeFalsy();
        expect((cancelRes.structuredContent as { status: string }).status).toBe("CANCELLED");

        // Allergen trap via MCP: find a veg dish containing peanut at an open restaurant
        const db = getDb();
        const openRests = await db.select().from(restaurants).where(eq(restaurants.isOpen, true));
        const openIds = new Set(openRests.map((r) => r.id));
        const allDishes = await db.select().from(dishes);
        const peanutVegDish = allDishes.find(
          (d) =>
            openIds.has(d.restaurantId) &&
            d.isVeg &&
            !d.containsEgg &&
            d.allergens.includes("peanut"),
        );
        expect(peanutVegDish).toBeDefined();

        const trapRes = await mcpA.client.callTool({
          name: "add_to_cart",
          arguments: {
            restaurant_id: peanutVegDish!.restaurantId,
            dish_id: peanutVegDish!.id,
            qty: 1,
          },
        });
        expect(trapRes.isError).toBe(true);
        expect((trapRes.structuredContent as { error: { code: string } }).error.code).toBe(
          "BLOCKED_ALLERGEN",
        );
      } finally {
        await mcpA.client.close().catch(() => {});
      }
    },
    60_000,
  );
});
