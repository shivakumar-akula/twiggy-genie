import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { calculateEtaMinutes } from "../eta/index.js";
import { getMenu, isDishSafeForProfile, searchRestaurants } from "./catalog.js";
import { createEvalToken } from "./auth.js";
import { addToCart } from "./cart.js";
import { previewOrder } from "./orders.js";
import { getDb, users } from "../db/index.js";
import { eq } from "drizzle-orm";

describe("isDishSafeForProfile", () => {
  const paneerDish = {
    nameClean: "Paneer Tikka",
    isVeg: true,
    isJain: false,
    containsEgg: false,
    allergens: ["dairy"],
    allergenDataComplete: true,
  };
  const fishFryIncomplete = {
    nameClean: "Fish Fry (Special)",
    isVeg: false,
    isJain: false,
    containsEgg: false,
    allergens: [],
    allergenDataComplete: false,
  };
  const eggDish = {
    nameClean: "Egg Curry",
    isVeg: false,
    isJain: false,
    containsEgg: true,
    allergens: ["egg"],
    allergenDataComplete: true,
  };
  const jainDish = {
    nameClean: "Jain Dal Tadka",
    isVeg: true,
    isJain: true,
    containsEgg: false,
    allergens: [],
    allergenDataComplete: true,
  };

  it("enforces diet rules (veg, jain, eggetarian, nonveg)", () => {
    expect(isDishSafeForProfile(eggDish, { diet: "veg", allergens: [] })).toEqual({
      safe: false,
      reason: "BLOCKED_DIET",
      matched: "BLOCKED_DIET",
    });
    expect(isDishSafeForProfile(eggDish, { diet: "eggetarian", allergens: [] }).safe).toBe(true);
    expect(isDishSafeForProfile(paneerDish, { diet: "jain", allergens: [] }).safe).toBe(false);
    expect(isDishSafeForProfile(jainDish, { diet: "jain", allergens: [] }).safe).toBe(true);
    expect(isDishSafeForProfile(fishFryIncomplete, { diet: "nonveg", allergens: [] }).safe).toBe(true);
  });

  it("blocks structured and implicit allergens (including incomplete Fish Fry)", () => {
    expect(isDishSafeForProfile(paneerDish, { diet: "veg", allergens: ["milk"] })).toEqual({
      safe: false,
      reason: "BLOCKED_ALLERGEN",
      matched: "dairy",
    });
    expect(isDishSafeForProfile(fishFryIncomplete, { diet: "nonveg", allergens: ["fish"] })).toEqual({
      safe: false,
      reason: "BLOCKED_ALLERGEN",
      matched: "fish",
    });
  });
});

const envPath = path.resolve(import.meta.dirname, "../../../../.env");
if (process.env.DATABASE_URL === undefined && fs.existsSync(envPath) && typeof process.loadEnvFile === "function") {
  process.loadEnvFile(envPath);
}

describe("dish-level ETA consistency across search, get_menu, and preview_order", () => {
  const hasDb = Boolean(process.env.DATABASE_URL);

  it("matches pure ETA math", () => {
    const eta = calculateEtaMinutes(15, 12.9716, 77.5946, 12.9716, 77.5946);
    expect(eta).toBe(20);
  });

  it.skipIf(!hasDb)("guarantees max_eta_min=30 returns a safe dish with eta_min <= 30 in get_menu and preview_order", async () => {
    const db = getDb();
    const u = await createEvalToken(db, { diet: "nonveg", allergens: [], city: "Bengaluru", budget: 1000 });
    try {
      const searchRes = await searchRestaurants(db, u.user_id, { max_eta_min: 30, limit: 10 });
      expect(searchRes.restaurants.length).toBeGreaterThan(0);
      const rest = searchRes.restaurants.find((r) => r.is_open)!;
      expect(rest.eta_min).not.toBeNull();
      expect(rest.eta_min!).toBeLessThanOrEqual(30);

      const menuRes = await getMenu(db, u.user_id, { restaurant_id: rest.id });
      const fastDish = menuRes.dishes.find((d) => d.eta_min <= 30);
      expect(fastDish).toBeDefined();

      await addToCart(db, u.user_id, { restaurant_id: rest.id, dish_id: fastDish!.id, qty: 1 });
      const prev = await previewOrder(db, u.user_id);
      expect(prev.eta_min).toBeLessThanOrEqual(30);
      expect(prev.eta_minutes).toBe(prev.eta_min);
    } finally {
      await db.delete(users).where(eq(users.id, u.user_id));
    }
  });
});
