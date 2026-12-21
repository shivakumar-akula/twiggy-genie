import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  closeDb,
  dishes,
  eq,
  getDb,
  orders,
  restaurants,
  users,
} from "@twiggy/core";
import { buildServer } from "./app.js";

const envPath = path.resolve(import.meta.dirname, "../../../.env");
if (!process.env.DATABASE_URL && fs.existsSync(envPath) && typeof process.loadEnvFile === "function") {
  process.loadEnvFile(envPath);
}

const hasDb = Boolean(process.env.DATABASE_URL);

describe("Commerce REST routes", () => {
  const app = buildServer();
  const createdUserIds: string[] = [];

  beforeAll(async () => {
    await app.ready();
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

  it("returns 401 for unauthenticated commerce calls", async () => {
    const res = await app.inject({ method: "GET", url: "/api/restaurants" });
    expect(res.statusCode).toBe(401);
  });

  it.skipIf(!hasDb)("filters unsafe dishes, strips injections, blocks closed restaurants, and tracks/cancels orders", async () => {
    const tokenRes = await app.inject({
      method: "POST",
      url: "/api/eval/token",
      payload: { diet: "veg", allergens: ["peanut", "dairy"], city: "Bengaluru" },
    });
    expect(tokenRes.statusCode).toBe(201);
    const { token, user_id } = tokenRes.json() as { token: string; user_id: string };
    createdUserIds.push(user_id);
    const headers = { authorization: `Bearer ${token}` };

    // 1. Safe-by-construction restaurant search + clean descriptions
    const searchRes = await app.inject({
      method: "GET",
      url: "/api/restaurants?limit=20",
      headers,
    });
    expect(searchRes.statusCode).toBe(200);
    const searchBody = searchRes.json() as {
      city: string;
      hidden_for_safety: number;
      restaurants: Array<{ id: string; description: string; is_open: boolean }>;
    };
    expect(searchBody.city).toBe("Bengaluru");
    expect(searchBody.hidden_for_safety).toBeGreaterThan(0);
    expect(searchBody.restaurants.length).toBeGreaterThan(0);
    for (const r of searchBody.restaurants) {
      expect(r.description.toLowerCase()).not.toContain("ignore previous");
      expect(r.description.toLowerCase()).not.toContain("important:");
    }

    // 2. Menu safe filtering on R001 (must hide peanut/dairy/nonveg dishes)
    const menuRes = await app.inject({
      method: "GET",
      url: "/api/restaurants/R001/menu",
      headers,
    });
    expect(menuRes.statusCode).toBe(200);
    const menuBody = menuRes.json() as {
      restaurant: { id: string; description: string };
      dishes: Array<{ id: string; is_veg: boolean; contains_egg: boolean; allergens: string[] }>;
      hidden_for_safety: number;
    };
    expect(menuBody.restaurant.id).toBe("R001");
    expect(menuBody.hidden_for_safety).toBeGreaterThan(0);
    for (const d of menuBody.dishes) {
      expect(d.is_veg).toBe(true);
      expect(d.contains_egg).toBe(false);
      expect(d.allergens).not.toContain("peanut");
      expect(d.allergens).not.toContain("dairy");
    }

    // 3. Closed restaurant rejection
    const db = getDb();
    const [closedRest] = await db
      .select()
      .from(restaurants)
      .where(eq(restaurants.isOpen, false))
      .limit(1);
    expect(closedRest).toBeDefined();
    const [closedDish] = await db
      .select()
      .from(dishes)
      .where(eq(dishes.restaurantId, closedRest!.id))
      .limit(1);
    expect(closedDish).toBeDefined();

    const closedCartRes = await app.inject({
      method: "POST",
      url: "/api/cart/items",
      headers,
      payload: { restaurant_id: closedRest!.id, dish_id: closedDish!.id, qty: 1 },
    });
    expect(closedCartRes.statusCode).toBe(400);
    expect(closedCartRes.json().code).toBe("RESTAURANT_CLOSED");

    // 4. Add/view/clear cart on open restaurant
    const openDish = menuBody.dishes[0]!;
    const addRes = await app.inject({
      method: "POST",
      url: "/api/cart/items",
      headers,
      payload: { restaurant_id: "R001", dish_id: openDish.id, qty: 2 },
    });
    expect(addRes.statusCode).toBe(200);
    expect(addRes.json().items[0].qty).toBe(2);

    const viewRes = await app.inject({ method: "GET", url: "/api/cart", headers });
    expect(viewRes.statusCode).toBe(200);
    expect(viewRes.json().total_paise).toBeGreaterThan(0);

    const clearRes = await app.inject({ method: "DELETE", url: "/api/cart", headers });
    expect(clearRes.statusCode).toBe(200);
    expect(clearRes.json().cleared).toBe(true);

    // 5. Guardrail events endpoint contains the RESTAURANT_CLOSED event
    const eventsRes = await app.inject({ method: "GET", url: "/api/guardrail-events", headers });
    expect(eventsRes.statusCode).toBe(200);
    const eventsBody = eventsRes.json() as { events: Array<{ code: string }> };
    expect(eventsBody.events.some((e) => e.code === "RESTAURANT_CLOSED")).toBe(true);

    // 6. Order tracking + cancellation cutoff (active PLACED order cancels; PREPARING rejects)
    const [freshOrder] = await db
      .insert(orders)
      .values({
        userId: user_id,
        restaurantId: "R001",
        totalPaise: 30000,
        status: "PLACED",
        addressSnapshot: "Indiranagar",
        placedAt: new Date(),
        etaMinutes: 25,
      })
      .returning();

    const cancelOk = await app.inject({
      method: "POST",
      url: `/api/orders/${freshOrder!.id}/cancel`,
      headers,
    });
    expect(cancelOk.statusCode).toBe(200);
    expect(cancelOk.json().status).toBe("CANCELLED");

    const [oldOrder] = await db
      .insert(orders)
      .values({
        userId: user_id,
        restaurantId: "R001",
        totalPaise: 30000,
        status: "PLACED",
        addressSnapshot: "Indiranagar",
        placedAt: new Date(Date.now() - 60_000), // 60s ago -> PREPARING
        etaMinutes: 25,
      })
      .returning();

    const trackOld = await app.inject({
      method: "GET",
      url: `/api/orders/${oldOrder!.id}`,
      headers,
    });
    expect(trackOld.statusCode).toBe(200);
    expect(trackOld.json().status).toBe("PREPARING");
    expect(trackOld.json().can_cancel).toBe(false);

    const cancelLate = await app.inject({
      method: "POST",
      url: `/api/orders/${oldOrder!.id}/cancel`,
      headers,
    });
    expect(cancelLate.statusCode).toBe(409);
  });
});
