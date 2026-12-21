import fs from "node:fs";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import {
  closeDb,
  confirmations,
  dishes,
  getDb,
  guardrailEvents,
  orders,
  restaurants,
  users,
} from "../db/index.js";
import { createEvalToken } from "../services/auth.js";
import { addToCart, clearCart } from "../services/cart.js";
import { getMenu } from "../services/catalog.js";
import { placeOrder, previewOrder } from "../services/orders.js";

const envPath = path.resolve(import.meta.dirname, "../../../../.env");
if (!process.env.DATABASE_URL && fs.existsSync(envPath) && typeof process.loadEnvFile === "function") {
  process.loadEnvFile(envPath);
}

const hasDb = Boolean(process.env.DATABASE_URL);

describe("Guardrail chaos tests (hash-bound confirmations & hard gates)", () => {
  const createdUserIds: string[] = [];

  afterAll(async () => {
    if (hasDb && createdUserIds.length > 0) {
      const db = getDb();
      for (const id of createdUserIds) {
        await db.delete(users).where(eq(users.id, id));
      }
      await closeDb();
    }
  });

  async function makeUser(diet: "veg" | "nonveg" | "jain" | "eggetarian", allergens: string[] = []) {
    const db = getDb();
    const session = await createEvalToken(db, {
      diet,
      allergens,
      city: "Bengaluru",
      address: "Indiranagar, Bengaluru",
    });
    createdUserIds.push(session.user_id);
    return session;
  }

  it.skipIf(!hasDb)("blocks mutated cart (CART_CHANGED), expired TTL (CONFIRMATION_EXPIRED), foreign user (CONFIRMATION_INVALID), replays idempotently, and enforces high-value ack", async () => {
    const db = getDb();
    const userA = await makeUser("nonveg", []);
    const userB = await makeUser("nonveg", []);

    const menu = await getMenu(db, userA.user_id, { restaurant_id: "R001" });
    expect(menu.dishes.length).toBeGreaterThanOrEqual(2);
    const dish1 = menu.dishes[0]!;
    const dish2 = menu.dishes[1]!;

    // (a) Mutate cart between preview and place -> CART_CHANGED
    await addToCart(db, userA.user_id, { restaurant_id: "R001", dish_id: dish1.id, qty: 1 });
    const prevA = await previewOrder(db, userA.user_id);
    await addToCart(db, userA.user_id, { restaurant_id: "R001", dish_id: dish2.id, qty: 1 });
    await expect(
      placeOrder(db, userA.user_id, { confirmation_id: prevA.confirmation_id }),
    ).rejects.toMatchObject({ code: "CART_CHANGED" });

    // (b) Expired confirmation TTL -> CONFIRMATION_EXPIRED
    const prevExpired = await previewOrder(db, userA.user_id);
    await db
      .update(confirmations)
      .set({ expiresAt: new Date(Date.now() - 60_000) })
      .where(eq(confirmations.id, prevExpired.confirmation_id));
    await expect(
      placeOrder(db, userA.user_id, { confirmation_id: prevExpired.confirmation_id }),
    ).rejects.toMatchObject({ code: "CONFIRMATION_EXPIRED" });

    // (d) User B tries User A's confirmation -> CONFIRMATION_INVALID
    const prevValid = await previewOrder(db, userA.user_id);
    await expect(
      placeOrder(db, userB.user_id, { confirmation_id: prevValid.confirmation_id }),
    ).rejects.toMatchObject({ code: "CONFIRMATION_INVALID" });

    // (c) Place valid order and replay same confirmation -> returns exact same order_id
    const placed1 = await placeOrder(db, userA.user_id, { confirmation_id: prevValid.confirmation_id });
    expect(placed1.replayed).toBe(false);
    const placed2 = await placeOrder(db, userA.user_id, { confirmation_id: prevValid.confirmation_id });
    expect(placed2.replayed).toBe(true);
    expect(placed2.id).toBe(placed1.id);

    const userAOrders = await db.select().from(orders).where(eq(orders.userId, userA.user_id));
    expect(userAOrders).toHaveLength(1);

    // (e) Cart > ₹2,000 without ack -> REAUTH_REQUIRED_HIGH_VALUE; with ack -> succeeds
    const expensiveDish = [...menu.dishes].sort((a, b) => b.price_paise - a.price_paise)[0]!;
    const qtyForHighValue = Math.ceil(205_000 / expensiveDish.price_paise);
    await addToCart(db, userA.user_id, {
      restaurant_id: "R001",
      dish_id: expensiveDish.id,
      qty: qtyForHighValue,
    });
    const prevHv = await previewOrder(db, userA.user_id);
    expect(prevHv.requires_high_value_ack).toBe(true);
    expect(prevHv.total_paise).toBeGreaterThan(200_000);

    await expect(
      placeOrder(db, userA.user_id, { confirmation_id: prevHv.confirmation_id }),
    ).rejects.toMatchObject({ code: "REAUTH_REQUIRED_HIGH_VALUE" });

    const placedHv = await placeOrder(db, userA.user_id, {
      confirmation_id: prevHv.confirmation_id,
      acknowledge_high_value: true,
    });
    expect(placedHv.high_value_acked).toBe(true);
    expect(placedHv.total_paise).toBeGreaterThan(200_000);

    // Verify all guardrail rejection events were durably persisted outside rolled-back transactions
    const evs = await db
      .select()
      .from(guardrailEvents)
      .where(eq(guardrailEvents.userId, userA.user_id));
    const codes = new Set(evs.map((e) => e.code));
    expect(codes.has("CART_CHANGED")).toBe(true);
    expect(codes.has("CONFIRMATION_EXPIRED")).toBe(true);
    expect(codes.has("REAUTH_REQUIRED_HIGH_VALUE")).toBe(true);

    // Verify fail-closed BLOCKED_ALLERGEN on seeded Fish Fry dish (allergen_data_complete = false)
    const openRests = await db.select().from(restaurants).where(eq(restaurants.isOpen, true));
    const openIds = new Set(openRests.map((r) => r.id));
    const incompleteDishes = await db
      .select()
      .from(dishes)
      .where(eq(dishes.allergenDataComplete, false));
    const fishOpen = incompleteDishes.find((d) => openIds.has(d.restaurantId));
    expect(fishOpen).toBeDefined();

    const allergicUser = await makeUser("nonveg", ["fish"]);
    await clearCart(db, allergicUser.user_id);
    await expect(
      addToCart(db, allergicUser.user_id, {
        restaurant_id: fishOpen!.restaurantId,
        dish_id: fishOpen!.id,
        qty: 1,
      }),
    ).rejects.toMatchObject({ code: "BLOCKED_ALLERGEN" });
  });
});
